using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using HumanitarianPlatform.API.DTOs;
using System.Security.Claims; 
using Microsoft.AspNetCore.Identity; 

namespace HumanitarianPlatform.API.Controllers;

/// <summary>Profile fields a volunteer may update, including the optional photo URL.</summary>
public sealed record UpdateMyVolunteerProfileRequest
{
    public string? Skills { get; init; }
    public string? Certifications { get; init; }
    public double Latitude { get; init; }
    public double Longitude { get; init; }
    public bool IsAvailable { get; init; }
    public string? AvailableDays { get; init; }
    public string? AvailableShift { get; init; }
    public string? ProfilePhotoUrl { get; init; }
}

/// <summary>Volunteer profile data returned to its owner.</summary>
public sealed record VolunteerProfileWithPhotoResponse(
    int Id,
    Guid? UserId,
    string FullName,
    string ContactNumber,
    string Skills,
    string? Certifications,
    bool IsVerified,
    string? VerifiedBy,
    DateTime? VerifiedAt,
    string? AvailableDays,
    string? AvailableShift,
    bool IsAvailable,
    double Latitude,
    double Longitude,
    string? ProfilePhotoUrl);

[Route("api/[controller]")]
[ApiController]
[Authorize]
public class VolunteersController : ControllerBase
{
    private const long MaxProfilePhotoFileSize = 5 * 1024 * 1024;
    private static readonly HashSet<string> AllowedProfilePhotoExtensions =
        new(StringComparer.OrdinalIgnoreCase) { ".jpg", ".jpeg", ".png", ".webp" };

    private readonly ApplicationDbContext _context;
    private readonly UserManager<User> _userManager;
    private readonly IWebHostEnvironment _environment;

    public VolunteersController(
        ApplicationDbContext context,
        UserManager<User> userManager,
        IWebHostEnvironment environment)
    {
        _context = context;
        _userManager = userManager;
        _environment = environment;
    }

    [HttpPost("photo")]
    [AllowAnonymous]
    [Consumes("multipart/form-data")]
    public async Task<ActionResult> UploadProfilePhoto(
        IFormFile? file,
        CancellationToken cancellationToken)
    {
        if (file is null || file.Length == 0)
        {
            return BadRequest("A non-empty profile photo file is required.");
        }

        if (file.Length > MaxProfilePhotoFileSize)
        {
            return BadRequest("Profile photos must be 5 MB or smaller.");
        }

        var clientFileName = Path.GetFileName(file.FileName.Replace('\\', '/'));
        var extension = Path.GetExtension(clientFileName);
        if (!AllowedProfilePhotoExtensions.Contains(extension))
        {
            return BadRequest("Profile photos must be JPG, JPEG, PNG, or WEBP.");
        }

        var storedFileName = $"{Guid.NewGuid():N}{extension.ToLowerInvariant()}";
        var uploadDirectory = Path.Combine(_environment.WebRootPath, "uploads", "volunteers");
        Directory.CreateDirectory(uploadDirectory);
        var filePath = Path.Combine(uploadDirectory, storedFileName);

        await using (var stream = new FileStream(
            filePath,
            FileMode.CreateNew,
            FileAccess.Write,
            FileShare.None,
            bufferSize: 81920,
            useAsync: true))
        {
            await file.CopyToAsync(stream, cancellationToken);
        }

        return Ok(new { url = $"/uploads/volunteers/{storedFileName}" });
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

    [HttpGet("{id:int}/activity")]
    [Authorize(Roles = "Coordinator,FieldVolunteer")]
    public async Task<ActionResult<VolunteerActivityResponse>> GetVolunteerActivity(
        int id,
        CancellationToken cancellationToken)
    {
        var volunteer = await _context.Volunteers
            .AsNoTracking()
            .FirstOrDefaultAsync(candidate => candidate.Id == id, cancellationToken);
        if (volunteer is null)
        {
            return NotFound();
        }

        if (User.IsInRole("FieldVolunteer"))
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (!Guid.TryParse(userId, out var currentUserId) || volunteer.UserId != currentUserId)
            {
                return Forbid();
            }
        }

        var completedMissions = await _context.AssistanceRequests
            .AsNoTracking()
            .Where(request =>
                request.VolunteerId == volunteer.UserId &&
                request.AssignmentStatus == "Completed" &&
                request.CompletedAt.HasValue)
            .OrderByDescending(request => request.CompletedAt)
            .Select(request => new CompletedMissionResponse(
                request.Id,
                request.Title,
                request.CompletionNotes,
                request.CompletedAt!.Value,
                request.HoursLogged))
            .ToListAsync(cancellationToken);

        return Ok(new VolunteerActivityResponse(
            volunteer.Id,
            volunteer.FullName,
            completedMissions.Count,
            completedMissions.Sum(mission => mission.HoursLogged ?? 0m),
            completedMissions));
    }

    [HttpGet("me")]
    [Authorize(Roles = "FieldVolunteer")]
    public async Task<ActionResult<VolunteerProfileWithPhotoResponse>> GetMyProfile(
        CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userId, out var parsedUserId))
        {
            return Unauthorized();
        }

        var volunteer = await _context.Volunteers
            .AsNoTracking()
            .FirstOrDefaultAsync(candidate => candidate.UserId == parsedUserId, cancellationToken);
        if (volunteer is null)
        {
            return NotFound("Linked volunteer profile was not found.");
        }

        return Ok(ToProfileResponse(volunteer));
    }

    [HttpPut("me")]
    [Authorize(Roles = "FieldVolunteer")]
    public async Task<ActionResult<VolunteerProfileWithPhotoResponse>> UpdateMyProfile(
        [FromBody] UpdateMyVolunteerProfileRequest request,
        CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userId, out var parsedUserId))
        {
            return Unauthorized();
        }

        var volunteer = await _context.Volunteers
            .FirstOrDefaultAsync(candidate => candidate.UserId == parsedUserId, cancellationToken);
        if (volunteer is null)
        {
            return NotFound("Linked volunteer profile was not found.");
        }

        var user = await _context.Users.FirstOrDefaultAsync(candidate => candidate.Id == parsedUserId, cancellationToken);
        if (user is null)
        {
            return Unauthorized();
        }

        volunteer.Skills = request.Skills?.Trim() ?? string.Empty;
        volunteer.Certifications = request.Certifications?.Trim();
        volunteer.Latitude = request.Latitude;
        volunteer.Longitude = request.Longitude;
        volunteer.IsAvailable = request.IsAvailable;
        volunteer.AvailableDays = request.AvailableDays?.Trim();
        volunteer.AvailableShift = request.AvailableShift?.Trim();
        if (request.ProfilePhotoUrl is not null)
        {
            volunteer.ProfilePhotoUrl = string.IsNullOrWhiteSpace(request.ProfilePhotoUrl)
                ? null
                : request.ProfilePhotoUrl.Trim();
        }
        user.IsAvailable = request.IsAvailable;

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(ToProfileResponse(volunteer));
    }

    [HttpPut("{id:int}/verify")]
    [Authorize(Roles = "Coordinator")]
    public async Task<IActionResult> VerifyVolunteer(
        int id,
        [FromBody] VolunteerVerificationRequest request,
        CancellationToken cancellationToken)
    {
        var volunteer = await _context.Volunteers
            .FirstOrDefaultAsync(candidate => candidate.Id == id, cancellationToken);
        if (volunteer is null)
        {
            return NotFound();
        }

        var verifiedBy = User.FindFirstValue(ClaimTypes.Email)
            ?? User.FindFirstValue("email")
            ?? User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? string.Empty;
        var oldValue = volunteer.IsVerified.ToString();
        var verifiedAt = DateTime.UtcNow;
        volunteer.IsVerified = request.IsVerified;
        volunteer.VerifiedBy = verifiedBy;
        volunteer.VerifiedAt = verifiedAt;
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = Guid.Empty,
            Action = $"Volunteer verification changed: {volunteer.FullName}",
            OldValue = oldValue,
            NewValue = request.IsVerified.ToString(),
            UserEmail = verifiedBy,
            Timestamp = verifiedAt
        });

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(new { volunteer.Id, volunteer.IsVerified, volunteer.VerifiedBy, volunteer.VerifiedAt });
    }

    [HttpPost]
    [Authorize(Roles = "Coordinator, VolunteerCoordinator")]
    public async Task<ActionResult<Volunteer>> CreateVolunteer(Volunteer volunteer)
    {
        volunteer.IsVerified = false;
        volunteer.VerifiedBy = null;
        volunteer.VerifiedAt = null;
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

    private static VolunteerProfileWithPhotoResponse ToProfileResponse(Volunteer volunteer) =>
        new(
            volunteer.Id,
            volunteer.UserId,
            volunteer.FullName,
            volunteer.ContactNumber,
            volunteer.Skills,
            volunteer.Certifications,
            volunteer.IsVerified,
            volunteer.VerifiedBy,
            volunteer.VerifiedAt,
            volunteer.AvailableDays,
            volunteer.AvailableShift,
            volunteer.IsAvailable,
            volunteer.Latitude,
            volunteer.Longitude,
            volunteer.ProfilePhotoUrl);
}