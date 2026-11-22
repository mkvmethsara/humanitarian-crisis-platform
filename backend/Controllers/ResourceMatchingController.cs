using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Roles = "Coordinator")]
public class ResourceMatchingController : ControllerBase
{
    private readonly IResourceMatchingService _resourceMatchingService;

    public ResourceMatchingController(IResourceMatchingService resourceMatchingService)
    {
        _resourceMatchingService = resourceMatchingService;
    }

    [HttpGet("{assistanceRequestId:guid}")]
    public async Task<ActionResult<ResourceMatchResultDto>> GetRecommendedResources(
        Guid assistanceRequestId)
    {
        var result = await _resourceMatchingService.GetRecommendedResourcesAsync(assistanceRequestId);

        return result is null
            ? NotFound()
            : Ok(result);
    }

    [HttpPost("{assistanceRequestId:guid}/shelters/{shelterId:int}/recommend")]
    [ProducesResponseType(typeof(ShelterRecommendationActionDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<ShelterRecommendationActionDto>> RecommendShelter(
        Guid assistanceRequestId,
        int shelterId,
        CancellationToken cancellationToken)
    {
        var coordinatorEmail = User.FindFirstValue(ClaimTypes.Email)
            ?? User.FindFirstValue("email")
            ?? User.Identity?.Name
            ?? string.Empty;
        var status = await _resourceMatchingService.RecommendShelterAsync(
            assistanceRequestId, shelterId, coordinatorEmail, cancellationToken);

        return status switch
        {
            ShelterRecommendationStatus.NotFound => NotFound(),
            ShelterRecommendationStatus.Unavailable =>
                Conflict("The selected shelter is inactive or has no remaining capacity."),
            _ => Ok(new ShelterRecommendationActionDto(
                assistanceRequestId, shelterId, "Recommended"))
        };
    }
}