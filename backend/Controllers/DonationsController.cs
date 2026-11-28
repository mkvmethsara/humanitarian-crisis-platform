using System.Security.Claims;
using System.IdentityModel.Tokens.Jwt;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/donations")]
public class DonationsController : ControllerBase
{
    private static readonly string[] DonationStatuses = ["Pledged", "Received", "Allocated"];
    private readonly ApplicationDbContext _context;

    public DonationsController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpPost]
    [AllowAnonymous]
    public async Task<ActionResult<DonationResponse>> CreateDonation(
        [FromBody] CreateDonationRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.DonorName))
        {
            return BadRequest("Donor name is required.");
        }

        var donationType = request.DonationType.Trim();
        var isMonetary = donationType.Equals("Monetary", StringComparison.OrdinalIgnoreCase);
        var isSupply = donationType.Equals("Supply", StringComparison.OrdinalIgnoreCase);
        if (!isMonetary && !isSupply)
        {
            return BadRequest("Donation type must be Monetary or Supply.");
        }

        if (isMonetary && (request.Amount is null || request.Amount <= 0))
        {
            return BadRequest("A positive amount is required for monetary donations.");
        }

        if (isSupply &&
            (string.IsNullOrWhiteSpace(request.ItemDescription) || request.Quantity is null or <= 0))
        {
            return BadRequest("A description and positive quantity are required for supply donations.");
        }

        var category = string.IsNullOrWhiteSpace(request.Category) ? "General Relief" : request.Category.Trim();
        if (!new[] { "Food", "Water", "Medical", "Shelter", "General Relief" }
            .Contains(category, StringComparer.OrdinalIgnoreCase))
        {
            return BadRequest("Category must be Food, Water, Medical, Shelter, or General Relief.");
        }

        if (request.CampaignId.HasValue &&
            !await _context.Campaigns.AnyAsync(campaign => campaign.Id == request.CampaignId.Value, cancellationToken))
        {
            return BadRequest("Campaign does not exist.");
        }

        Guid? donorUserId = null;
        var subject = User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? User.FindFirstValue("sub")
            ?? User.FindFirstValue(JwtRegisteredClaimNames.Sub);
        if (Guid.TryParse(subject, out var parsedDonorId))
        {
            donorUserId = parsedDonorId;
        }

        var isAuthenticated = donorUserId.HasValue;
        var cleanEmail = IsValidContactEmail(request.DonorEmail);
        var missingContact = !isAuthenticated && (string.IsNullOrWhiteSpace(request.DonorEmail) || !cleanEmail);
        var duplicate = await _context.Donations.AnyAsync(donation =>
            donation.CreatedAt >= DateTime.UtcNow.AddMinutes(-5) &&
            (!string.IsNullOrWhiteSpace(request.DonorEmail)
                ? donation.DonorEmail != null && donation.DonorEmail.ToLower() == request.DonorEmail!.Trim().ToLower()
                : donation.DonorName.ToLower() == request.DonorName.Trim().ToLower()),
            cancellationToken);
        var reasons = new List<string>();
        if (isMonetary && request.Amount > 500000m)
            reasons.Add("Single monetary pledge exceeds LKR 500,000");
        if (duplicate)
            reasons.Add("Rapid duplicate pledge from the same donor within 5 minutes");
        if (missingContact)
            reasons.Add("Unauthenticated pledge has missing or invalid contact email");

        var donation = new Donation
        {
            DonorName = request.DonorName.Trim(),
            DonorEmail = string.IsNullOrWhiteSpace(request.DonorEmail) ? null : request.DonorEmail.Trim(),
            DonationType = isMonetary ? "Monetary" : "Supply",
            Amount = isMonetary ? request.Amount : null,
            ItemDescription = isSupply ? request.ItemDescription!.Trim() : null,
            Quantity = isSupply ? request.Quantity : null,
            DonorUserId = donorUserId,
            CampaignId = request.CampaignId,
            Category = category,
            Status = "Pledged",
            CreatedAt = DateTime.UtcNow,
            IsFlagged = reasons.Count > 0,
            ReviewStatus = reasons.Count > 0 ? "PendingReview" : "None",
            FlagReason = reasons.Count > 0 ? string.Join("; ", reasons) : null
        };

        _context.Donations.Add(donation);
        await _context.SaveChangesAsync(cancellationToken);

        return CreatedAtAction(nameof(GetDonations), ToResponse(donation));
    }

    [HttpGet]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<DonationListResponse>> GetDonations(CancellationToken cancellationToken)
    {
        var donations = await _context.Donations
            .AsNoTracking()
            .OrderByDescending(donation => donation.CreatedAt)
            .ToListAsync(cancellationToken);

        var responses = donations.Select(ToResponse).ToList();
        var summary = new DonationSummaryResponse(
            donations
                .Where(donation => donation.DonationType.Equals("Monetary", StringComparison.OrdinalIgnoreCase))
                .Sum(donation => donation.Amount ?? 0m),
            donations
                .Where(donation => donation.DonationType.Equals("Supply", StringComparison.OrdinalIgnoreCase))
                .Sum(donation => donation.Quantity ?? 0),
            DonationStatuses.ToDictionary(
                status => status,
                status => donations.Count(donation => donation.Status.Equals(status, StringComparison.OrdinalIgnoreCase))));

        return Ok(new DonationListResponse(responses, summary));
    }

    [HttpPut("{id:guid}/status")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<DonationResponse>> UpdateDonationStatus(
        Guid id,
        [FromBody] UpdateDonationStatusRequest request,
        CancellationToken cancellationToken)
    {
        var donation = await _context.Donations
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (donation is null)
        {
            return NotFound();
        }

        var oldStatus = donation.Status;
        var nextStatus = request.Status.Trim();
        var isValidTransition =
            (oldStatus.Equals("Pledged", StringComparison.OrdinalIgnoreCase) &&
             nextStatus.Equals("Received", StringComparison.OrdinalIgnoreCase)) ||
            (oldStatus.Equals("Received", StringComparison.OrdinalIgnoreCase) &&
             nextStatus.Equals("Allocated", StringComparison.OrdinalIgnoreCase));

        if (!isValidTransition)
        {
            return BadRequest("Donation status must progress from Pledged to Received to Allocated.");
        }

        donation.Status = nextStatus.Equals("Received", StringComparison.OrdinalIgnoreCase)
            ? "Received"
            : "Allocated";

        if (nextStatus.Equals("Received", StringComparison.OrdinalIgnoreCase) &&
            donation.CampaignId.HasValue &&
            donation.DonationType.Equals("Monetary", StringComparison.OrdinalIgnoreCase) &&
            donation.Amount.HasValue)
        {
            var campaign = await _context.Campaigns.FirstOrDefaultAsync(
                item => item.Id == donation.CampaignId.Value, cancellationToken);
            if (campaign is not null)
            {
                campaign.RaisedAmount += donation.Amount.Value;
            }
        }
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = Guid.Empty,
            Action = $"Donation status changed: {donation.DonorName}",
            OldValue = oldStatus,
            NewValue = donation.Status,
            UserEmail = User.FindFirstValue(ClaimTypes.Email)
                ?? User.FindFirstValue("email")
                ?? User.Identity?.Name
                ?? string.Empty,
            Timestamp = DateTime.UtcNow
        });

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(donation));
    }

    [HttpPost("{id:guid}/allocate")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<DonationResponse>> AllocateDonation(
        Guid id,
        [FromBody] AllocateDonationRequest request,
        CancellationToken cancellationToken)
    {
        var donation = await _context.Donations.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (donation is null) return NotFound();

        var targetType = request.AllocatedTargetType.Trim();
        if (!new[] { "Shelter", "Inventory", "AssistanceRequest", "Campaign" }
            .Contains(targetType, StringComparer.OrdinalIgnoreCase))
        {
            return BadRequest("Allocated target type must be Shelter, Inventory, AssistanceRequest, or Campaign.");
        }
        if (string.IsNullOrWhiteSpace(request.AllocatedTargetName))
        {
            return BadRequest("Allocated target name is required.");
        }
        if (donation.DonationType.Equals("Monetary", StringComparison.OrdinalIgnoreCase) &&
            (!request.AllocatedAmount.HasValue || request.AllocatedAmount.Value <= 0 ||
             request.AllocatedAmount.Value > (donation.Amount ?? 0m)))
        {
            return BadRequest("Allocated amount must be positive and cannot exceed the donation amount.");
        }
        if (donation.Status.Equals("Pledged", StringComparison.OrdinalIgnoreCase))
        {
            return BadRequest("Donation must be received before allocation.");
        }

        donation.AllocatedTargetType = targetType;
        donation.AllocatedTargetName = request.AllocatedTargetName.Trim();
        donation.AllocatedAmount = request.AllocatedAmount;
        donation.Status = "Allocated";

        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = Guid.Empty,
            Action = $"Donation allocated: {donation.DonorName}",
            OldValue = "Received",
            NewValue = $"{targetType}; {request.AllocatedTargetName}; {request.AllocatedAmount?.ToString("0.00") ?? "N/A"}",
            UserEmail = User.FindFirstValue(ClaimTypes.Email)
                ?? User.FindFirstValue("email")
                ?? User.Identity?.Name
                ?? string.Empty,
            Timestamp = DateTime.UtcNow
        });

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(donation));
    }

    [HttpPost("{id:guid}/flag")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<DonationResponse>> FlagDonation(
        Guid id,
        [FromBody] DonationFlagRequest request,
        CancellationToken cancellationToken)
    {
        var donation = await _context.Donations.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (donation is null) return NotFound();

        donation.IsFlagged = true;
        donation.FlagReason = string.IsNullOrWhiteSpace(request.Reason)
            ? "Manually flagged for coordinator review"
            : request.Reason.Trim();
        donation.ReviewStatus = "PendingReview";

        _context.AuditLogs.Add(CreateReviewAuditLog(
            $"Donation manually flagged: {donation.DonorName}",
            donation.ReviewStatus,
            donation.FlagReason));
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(donation));
    }

    [HttpPost("{id:guid}/review")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<DonationResponse>> ReviewDonation(
        Guid id,
        [FromBody] DonationReviewRequest request,
        CancellationToken cancellationToken)
    {
        var donation = await _context.Donations.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (donation is null) return NotFound();
        if (!donation.IsFlagged)
            return BadRequest("Only flagged donations or allocations can be reviewed.");
        if (!donation.ReviewStatus.Equals("PendingReview", StringComparison.OrdinalIgnoreCase))
            return BadRequest("This donation has already been reviewed.");

        var status = request.ReviewStatus.Trim();
        if (!status.Equals("Cleared", StringComparison.OrdinalIgnoreCase) &&
            !status.Equals("Rejected", StringComparison.OrdinalIgnoreCase))
        {
            return BadRequest("Review status must be Cleared or Rejected.");
        }

        var isRejected = status.Equals("Rejected", StringComparison.OrdinalIgnoreCase);
        if (isRejected &&
            (donation.Status.Equals("Received", StringComparison.OrdinalIgnoreCase) ||
             donation.Status.Equals("Allocated", StringComparison.OrdinalIgnoreCase)) &&
            donation.DonationType.Equals("Monetary", StringComparison.OrdinalIgnoreCase) &&
            donation.Amount.HasValue &&
            donation.CampaignId.HasValue)
        {
            var campaign = await _context.Campaigns.FirstOrDefaultAsync(
                item => item.Id == donation.CampaignId.Value, cancellationToken);
            if (campaign is not null)
            {
                campaign.RaisedAmount = Math.Max(
                    0m,
                    campaign.RaisedAmount - donation.Amount.Value);
            }
        }

        donation.ReviewStatus = status.Equals("Cleared", StringComparison.OrdinalIgnoreCase)
            ? "Cleared"
            : "Rejected";
        donation.ReviewNotes = string.IsNullOrWhiteSpace(request.ReviewNotes)
            ? null
            : request.ReviewNotes.Trim();
        donation.ReviewedBy = User.FindFirstValue(ClaimTypes.Email)
            ?? User.FindFirstValue("email")
            ?? User.Identity?.Name
            ?? string.Empty;
        donation.ReviewedAt = DateTime.UtcNow;

        _context.AuditLogs.Add(CreateReviewAuditLog(
            $"Donation review completed: {donation.DonorName}",
            "PendingReview",
            $"{donation.ReviewStatus}; {donation.ReviewNotes ?? "No notes"}"));
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(donation));
    }

    [HttpGet("transparency-report")]
    [AllowAnonymous]
    public async Task<ActionResult<TransparencyReportResponse>> GetTransparencyReport(
        [FromQuery] int? campaignId,
        CancellationToken cancellationToken)
    {
        var allCampaigns = await _context.Campaigns
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        var allDonations = await _context.Donations
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        var allExpenditures = await _context.Expenditures
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        var campaigns = campaignId.HasValue
            ? allCampaigns.Where(campaign => campaign.Id == campaignId.Value).ToList()
            : allCampaigns;
        var campaignIds = campaigns.Select(campaign => campaign.Id).ToHashSet();

        var validDonations = allDonations
            .Where(donation => !string.Equals(donation.ReviewStatus, "Rejected", StringComparison.OrdinalIgnoreCase))
            .Where(donation => !campaignId.HasValue ||
                               donation.CampaignId == campaignId.Value)
            .ToList();
        var validExpenditures = allExpenditures
            .Where(expenditure => !string.Equals(expenditure.ReviewStatus, "Rejected", StringComparison.OrdinalIgnoreCase))
            .Where(expenditure => !campaignId.HasValue || campaignIds.Contains(expenditure.CampaignId))
            .ToList();

        static bool IsReceived(Donation donation) =>
            donation.Status.Equals("Received", StringComparison.OrdinalIgnoreCase) ||
            donation.Status.Equals("Allocated", StringComparison.OrdinalIgnoreCase);

        var materialReceived = validDonations
            .Where(donation => donation.DonationType.Equals("Supply", StringComparison.OrdinalIgnoreCase))
            .Where(IsReceived)
            .Sum(donation => donation.Quantity ?? 0);
        var allocated = validDonations
            .Where(donation => donation.Status.Equals("Allocated", StringComparison.OrdinalIgnoreCase))
            .Sum(donation => donation.AllocatedAmount ?? 0m);

        var campaignSummaries = campaigns.Select(campaign =>
        {
            var campaignDonations = allDonations
                .Where(donation => donation.CampaignId == campaign.Id)
                .ToList();
            var rejectedRaised = campaignDonations
                .Where(donation => string.Equals(donation.ReviewStatus, "Rejected", StringComparison.OrdinalIgnoreCase))
                .Where(donation => donation.DonationType.Equals("Monetary", StringComparison.OrdinalIgnoreCase))
                .Where(IsReceived)
                .Sum(donation => donation.Amount ?? 0m);
            var raised = campaign.RaisedAmount - rejectedRaised;
            var campaignAllocated = campaignDonations
                .Where(donation => !string.Equals(donation.ReviewStatus, "Rejected", StringComparison.OrdinalIgnoreCase))
                .Where(donation => donation.Status.Equals("Allocated", StringComparison.OrdinalIgnoreCase))
                .Sum(donation => donation.AllocatedAmount ?? 0m);
            var spent = validExpenditures
                .Where(expenditure => expenditure.CampaignId == campaign.Id)
                .Sum(expenditure => expenditure.Amount);
            var available = raised - spent;
            var utilization = raised > 0m
                ? Math.Round(spent / raised * 100m, 2)
                : 0m;

            return new CampaignTransparencySummary(
                campaign.Id,
                campaign.Title,
                campaign.TargetAmount,
                raised,
                campaignAllocated,
                spent,
                available,
                utilization);
        }).ToList();

        var campaignRaised = campaigns.Sum(campaign =>
        {
            var rejectedRaised = allDonations
                .Where(donation => donation.CampaignId == campaign.Id)
                .Where(donation => string.Equals(donation.ReviewStatus, "Rejected", StringComparison.OrdinalIgnoreCase))
                .Where(donation => donation.DonationType.Equals("Monetary", StringComparison.OrdinalIgnoreCase))
                .Where(IsReceived)
                .Sum(donation => donation.Amount ?? 0m);
            return campaign.RaisedAmount - rejectedRaised;
        });
        var uncampaignedMonetary = validDonations
            .Where(donation => !donation.CampaignId.HasValue)
            .Where(donation => donation.DonationType.Equals("Monetary", StringComparison.OrdinalIgnoreCase))
            .Where(IsReceived)
            .Sum(donation => donation.Amount ?? 0m);
        var totalMonetaryReceived = campaignRaised + uncampaignedMonetary;
        var unallocated = totalMonetaryReceived - allocated;
        if (unallocated < 0m)
        {
            unallocated = 0m;
        }

        var categoryBreakdown = validExpenditures
            .GroupBy(expenditure =>
                string.IsNullOrWhiteSpace(expenditure.Category)
                    ? "Operations"
                    : expenditure.Category)
            .Select(group => new TransparencyCategorySummary(
                group.Key,
                group.Sum(expenditure => expenditure.Amount)))
            .OrderByDescending(item => item.Amount)
            .ToList();

        return Ok(new TransparencyReportResponse(
            totalMonetaryReceived,
            materialReceived,
            allocated,
            unallocated,
            categoryBreakdown,
            campaignSummaries));
    }

    private async Task<decimal> RejectedCampaignTotalAsync(int campaignId, CancellationToken cancellationToken)
    {
        return await _context.Donations.AsNoTracking()
            .Where(donation => donation.CampaignId == campaignId &&
                               donation.ReviewStatus.Equals("Rejected") &&
                               donation.DonationType.Equals("Monetary"))
            .SumAsync(donation => (decimal?)donation.Amount, cancellationToken) ?? 0m;
    }

    private AuditLog CreateReviewAuditLog(string action, string oldValue, string newValue) =>
        new()
        {
            AssistanceRequestId = Guid.Empty,
            Action = action,
            OldValue = oldValue,
            NewValue = newValue,
            UserEmail = User.FindFirstValue(ClaimTypes.Email)
                ?? User.FindFirstValue("email")
                ?? User.Identity?.Name
                ?? string.Empty,
            Timestamp = DateTime.UtcNow
        };

    [HttpGet("my")]
    [Authorize(Roles = "Donor")]
    public async Task<ActionResult<IReadOnlyList<DonationResponse>>> GetMyDonations(
        CancellationToken cancellationToken)
    {
        var subject = User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? User.FindFirstValue("sub")
            ?? User.FindFirstValue(JwtRegisteredClaimNames.Sub);
        if (!Guid.TryParse(subject, out var donorUserId))
        {
            return BadRequest("Unable to identify the logged-in donor.");
        }

        var donations = await _context.Donations.AsNoTracking()
            .Where(donation => donation.DonorUserId == donorUserId)
            .OrderByDescending(donation => donation.CreatedAt)
            .ToListAsync(cancellationToken);
        return Ok(donations.Select(ToResponse).ToList());
    }

    private static DonationResponse ToResponse(Donation donation) =>
        new(
            donation.Id,
            donation.DonorName,
            donation.DonorEmail,
            donation.DonationType,
            donation.Amount,
            donation.ItemDescription,
            donation.Quantity,
            donation.DonorUserId,
            donation.CampaignId,
            donation.Category,
            donation.AllocatedTargetType,
            donation.AllocatedTargetName,
            donation.AllocatedAmount,
            donation.IsFlagged,
            donation.FlagReason,
            donation.ReviewStatus,
            donation.ReviewedBy,
            donation.ReviewedAt.HasValue
                ? new DateTimeOffset(DateTime.SpecifyKind(donation.ReviewedAt.Value, DateTimeKind.Utc))
                : null,
            donation.ReviewNotes,
            donation.Status,
            new DateTimeOffset(DateTime.SpecifyKind(donation.CreatedAt, DateTimeKind.Utc)));

    private static bool IsValidContactEmail(string? email)
    {
        if (string.IsNullOrWhiteSpace(email)) return false;
        var value = email.Trim();
        if (value.Contains("example.invalid", StringComparison.OrdinalIgnoreCase) ||
            value.Contains("placeholder", StringComparison.OrdinalIgnoreCase))
            return false;
        try
        {
            var address = new System.Net.Mail.MailAddress(value);
            return string.Equals(address.Address, value, StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }
}
