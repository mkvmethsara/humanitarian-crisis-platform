using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize]
public class AssistanceRequestsController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public AssistanceRequestsController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpPost]
    [AllowAnonymous]
    public async Task<ActionResult> CreateRequest([FromBody] CreateAssistanceRequestDto dto)
    {
        var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue(JwtRegisteredClaimNames.Sub);
        Guid? requesterId = null;

        if (!string.IsNullOrWhiteSpace(userIdClaim))
        {
            if (!Guid.TryParse(userIdClaim, out var authenticatedRequesterId))
            {
                return Unauthorized("Invalid token claims. User ID is not a valid GUID.");
            }

            requesterId = authenticatedRequesterId;
        }

        var request = new AssistanceRequest
        {
            RequesterId = requesterId,
            Title = dto.Title,
            Description = dto.Description,
            Severity = dto.Severity,
            CrisisType = dto.CrisisType,
            Latitude = dto.Latitude,
            Longitude = dto.Longitude,
            ContactNumber = dto.ContactNumber,
            Status = RequestStatus.Pending
        };

        _context.AssistanceRequests.Add(request);
        await _context.SaveChangesAsync();

        return CreatedAtAction(nameof(GetRequestById), new { id = request.Id }, request);
    }

    [HttpGet]
    [Authorize]
    public async Task<ActionResult<IEnumerable<AssistanceRequest>>> GetRequests()
    {
        var requests = await _context.AssistanceRequests
            .OrderByDescending(request => request.Id)
            .ToListAsync();

        return Ok(requests);
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult> GetRequestById(int id)
    {
        var request = await _context.AssistanceRequests.FindAsync(id);

        if (request == null)
        {
            return NotFound();
        }

        return Ok(request);
    }
}

public record CreateAssistanceRequestDto(
    string Title,
    string Description,
    CrisisSeverity Severity,
    string CrisisType,
    double Latitude,
    double Longitude,
    string? ContactNumber = null
);