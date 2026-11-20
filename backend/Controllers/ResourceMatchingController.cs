using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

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
}