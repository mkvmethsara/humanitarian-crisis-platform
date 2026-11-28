using System.Security.Claims;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/admin")]
[Authorize]
public class AdminController : ControllerBase
{
    private readonly ApplicationDbContext _context;
    private readonly UserManager<User> _userManager;

    public AdminController(ApplicationDbContext context, UserManager<User> userManager)
    {
        _context = context;
        _userManager = userManager;
    }

    [HttpGet("users")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<IReadOnlyList<AdminUserResponse>>> GetUsers(CancellationToken cancellationToken)
    {
        var users = await _context.Users
            .AsNoTracking()
            .OrderBy(user => user.Email)
            .Select(user => new AdminUserResponse(
                user.Id,
                user.Email,
                user.UserName,
                user.Role.ToString(),
                user.IsActive))
            .ToListAsync(cancellationToken);

        return Ok(users);
    }

    [HttpPut("users/{id:guid}/role")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<AdminUserResponse>> UpdateUserRole(
        Guid id,
        [FromBody] UpdateUserRoleRequest request,
        CancellationToken cancellationToken)
    {
        if (!Enum.TryParse<UserRole>(request.Role, true, out var role) || !Enum.IsDefined(role))
        {
            return BadRequest("Role must be Coordinator, ShelterManager, FieldVolunteer, Citizen, or Donor.");
        }

        var user = await _userManager.FindByIdAsync(id.ToString());
        if (user is null)
        {
            return NotFound();
        }

        if (string.Equals(_userManager.GetUserId(User), id.ToString(), StringComparison.OrdinalIgnoreCase) &&
            role != UserRole.Coordinator)
        {
            return BadRequest("You cannot change your own Coordinator role.");
        }

        if (user.IsActive && user.Role == UserRole.Coordinator && role != UserRole.Coordinator)
        {
            var activeCoordinatorCount = await _context.Users.CountAsync(
                candidate => candidate.IsActive && candidate.Role == UserRole.Coordinator,
                cancellationToken);
            if (activeCoordinatorCount <= 1)
            {
                return BadRequest("Cannot remove the last remaining Coordinator.");
            }
        }

        var newRole = role.ToString();
        var oldRole = user.Role.ToString();
        var currentRoles = await _userManager.GetRolesAsync(user);
        var strategy = _context.Database.CreateExecutionStrategy();
        var identityResult = await strategy.ExecuteAsync(async () =>
        {
            await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);

            if (!currentRoles.Contains(newRole, StringComparer.OrdinalIgnoreCase))
            {
                var addResult = await _userManager.AddToRoleAsync(user, newRole);
                if (!addResult.Succeeded)
                {
                    await transaction.RollbackAsync(cancellationToken);
                    return addResult;
                }
            }

            var rolesToRemove = currentRoles
                .Where(currentRole => !string.Equals(currentRole, newRole, StringComparison.OrdinalIgnoreCase))
                .ToArray();
            if (rolesToRemove.Length > 0)
            {
                var removeResult = await _userManager.RemoveFromRolesAsync(user, rolesToRemove);
                if (!removeResult.Succeeded)
                {
                    await transaction.RollbackAsync(cancellationToken);
                    return removeResult;
                }
            }

            user.Role = role;
            if (user.Role.ToString() != oldRole)
            {
                _context.AuditLogs.Add(CreateAuditLog(
                    $"User role changed: {user.Email ?? user.UserName ?? user.Id.ToString()}",
                    oldRole,
                    newRole));
            }

            await _context.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return IdentityResult.Success;
        });

        if (!identityResult.Succeeded)
        {
            return Problem(
                title: "Unable to update user role",
                detail: string.Join("; ", identityResult.Errors.Select(error => error.Description)),
                statusCode: StatusCodes.Status400BadRequest);
        }

        return Ok(new AdminUserResponse(user.Id, user.Email, user.UserName, user.Role.ToString(), user.IsActive));
    }

    [HttpPut("users/{id:guid}/status")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<AdminUserResponse>> ToggleUserStatus(
        Guid id,
        CancellationToken cancellationToken)
    {
        var user = await _userManager.FindByIdAsync(id.ToString());
        if (user is null)
        {
            return NotFound();
        }

        var oldStatus = user.IsActive;
        user.IsActive = !user.IsActive;
        _context.AuditLogs.Add(CreateAuditLog(
            $"User status changed: {user.Email ?? user.UserName ?? user.Id.ToString()}",
            oldStatus.ToString(),
            user.IsActive.ToString()));

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(new AdminUserResponse(user.Id, user.Email, user.UserName, user.Role.ToString(), user.IsActive));
    }

    [HttpGet("crisis-events")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<IReadOnlyList<CrisisEventResponse>>> GetCrisisEvents(CancellationToken cancellationToken)
    {
        var events = await _context.CrisisEvents
            .AsNoTracking()
            .OrderByDescending(crisisEvent => crisisEvent.CreatedAt)
            .Select(crisisEvent => ToResponse(crisisEvent))
            .ToListAsync(cancellationToken);

        return Ok(events);
    }

    [HttpGet("crisis-events/active")]
    [Authorize]
    public async Task<ActionResult<CrisisEventResponse>> GetActiveCrisisEvent(CancellationToken cancellationToken)
    {
        var activeEvent = await _context.CrisisEvents
            .AsNoTracking()
            .Where(crisisEvent => crisisEvent.IsActive)
            .OrderByDescending(crisisEvent => crisisEvent.CreatedAt)
            .Select(crisisEvent => ToResponse(crisisEvent))
            .FirstOrDefaultAsync(cancellationToken);

        return activeEvent is null ? NoContent() : Ok(activeEvent);
    }

    [HttpGet("crisis-events/map")]
    [Authorize]
    public async Task<ActionResult<IReadOnlyList<CrisisEventResponse>>> GetActiveCrisisEventsForMap(
        CancellationToken cancellationToken)
    {
        var activeEvents = await _context.CrisisEvents
            .AsNoTracking()
            .Where(crisisEvent => crisisEvent.IsActive)
            .OrderByDescending(crisisEvent => crisisEvent.CreatedAt)
            .ToListAsync(cancellationToken);

        return Ok(activeEvents.Select(ToResponse).ToList());
    }

    [HttpPost("crisis-events")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<CrisisEventResponse>> CreateCrisisEvent(
        [FromBody] CreateCrisisEventRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Name) || string.IsNullOrWhiteSpace(request.OperationalArea))
        {
            return BadRequest("Name and operational area are required.");
        }
        if (request.CenterLatitude.HasValue != request.CenterLongitude.HasValue ||
            (request.CenterLatitude.HasValue &&
             (!double.IsFinite(request.CenterLatitude.Value) ||
              !double.IsFinite(request.CenterLongitude!.Value))))
        {
            return BadRequest("Provide both finite center coordinates or leave both empty.");
        }

        var crisisEvent = new CrisisEvent
        {
            Name = request.Name.Trim(),
            OperationalArea = request.OperationalArea.Trim(),
            CenterLatitude = request.CenterLatitude,
            CenterLongitude = request.CenterLongitude,
            RadiusKm = request.RadiusKm ?? 10,
            IsActive = request.IsActive
        };
        _context.CrisisEvents.Add(crisisEvent);
        _context.AuditLogs.Add(CreateAuditLog(
            $"Crisis event created: {crisisEvent.Name}",
            string.Empty,
            $"{crisisEvent.Id}; {crisisEvent.OperationalArea}; active: {crisisEvent.IsActive}"));

        await _context.SaveChangesAsync(cancellationToken);
        var response = ToResponse(crisisEvent);
        return CreatedAtAction(nameof(GetCrisisEvents), response);
    }

    [HttpPut("crisis-events/{id:guid}/activate")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<CrisisEventResponse>> SetCrisisEventActive(
        Guid id,
        [FromBody] SetCrisisEventActiveRequest request,
        CancellationToken cancellationToken)
    {
        var crisisEvent = await _context.CrisisEvents
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (crisisEvent is null)
        {
            return NotFound();
        }

        var oldStatus = crisisEvent.IsActive;
        crisisEvent.IsActive = request.IsActive;
        if (oldStatus != crisisEvent.IsActive)
        {
            _context.AuditLogs.Add(CreateAuditLog(
                $"Crisis event status changed: {crisisEvent.Name}",
                oldStatus.ToString(),
                crisisEvent.IsActive.ToString()));
        }

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(crisisEvent));
    }

    [HttpGet("audit-logs")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<IReadOnlyList<AdminAuditLogResponse>>> GetAuditLogs(CancellationToken cancellationToken)
    {
        var logs = await _context.AuditLogs
            .AsNoTracking()
            .OrderByDescending(log => log.Timestamp)
            .Select(log => new AdminAuditLogResponse(
                log.Id,
                log.AssistanceRequestId,
                log.Action,
                log.OldValue,
                log.NewValue,
                log.UserEmail,
                new DateTimeOffset(DateTime.SpecifyKind(log.Timestamp, DateTimeKind.Utc))))
            .ToListAsync(cancellationToken);

        return Ok(logs);
    }

    private AuditLog CreateAuditLog(string action, string oldValue, string newValue) =>
        new()
        {
            AssistanceRequestId = Guid.Empty,
            Action = action,
            OldValue = oldValue,
            NewValue = newValue,
            UserEmail = User.FindFirstValue(ClaimTypes.Email)
                ?? User.FindFirstValue("email")
                ?? User.Identity?.Name
                ?? string.Empty,
            Timestamp = DateTime.UtcNow
        };

    private static CrisisEventResponse ToResponse(CrisisEvent crisisEvent) =>
        new(
            crisisEvent.Id,
            crisisEvent.Name,
            crisisEvent.OperationalArea,
            crisisEvent.IsActive,
            crisisEvent.CenterLatitude,
            crisisEvent.CenterLongitude,
            crisisEvent.RadiusKm,
            new DateTimeOffset(DateTime.SpecifyKind(crisisEvent.CreatedAt, DateTimeKind.Utc)));
}
