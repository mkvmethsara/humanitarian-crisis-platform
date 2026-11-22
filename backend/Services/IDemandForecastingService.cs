using HumanitarianPlatform.API.DTOs;

namespace HumanitarianPlatform.API.Services;

public interface IDemandForecastingService
{
    Task<DemandForecastResponse> GetForecastAsync(
        string category,
        int days,
        CancellationToken cancellationToken);
}
