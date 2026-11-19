using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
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
    private readonly ICrisisClassificationService _classificationService;

    public AssistanceRequestsController(
        ApplicationDbContext context,
        ICrisisClassificationService classificationService)
    {
        _context = context;
        _classificationService = classificationService;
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

        request.Severity = await _classificationService.ClassifySeverityAsync(request);

        _context.AssistanceRequests.Add(request);
        await _context.SaveChangesAsync();

        return CreatedAtAction(nameof(GetRequestById), new { id = request.Id }, request);
    }

    [HttpPut("{id:guid}/override-severity")]
    [Authorize(Roles = "Coordinator")]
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

        var aiDecisionAuditLogs = await _context.AiDecisionAuditLogs
            .Where(log => log.AssistanceRequestId == request.Id)
            .ToListAsync();

        foreach (var aiDecisionAuditLog in aiDecisionAuditLogs)
        {
            aiDecisionAuditLog.HumanOverrideApplied = true;
        }

        await _context.SaveChangesAsync();

        return Ok(new { message = "Request severity overridden successfully." });
    }

    [HttpPut("{id:guid}/dispatch")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult> DispatchVolunteer(Guid id, [FromBody] DispatchVolunteerDto dto)
    {
        var request = await _context.AssistanceRequests.FindAsync(id);
        if (request == null)
        {
            return NotFound("Assistance request not found.");
        }

        request.VolunteerId = dto.VolunteerId;
        request.Status = RequestStatus.Assigned;

        await _context.SaveChangesAsync();

        return Ok(new { message = "Volunteer dispatched successfully.", request });
    }

    [HttpPut("/api/Requests/{id:guid}/status")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<AssistanceRequest>> UpdateStatus(Guid id, [FromBody] string? status)
    {
        var request = await _context.AssistanceRequests.FindAsync(id);
        if (request == null)
        {
            return NotFound();
        }

        if (string.IsNullOrWhiteSpace(status))
        {
            return BadRequest("Status is required.");
        }

        var normalizedStatus = status.Trim().Replace(" ", string.Empty);
        if (!Enum.TryParse<RequestStatus>(normalizedStatus, true, out var parsedStatus) ||
            parsedStatus is not (RequestStatus.Acknowledged or RequestStatus.EnRoute or RequestStatus.Resolved))
        {
            return BadRequest("Status must be Acknowledged, EnRoute, or Resolved.");
        }

        if (parsedStatus is RequestStatus.Acknowledged or RequestStatus.EnRoute)
        {
            var userIdClaim =
                User.FindFirstValue(ClaimTypes.NameIdentifier) ??
                User.FindFirstValue(JwtRegisteredClaimNames.Sub);

            if (!Guid.TryParse(userIdClaim, out var volunteerId))
            {
                return Unauthorized("The authenticated user ID is missing or invalid.");
            }

            request.VolunteerId = volunteerId;
        }

        request.Status = parsedStatus;
        await _context.SaveChangesAsync();

        return Ok(request);
    }

    [HttpGet]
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

public record DispatchVolunteerDto(
    Guid VolunteerId
);