using System.Security.Claims;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/campaigns")]
public class CampaignsController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public CampaignsController(ApplicationDbContext context)
    {
        _context = context;
    }

    [AllowAnonymous]
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<CampaignResponse>>> GetCampaigns(
        CancellationToken cancellationToken)
    {
        var campaigns = await _context.Campaigns.AsNoTracking()
            .Where(campaign => campaign.Status == "Active")
            .OrderByDescending(campaign => campaign.CreatedAt)
            .ToListAsync(cancellationToken);

        var campaignIds = campaigns.Select(campaign => campaign.Id).ToList();
        var expenditures = await _context.Expenditures.AsNoTracking()
            .Where(expenditure => campaignIds.Contains(expenditure.CampaignId))
            .Where(expenditure => !expenditure.ReviewStatus.Equals("Rejected"))
            .GroupBy(expenditure => expenditure.CampaignId)
            .Select(group => new { CampaignId = group.Key, Total = group.Sum(item => item.Amount) })
            .ToDictionaryAsync(item => item.CampaignId, item => item.Total, cancellationToken);

        return Ok(campaigns.Select(campaign =>
            ToResponse(campaign, expenditures.GetValueOrDefault(campaign.Id))).ToList());
    }

    [Authorize(Roles = "Coordinator")]
    [HttpPost]
    public async Task<ActionResult<CampaignResponse>> CreateCampaign(
        [FromBody] CreateCampaignRequest request,
        CancellationToken cancellationToken)
    {
        var validation = ValidateCampaign(request);
        if (validation is not null) return validation;

        var campaign = new Campaign
        {
            Title = request.Title.Trim(),
            Description = request.Description.Trim(),
            CrisisEventId = request.CrisisEventId,
            TargetAmount = request.TargetAmount,
            RaisedAmount = request.RaisedAmount,
            StartDate = request.StartDate,
            EndDate = request.EndDate,
            Status = NormalizeStatus(request.Status),
            CreatedBy = GetUserEmail(),
            CreatedAt = DateTime.UtcNow
        };
        _context.Campaigns.Add(campaign);
        await _context.SaveChangesAsync(cancellationToken);
        return CreatedAtAction(nameof(GetCampaigns), null, ToResponse(campaign, 0m));
    }

    [Authorize(Roles = "Coordinator")]
    [HttpPut("{id:int}")]
    public async Task<ActionResult<CampaignResponse>> UpdateCampaign(
        int id,
        [FromBody] CreateCampaignRequest request,
        CancellationToken cancellationToken)
    {
        var validation = ValidateCampaign(request);
        if (validation is not null) return validation;
        var campaign = await _context.Campaigns.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (campaign is null) return NotFound();

        campaign.Title = request.Title.Trim();
        campaign.Description = request.Description.Trim();
        campaign.CrisisEventId = request.CrisisEventId;
        campaign.TargetAmount = request.TargetAmount;
        campaign.RaisedAmount = request.RaisedAmount;
        campaign.StartDate = request.StartDate;
        campaign.EndDate = request.EndDate;
        campaign.Status = NormalizeStatus(request.Status);
        await _context.SaveChangesAsync(cancellationToken);
        var total = await _context.Expenditures
            .Where(expenditure => expenditure.CampaignId == id)
            .Where(expenditure => !expenditure.ReviewStatus.Equals("Rejected"))
            .SumAsync(expenditure => (decimal?)expenditure.Amount, cancellationToken) ?? 0m;
        return Ok(ToResponse(campaign, total));
    }

    [Authorize(Roles = "Coordinator")]
    [HttpPost("{id:int}/expenditures")]
    public async Task<ActionResult<CampaignResponse>> RecordExpenditure(
        int id,
        [FromBody] RecordExpenditureRequest request,
        CancellationToken cancellationToken)
    {
        var campaign = await _context.Campaigns.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (campaign is null) return NotFound();

        var category = request.Category.Trim();
        if (!new[] { "Food", "Medical", "Shelter", "Logistics", "Operations" }
            .Contains(category, StringComparer.OrdinalIgnoreCase))
        {
            return BadRequest("Category must be Food, Medical, Shelter, Logistics, or Operations.");
        }
        if (request.Amount <= 0)
            return BadRequest("Expenditure amount must be greater than zero.");
        if (string.IsNullOrWhiteSpace(request.Description) || string.IsNullOrWhiteSpace(request.RecipientOrVendor))
            return BadRequest("Description and recipient or vendor are required.");

        var totalExpenditures = await _context.Expenditures
            .Where(expenditure => expenditure.CampaignId == id)
            .Where(expenditure => !expenditure.ReviewStatus.Equals("Rejected"))
            .SumAsync(expenditure => (decimal?)expenditure.Amount, cancellationToken) ?? 0m;
        if (request.Amount > campaign.RaisedAmount - totalExpenditures)
        {
            return BadRequest("Expenditure exceeds the available campaign funds.");
        }

        _context.Expenditures.Add(new Expenditure
        {
            CampaignId = id,
            Category = category,
            Amount = request.Amount,
            Description = request.Description.Trim(),
            RecipientOrVendor = request.RecipientOrVendor.Trim(),
            RecordedBy = GetUserEmail(),
            SpentAt = DateTime.UtcNow
        });
        await _context.SaveChangesAsync(cancellationToken);

        var updatedTotal = totalExpenditures + request.Amount;
        return Ok(ToResponse(campaign, updatedTotal));
    }

    private ActionResult? ValidateCampaign(CreateCampaignRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Title) || string.IsNullOrWhiteSpace(request.Description))
            return BadRequest("Title and description are required.");
        if (request.TargetAmount <= 0)
            return BadRequest("Target amount must be greater than zero.");
        if (request.RaisedAmount < 0)
            return BadRequest("Raised amount cannot be negative.");
        if (request.EndDate < request.StartDate)
            return BadRequest("End date cannot be before start date.");
        if (!new[] { "Active", "Completed", "Paused" }.Contains(request.Status, StringComparer.OrdinalIgnoreCase))
            return BadRequest("Status must be Active, Completed, or Paused.");
        return null;
    }

    private static string NormalizeStatus(string status) =>
        status.Trim().ToLowerInvariant() switch
        {
            "completed" => "Completed",
            "paused" => "Paused",
            _ => "Active"
        };

    private string GetUserEmail() =>
        User.FindFirstValue(ClaimTypes.Email)
        ?? User.FindFirstValue("email")
        ?? User.Identity?.Name
        ?? string.Empty;

    private static CampaignResponse ToResponse(Campaign campaign, decimal totalExpenditures) =>
        new(
            campaign.Id,
            campaign.Title,
            campaign.Description,
            campaign.CrisisEventId,
            campaign.TargetAmount,
            campaign.RaisedAmount,
            totalExpenditures,
            campaign.RaisedAmount - totalExpenditures,
            new DateTimeOffset(DateTime.SpecifyKind(campaign.StartDate, DateTimeKind.Utc)),
            new DateTimeOffset(DateTime.SpecifyKind(campaign.EndDate, DateTimeKind.Utc)),
            campaign.Status,
            campaign.CreatedBy,
            new DateTimeOffset(DateTime.SpecifyKind(campaign.CreatedAt, DateTimeKind.Utc)));
}
