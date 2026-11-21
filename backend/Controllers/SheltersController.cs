using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Hubs;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize]
public class SheltersController : ControllerBase
{
    private readonly ApplicationDbContext _context;
    private readonly UserManager<User> _userManager;
    private readonly IHubContext<CrisisHub> _hubContext;

    public SheltersController(
        ApplicationDbContext context,
        UserManager<User> userManager,
        IHubContext<CrisisHub> hubContext)
    {
        _context = context;
        _userManager = userManager;
        _hubContext = hubContext;
    }

    [HttpGet("my-shelter")]
    [Authorize]
    public async Task<ActionResult<Shelter>> GetMyShelter()
    {
        var userId =
            User.FindFirstValue(ClaimTypes.NameIdentifier) ??
            User.FindFirstValue(JwtRegisteredClaimNames.Sub);

        if (string.IsNullOrWhiteSpace(userId))
        {
            return Unauthorized("The authenticated user ID is missing from the token.");
        }

        var shelter = await _context.Shelters
            .AsNoTracking()
            .FirstOrDefaultAsync(candidate => candidate.ManagerId == userId);

        if (shelter == null)
        {
            return NotFound();
        }

        return shelter;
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
    [Authorize(Roles = "Coordinator, ShelterManager")]
    public async Task<ActionResult<Shelter>> CreateShelter(CreateShelterRequest request)
    {
        string? managerId = null;
        if (!string.IsNullOrWhiteSpace(request.ManagerEmail))
        {
            var manager = await _userManager.FindByEmailAsync(request.ManagerEmail.Trim());
            if (manager == null || manager.Role != UserRole.ShelterManager)
            {
                return BadRequest("Manager email must belong to an existing ShelterManager.");
            }

            managerId = manager.Id.ToString();
        }

        var shelter = new Shelter
        {
            Name = request.Name,
            Latitude = request.Latitude,
            Longitude = request.Longitude,
            TotalCapacity = request.TotalCapacity,
            CurrentOccupancy = request.CurrentOccupancy,
            ContactNumber = request.ContactNumber,
            ManagerId = managerId
        };

        _context.Shelters.Add(shelter);
        await _context.SaveChangesAsync();

        return CreatedAtAction(nameof(GetShelterById), new { id = shelter.Id }, shelter);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = "Coordinator, ShelterManager")]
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
        await _hubContext.Clients.All.SendAsync("ReceiveEmergencyUpdate", "ShelterUpdated");

        return NoContent();
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = "Coordinator, ShelterManager")]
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

public record CreateShelterRequest(
    string Name,
    double Latitude,
    double Longitude,
    int TotalCapacity,
    int CurrentOccupancy,
    string ContactNumber,
    string? ManagerEmail = null
);