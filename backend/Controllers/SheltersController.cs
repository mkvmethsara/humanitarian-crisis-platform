using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize]
public class SheltersController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public SheltersController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpGet]
    [AllowAnonymous]
    public async Task<ActionResult<IEnumerable<Shelter>>> GetShelters()
    {
        return await _context.Shelters
            .AsNoTracking()
            .ToListAsync();
    }

    [HttpGet("{id:int}")]
    [AllowAnonymous]
    public async Task<ActionResult<Shelter>> GetShelterById(int id)
    {
        var shelter = await _context.Shelters
            .AsNoTracking()
            .FirstOrDefaultAsync(shelter => shelter.Id == id);

        if (shelter == null)
        {
            return NotFound();
        }

        return shelter;
    }

    [HttpPost]
    public async Task<ActionResult<Shelter>> CreateShelter(Shelter shelter)
    {
        _context.Shelters.Add(shelter);
        await _context.SaveChangesAsync();

        return CreatedAtAction(nameof(GetShelterById), new { id = shelter.Id }, shelter);
    }

    [HttpPut("{id:int}")]
    public async Task<IActionResult> UpdateShelter(int id, Shelter shelter)
    {
        if (id != shelter.Id)
        {
            return BadRequest("The route id must match the shelter id.");
        }

        var existingShelter = await _context.Shelters.FindAsync(id);
        if (existingShelter == null)
        {
            return NotFound();
        }

        existingShelter.Name = shelter.Name;
        existingShelter.Latitude = shelter.Latitude;
        existingShelter.Longitude = shelter.Longitude;
        existingShelter.TotalCapacity = shelter.TotalCapacity;
        existingShelter.CurrentOccupancy = shelter.CurrentOccupancy;
        existingShelter.ContactNumber = shelter.ContactNumber;

        await _context.SaveChangesAsync();

        return NoContent();
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> DeleteShelter(int id)
    {
        var shelter = await _context.Shelters.FindAsync(id);
        if (shelter == null)
        {
            return NotFound();
        }

        _context.Shelters.Remove(shelter);
        await _context.SaveChangesAsync();

        return NoContent();
    }
}