using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/citizen")]
[Authorize(Roles = "Citizen")]
public class CitizenProfileController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public CitizenProfileController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpGet("profile")]
    public async Task<ActionResult<HouseholdProfile>> GetProfile(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentUserId(out var userId))
        {
            return Unauthorized();
        }

        var profile = await _context.HouseholdProfiles
            .AsNoTracking()
            .SingleOrDefaultAsync(item => item.UserId == userId, cancellationToken);

        return Ok(profile ?? new HouseholdProfile
        {
            UserId = userId,
            HouseholdSize = 1
        });
    }

    [HttpPut("profile")]
    public async Task<ActionResult<HouseholdProfile>> UpdateProfile(
        [FromBody] HouseholdProfileUpdateDto request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentUserId(out var userId))
        {
            return Unauthorized();
        }

        if (request is null)
        {
            return BadRequest("Profile data is required.");
        }

        if (request.HouseholdSize < 1)
        {
            return BadRequest("Household size must be at least 1.");
        }

        if (string.IsNullOrWhiteSpace(request.FullName) ||
            string.IsNullOrWhiteSpace(request.PhoneNumber) ||
            string.IsNullOrWhiteSpace(request.Address))
        {
            return BadRequest("Full name, phone number, and address are required.");
        }

        var profile = await _context.HouseholdProfiles
            .SingleOrDefaultAsync(item => item.UserId == userId, cancellationToken);

        if (profile is null)
        {
            profile = new HouseholdProfile { UserId = userId };
            _context.HouseholdProfiles.Add(profile);
        }

        profile.FullName = request.FullName.Trim();
        profile.PhoneNumber = request.PhoneNumber.Trim();
        profile.Address = request.Address.Trim();
        profile.HouseholdSize = request.HouseholdSize;
        profile.HasElderlyOrChildren = request.HasElderlyOrChildren;
        profile.AccessibilityNeeds = request.AccessibilityNeeds?.Trim() ?? string.Empty;
        profile.MedicalNotes = request.MedicalNotes?.Trim() ?? string.Empty;
        profile.EmergencyContactName = request.EmergencyContactName?.Trim() ?? string.Empty;
        profile.EmergencyContactPhone = request.EmergencyContactPhone?.Trim() ?? string.Empty;
        profile.UpdatedAt = DateTime.UtcNow;

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(profile);
    }

    [HttpGet("requests")]
    public async Task<ActionResult<IEnumerable<AssistanceRequest>>> GetMyRequests(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentUserId(out var userId))
        {
            return Unauthorized();
        }

        var requests = await _context.AssistanceRequests
            .AsNoTracking()
            .Where(request => request.RequesterId == userId)
            .OrderByDescending(request => request.Id)
            .ToListAsync(cancellationToken);

        return Ok(requests);
    }

    private bool TryGetCurrentUserId(out Guid userId)
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? User.FindFirstValue(JwtRegisteredClaimNames.Sub);
        return Guid.TryParse(value, out userId);
    }
}

public sealed class HouseholdProfileUpdateDto
{
    public string FullName { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public int HouseholdSize { get; set; } = 1;
    public bool HasElderlyOrChildren { get; set; }
    public string? AccessibilityNeeds { get; set; }
    public string? MedicalNotes { get; set; }
    public string? EmergencyContactName { get; set; }
    public string? EmergencyContactPhone { get; set; }
}
