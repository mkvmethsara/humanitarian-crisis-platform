using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize(Roles = "Coordinator")]
public class CoordinatorController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public CoordinatorController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpPut("requests/{id:guid}/dispatch")]
    public async Task<IActionResult> DispatchVolunteer(Guid id, [FromBody] DispatchVolunteerDto dto)
    {
        if (!Guid.TryParse(dto.VolunteerId, out var volunteerId) || volunteerId == Guid.Empty)
        {
            return BadRequest("VolunteerId must be a valid GUID.");
        }

        var request = await _context.AssistanceRequests
            .FirstOrDefaultAsync(assistanceRequest => assistanceRequest.Id == id);
        if (request == null)
        {
            return NotFound();
        }

        if (request.Status is RequestStatus.Resolved or RequestStatus.Closed)
        {
            return BadRequest("Resolved or closed requests cannot be dispatched.");
        }

        var user = await _context.Users
            .FirstOrDefaultAsync(candidate => candidate.Id == volunteerId);
        if (user is null)
        {
            return BadRequest("Target volunteer user was not found.");
        }

        var volunteer = await _context.Volunteers
            .FirstOrDefaultAsync(candidate => candidate.UserId == volunteerId);
        if (volunteer is null || !volunteer.IsVerified)
        {
            return BadRequest("Target volunteer is not verified.");
        }

        var isAvailable = volunteer.IsAvailable;

        if (!isAvailable)
        {
            return BadRequest("Target volunteer is unavailable.");
        }

        if (request.VolunteerId is Guid previousVolunteerId && previousVolunteerId != volunteerId)
        {
            var previousVolunteer = await _context.Volunteers
                .FirstOrDefaultAsync(candidate => candidate.UserId == previousVolunteerId);
            var previousUser = await _context.Users
                .FirstOrDefaultAsync(candidate => candidate.Id == previousVolunteerId);
            if (previousVolunteer is not null)
            {
                previousVolunteer.IsAvailable = true;
            }

            if (previousUser is not null)
            {
                previousUser.IsAvailable = true;
            }
        }

        request.VolunteerId = volunteerId;
        request.Status = RequestStatus.Assigned;
        request.AssignmentStatus = "PendingAcceptance";
        request.AcceptedAt = null;
        request.CompletedAt = null;
        request.CompletionNotes = null;
        request.HoursLogged = null;
        volunteer.IsAvailable = false;
        user.IsAvailable = false;

        await _context.SaveChangesAsync();

        return Ok();
    }

    [HttpGet("operational-summary")]
    [ProducesResponseType(typeof(CoordinatorOperationalSummaryResponse), StatusCodes.Status200OK)]
    public async Task<ActionResult<CoordinatorOperationalSummaryResponse>> GetOperationalSummary(
        CancellationToken cancellationToken)
    {
        var requests = await _context.AssistanceRequests
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        var activeRequests = requests
            .Where(request => request.Status is not (RequestStatus.Resolved or RequestStatus.Closed))
            .ToList();
        var creationTimes = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .GroupBy(log => log.AssistanceRequestId)
            .Select(logs => new
            {
                RequestId = logs.Key,
                CreatedAt = logs.Min(log => log.CreatedAt)
            })
            .ToDictionaryAsync(log => log.RequestId, log => log.CreatedAt, cancellationToken);
        var overdueCutoff = DateTime.UtcNow.AddHours(-24);
        var totals = new OperationalTotalsResponse(
            activeRequests.Count,
            activeRequests.Count(request =>
                creationTimes.TryGetValue(request.Id, out var createdAt) && createdAt <= overdueCutoff),
            activeRequests.Count(request =>
                request.Severity is CrisisSeverity.High or CrisisSeverity.Critical),
            requests.Count(request => request.Status is RequestStatus.Resolved or RequestStatus.Closed));

        var assignmentsByVolunteer = requests
            .Where(request => request.VolunteerId.HasValue)
            .GroupBy(request => request.VolunteerId!.Value)
            .ToDictionary(group => group.Key, group => group.ToList());
        var volunteers = await _context.Volunteers
            .AsNoTracking()
            .OrderBy(volunteer => volunteer.FullName)
            .ToListAsync(cancellationToken);
        var workloads = volunteers.Select(volunteer =>
        {
            var volunteerAssignments = volunteer.UserId is Guid userId &&
                assignmentsByVolunteer.TryGetValue(userId, out var matchingAssignments)
                    ? matchingAssignments
                    : [];
            return new VolunteerWorkloadResponse(
                volunteer.Id,
                volunteer.UserId,
                volunteer.FullName,
                volunteerAssignments.Count(assignment =>
                    assignment.Status is not (RequestStatus.Resolved or RequestStatus.Closed)),
                volunteerAssignments.Count(assignment =>
                    assignment.Status is RequestStatus.Resolved or RequestStatus.Closed),
                volunteer.IsAvailable);
        }).ToList();

        var shortages = await _context.InventoryItems
            .AsNoTracking()
            .Where(item => item.Quantity - item.AllocatedQuantity <= item.MinimumThreshold)
            .OrderBy(item => item.Name)
            .Select(item => new ResourceShortageResponse(
                item.Id,
                item.Name,
                item.Category,
                item.Quantity - item.AllocatedQuantity,
                item.MinimumThreshold,
                item.Unit,
                item.Location))
            .ToListAsync(cancellationToken);

        return Ok(new CoordinatorOperationalSummaryResponse(totals, workloads, shortages));
    }
}
