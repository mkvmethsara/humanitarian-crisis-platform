using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using HumanitarianPlatform.API.DTOs;
using System.Security.Claims; 
using Microsoft.AspNetCore.Identity; 

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize]
public class VolunteersController : ControllerBase
{
    private readonly ApplicationDbContext _context;
    private readonly UserManager<User> _userManager;

    public VolunteersController(ApplicationDbContext context, UserManager<User> userManager)
    {
        _context = context;
        _userManager = userManager;
    }

    [HttpGet]
    [AllowAnonymous]
    public async Task<ActionResult<IEnumerable<Volunteer>>> GetVolunteers()
    {
        return await _context.Volunteers
            .AsNoTracking()
            .ToListAsync();
    }

    [HttpGet("{id:int}")]
    [AllowAnonymous]
    public async Task<ActionResult<Volunteer>> GetVolunteerById(int id)
    {
        var volunteer = await _context.Volunteers
            .AsNoTracking()
            .FirstOrDefaultAsync(volunteer => volunteer.Id == id);

        if (volunteer == null)
        {
            return NotFound();
        }

        return volunteer;
    }

    [HttpPost]
    [Authorize(Roles = "Coordinator, VolunteerCoordinator")]
    public async Task<ActionResult<Volunteer>> CreateVolunteer(Volunteer volunteer)
    {
        _context.Volunteers.Add(volunteer);
        await _context.SaveChangesAsync();

        return CreatedAtAction(nameof(GetVolunteerById), new { id = volunteer.Id }, volunteer);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = "Coordinator, VolunteerCoordinator")]
    public async Task<IActionResult> UpdateVolunteer(int id, Volunteer volunteer)
    {
        if (id != volunteer.Id)
        {
            return BadRequest("The route id must match the volunteer id.");
        }

        var existingVolunteer = await _context.Volunteers.FindAsync(id);
        if (existingVolunteer == null)
        {
            return NotFound();
        }

        existingVolunteer.FullName = volunteer.FullName;
        existingVolunteer.ContactNumber = volunteer.ContactNumber;
        existingVolunteer.Skills = volunteer.Skills;
        existingVolunteer.IsAvailable = volunteer.IsAvailable;
        existingVolunteer.Latitude = volunteer.Latitude;
        existingVolunteer.Longitude = volunteer.Longitude;

        await _context.SaveChangesAsync();

        return NoContent();
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = "Coordinator, VolunteerCoordinator")]
    public async Task<IActionResult> DeleteVolunteer(int id)
    {
        var volunteer = await _context.Volunteers.FindAsync(id);
        if (volunteer == null)
        {
            return NotFound();
        }

        _context.Volunteers.Remove(volunteer);
        await _context.SaveChangesAsync();

        return NoContent();
    }

    [HttpPatch("{id:int}/status")]
    [Authorize(Roles = "Coordinator, VolunteerCoordinator")]
    public async Task<IActionResult> UpdateVolunteerStatus(int id, [FromBody] UpdateVolunteerStatusDto statusDto)
    {
        var volunteer = await _context.Volunteers.FindAsync(id);
        if (volunteer == null)
        {
            return NotFound();
        }

        if (!volunteer.UserId.HasValue)
        {
            return BadRequest("Volunteer is not linked to a user account.");
        }

        var user = await _context.Users
            .FirstOrDefaultAsync(candidate => candidate.Id == volunteer.UserId.Value);
        if (user is null)
        {
            return BadRequest("Linked volunteer user was not found.");
        }

        volunteer.IsAvailable = statusDto.IsAvailable;
        user.IsAvailable = statusDto.IsAvailable;
        await _context.SaveChangesAsync();

        return NoContent();
    }

    [HttpPut("duty-status")]
    [Authorize(Roles = "FieldVolunteer")]
    public async Task<IActionResult> UpdateDutyStatus([FromBody] DutyStatusUpdateDto request)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrWhiteSpace(userId))
        {
            return Unauthorized();
        }

        var user = await _userManager.FindByIdAsync(userId);
        if (user is null)
        {
            return Unauthorized();
        }

        var volunteer = await _context.Volunteers
            .FirstOrDefaultAsync(candidate => candidate.UserId == user.Id);
        if (volunteer is null)
        {
            return BadRequest("Linked volunteer profile was not found.");
        }

        volunteer.IsAvailable = request.IsAvailable;
        user.IsAvailable = request.IsAvailable;
        await _context.SaveChangesAsync();

        return Ok(new { isAvailable = user.IsAvailable });
    }
}