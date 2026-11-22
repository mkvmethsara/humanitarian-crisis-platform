using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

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

    public AnalyticsController(
        IDemandForecastingService demandForecastingService,
        IGeographicalCoverageService geographicalCoverageService)
    {
        _demandForecastingService = demandForecastingService;
        _geographicalCoverageService = geographicalCoverageService;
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
}
