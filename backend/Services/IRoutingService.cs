using HumanitarianPlatform.API.DTOs;

namespace HumanitarianPlatform.API.Services;

public interface IRoutingService
{
    Task<RoutingResponse> CalculateRouteAsync(
        double fromLatitude,
        double fromLongitude,
        double toLatitude,
        double toLongitude,
        CancellationToken cancellationToken);
}
