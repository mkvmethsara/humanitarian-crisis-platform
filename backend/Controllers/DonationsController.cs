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
            CreatedAt = DateTime.UtcNow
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
            donation.Status,
            new DateTimeOffset(DateTime.SpecifyKind(donation.CreatedAt, DateTimeKind.Utc)));
}
