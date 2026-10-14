using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize]
public class VolunteersController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public VolunteersController(ApplicationDbContext context)
    {
        _context = context;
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
    public async Task<ActionResult<Volunteer>> CreateVolunteer(Volunteer volunteer)
    {
        _context.Volunteers.Add(volunteer);
        await _context.SaveChangesAsync();

        return CreatedAtAction(nameof(GetVolunteerById), new { id = volunteer.Id }, volunteer);
    }

    [HttpPut("{id:int}")]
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
}