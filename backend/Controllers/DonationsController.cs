using System.Security.Claims;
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

        var donation = new Donation
        {
            DonorName = request.DonorName.Trim(),
            DonorEmail = string.IsNullOrWhiteSpace(request.DonorEmail) ? null : request.DonorEmail.Trim(),
            DonationType = isMonetary ? "Monetary" : "Supply",
            Amount = isMonetary ? request.Amount : null,
            ItemDescription = isSupply ? request.ItemDescription!.Trim() : null,
            Quantity = isSupply ? request.Quantity : null,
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

    private static DonationResponse ToResponse(Donation donation) =>
        new(
            donation.Id,
            donation.DonorName,
            donation.DonorEmail,
            donation.DonationType,
            donation.Amount,
            donation.ItemDescription,
            donation.Quantity,
            donation.Status,
            new DateTimeOffset(DateTime.SpecifyKind(donation.CreatedAt, DateTimeKind.Utc)));
}
