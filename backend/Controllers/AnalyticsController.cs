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

    public AnalyticsController(IDemandForecastingService demandForecastingService)
    {
        _demandForecastingService = demandForecastingService;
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
}
