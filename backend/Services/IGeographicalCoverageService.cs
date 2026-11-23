using HumanitarianPlatform.API.DTOs;

namespace HumanitarianPlatform.API.Services;

public interface IGeographicalCoverageService
{
    Task<GeographicalCoverageResponse> GetCoverageAsync(
        double coverageRadiusKm,
        CancellationToken cancellationToken);
}
