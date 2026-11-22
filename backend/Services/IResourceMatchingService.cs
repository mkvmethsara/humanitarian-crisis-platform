using HumanitarianPlatform.API.DTOs;

namespace HumanitarianPlatform.API.Services;

public interface IResourceMatchingService
{
    Task<ResourceMatchResultDto?> GetRecommendedResourcesAsync(Guid assistanceRequestId);
    Task<ShelterRecommendationStatus> RecommendShelterAsync(
        Guid assistanceRequestId,
        int shelterId,
        string coordinatorEmail,
        CancellationToken cancellationToken);
}
