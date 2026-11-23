using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/routing")]
[Authorize]
public sealed class RoutingController : ControllerBase
{
    private readonly IRoutingService _routingService;

    public RoutingController(IRoutingService routingService)
    {
        _routingService = routingService;
    }

    /// <summary>Calculates a road route between two geographic coordinates.</summary>
    [HttpGet("route")]
    [ProducesResponseType(typeof(RoutingResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<RoutingResponse>> GetRoute(
        [FromQuery(Name = "fromLat")] double fromLatitude,
        [FromQuery(Name = "fromLng")] double fromLongitude,
        [FromQuery(Name = "toLat")] double toLatitude,
        [FromQuery(Name = "toLng")] double toLongitude,
        CancellationToken cancellationToken)
    {
        if (!IsValidCoordinate(fromLatitude, fromLongitude) ||
            !IsValidCoordinate(toLatitude, toLongitude))
        {
            return BadRequest("Route coordinates must be finite valid latitude and longitude values.");
        }

        var route = await _routingService.CalculateRouteAsync(
            fromLatitude, fromLongitude, toLatitude, toLongitude, cancellationToken);
        return Ok(route);
    }

    private static bool IsValidCoordinate(double latitude, double longitude) =>
        double.IsFinite(latitude) &&
        double.IsFinite(longitude) &&
        latitude is >= -90 and <= 90 &&
        longitude is >= -180 and <= 180;
}
