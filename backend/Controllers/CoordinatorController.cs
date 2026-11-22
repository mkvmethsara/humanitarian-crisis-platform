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
        if (!Guid.TryParse(dto.VolunteerId.ToString(), out Guid volunteerId))
        {
            return BadRequest("VolunteerId must be a valid GUID.");
        }

        var request = await _context.AssistanceRequests
            .FirstOrDefaultAsync(assistanceRequest => assistanceRequest.Id == id);
        if (request == null)
        {
            return NotFound();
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
}
