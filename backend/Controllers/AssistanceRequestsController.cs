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

    [HttpPut("{id:guid}/override-severity")]
    [Authorize]
    public async Task<ActionResult> OverrideSeverity(Guid id, [FromBody] string newSeverity)
    {
        if (!Enum.TryParse<CrisisSeverity>(newSeverity, ignoreCase: true, out var severity) ||
            !Enum.IsDefined(severity))
        {
            return BadRequest("Severity must be one of: Low, Medium, High, or Critical.");
        }

        var request = await _context.AssistanceRequests.FindAsync(id);
        if (request == null)
        {
            return NotFound();
        }

        var originalSeverity = request.Severity.ToString();
        var userEmail = User.FindFirstValue(ClaimTypes.Email)
            ?? User.FindFirstValue(JwtRegisteredClaimNames.Email)
            ?? User.Identity?.Name;

        if (string.IsNullOrWhiteSpace(userEmail))
        {
            return Unauthorized("The authenticated user email is missing from the token.");
        }

        request.Severity = severity;
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = request.Id,
            Action = "SeverityOverride",
            OldValue = originalSeverity,
            NewValue = severity.ToString(),
            UserEmail = userEmail
        });

        await _context.SaveChangesAsync();

        return Ok(new { message = "Request severity overridden successfully." });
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

    [HttpGet("{id:guid}")]
    public async Task<ActionResult> GetRequestById(Guid id)
    {
        var request = await _context.AssistanceRequests.FindAsync(id);

        if (request == null)
        {
            return NotFound();
        }

        return Ok(request);

    }
    [HttpPut("{id:guid}/status")]
    [Authorize]
    public async Task<ActionResult> UpdateStatus(Guid id, [FromBody] string newStatusString)
    {
        if (!Enum.TryParse<RequestStatus>(newStatusString, true, out var newStatus))
        {
            return BadRequest("Status must be Pending, Assigned, Resolved, or Closed.");
        }

        var request = await _context.AssistanceRequests.FindAsync(id);
        if (request == null)
        {
            return NotFound();
        }

        // Rule: Closed වුණු රික්වෙස්ට් එකක් ආයෙත් Pending කරන්න බෑ
        if (request.Status == RequestStatus.Closed && newStatus == RequestStatus.Pending)
        {
            return BadRequest("Cannot change a Closed request back to Pending.");
        }

        request.Status = newStatus;
        await _context.SaveChangesAsync();

        return Ok(new { message = "Request status updated successfully.", currentStatus = request.Status.ToString() });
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