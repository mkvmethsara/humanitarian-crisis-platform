using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/analytics")]
[Authorize(Roles = "Coordinator")]
public sealed class AnalyticsController : ControllerBase
{
    private static readonly HashSet<string> SupportedCategories = new(StringComparer.OrdinalIgnoreCase)
    {
        "Food",
        "Water",
        "Medical",
        "Shelter"
    };

    private readonly IDemandForecastingService _demandForecastingService;
    private readonly IGeographicalCoverageService _geographicalCoverageService;
    private readonly ApplicationDbContext _context;

    public AnalyticsController(
        IDemandForecastingService demandForecastingService,
        IGeographicalCoverageService geographicalCoverageService,
        ApplicationDbContext context)
    {
        _demandForecastingService = demandForecastingService;
        _geographicalCoverageService = geographicalCoverageService;
        _context = context;
    }

    /// <summary>Returns recent demand projections and stock-out risk for a resource category.</summary>
    [HttpGet("demand-forecast")]
    [ProducesResponseType(typeof(DemandForecastResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<DemandForecastResponse>> GetDemandForecast(
        [FromQuery] string category = "Food",
        [FromQuery] int days = 7,
        CancellationToken cancellationToken = default)
    {
        if (!SupportedCategories.Contains(category))
        {
            return BadRequest("Category must be Food, Water, Medical, or Shelter.");
        }

        if (days < 1 || days > 90)
        {
            return BadRequest("Days must be between 1 and 90.");
        }

        var forecast = await _demandForecastingService.GetForecastAsync(
            category, days, cancellationToken);
        return Ok(forecast);
    }

    /// <summary>Returns request density clusters and facility coverage for active requests.</summary>
    [HttpGet("geographical-coverage")]
    [ProducesResponseType(typeof(GeographicalCoverageResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<GeographicalCoverageResponse>> GetGeographicalCoverage(
        [FromQuery] double coverageRadiusKm = 10,
        CancellationToken cancellationToken = default)
    {
        if (!double.IsFinite(coverageRadiusKm) || coverageRadiusKm <= 0 || coverageRadiusKm > 500)
        {
            return BadRequest("Coverage radius must be greater than 0 and no more than 500 km.");
        }

        var coverage = await _geographicalCoverageService.GetCoverageAsync(
            coverageRadiusKm, cancellationToken);
        return Ok(coverage);
    }

    /// <summary>Returns live operational performance indicators for coordinators.</summary>
    [HttpGet("operational-kpis")]
    [Authorize(Roles = "Coordinator")]
    [ProducesResponseType(typeof(OperationalKpisResponse), StatusCodes.Status200OK)]
    public async Task<ActionResult<OperationalKpisResponse>> GetOperationalKpis(
        CancellationToken cancellationToken)
    {
        var unresolvedCasesCount = await _context.AssistanceRequests
            .AsNoTracking()
            .CountAsync(
                request => request.Status != RequestStatus.Resolved &&
                    request.Status != RequestStatus.Closed,
                cancellationToken);

        var inventoryItems = await _context.InventoryItems
            .AsNoTracking()
            .Select(item => new { item.AllocatedQuantity, item.Quantity })
            .ToListAsync(cancellationToken);
        var totalQuantity = inventoryItems.Sum(item => (decimal)item.Quantity);
        var allocatedQuantity = inventoryItems.Sum(item => (decimal)item.AllocatedQuantity);
        var resourceUtilisationPercent = totalQuantity > 0
            ? (double)(allocatedQuantity / totalQuantity * 100)
            : 0;

        var shelters = await _context.Shelters
            .AsNoTracking()
            .Select(shelter => new { shelter.CurrentOccupancy, shelter.TotalCapacity })
            .ToListAsync(cancellationToken);
        var totalCapacity = shelters.Sum(shelter => (decimal)shelter.TotalCapacity);
        var currentOccupancy = shelters.Sum(shelter => (decimal)shelter.CurrentOccupancy);
        var shelterOccupancyPercent = totalCapacity > 0
            ? (double)(currentOccupancy / totalCapacity * 100)
            : 0;

        var totalAiDecisions = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .CountAsync(cancellationToken);
        var humanOverrides = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .CountAsync(log => log.HumanOverrideApplied, cancellationToken);
        var aiOverrideFrequencyPercent = totalAiDecisions > 0
            ? (double)humanOverrides / totalAiDecisions * 100
            : 0;

        var requestCreationTimes = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .GroupBy(log => log.AssistanceRequestId)
            .Select(group => new
            {
                RequestId = group.Key,
                CreatedAt = group.Min(log => log.CreatedAt)
            })
            .ToDictionaryAsync(entry => entry.RequestId, entry => entry.CreatedAt, cancellationToken);
        var acceptedRequests = await _context.AssistanceRequests
            .AsNoTracking()
            .Where(request => request.VolunteerId.HasValue && request.AcceptedAt.HasValue)
            .Select(request => new { request.Id, request.AcceptedAt })
            .ToListAsync(cancellationToken);
        var responseTimes = acceptedRequests
            .Where(request =>
                request.AcceptedAt.HasValue &&
                requestCreationTimes.TryGetValue(request.Id, out var createdAt) &&
                request.AcceptedAt.Value >= createdAt)
            .Select(request =>
                (request.AcceptedAt!.Value - requestCreationTimes[request.Id]).TotalMinutes)
            .ToArray();
        var averageResponseTimeMinutes = responseTimes.Length > 0
            ? responseTimes.Average()
            : 0;

        return Ok(new OperationalKpisResponse(
            unresolvedCasesCount,
            averageResponseTimeMinutes,
            resourceUtilisationPercent,
            shelterOccupancyPercent,
            aiOverrideFrequencyPercent));
    }
}

/// <summary>Live operational performance indicators returned to coordinators.</summary>
public sealed record OperationalKpisResponse(
    int UnresolvedCasesCount,
    double AverageResponseTimeMinutes,
    double ResourceUtilisationPercent,
    double ShelterOccupancyPercent,
    double AiOverrideFrequencyPercent);
