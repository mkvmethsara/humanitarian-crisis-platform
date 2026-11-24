using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/notifications")]
[Authorize]
public sealed class NotificationsController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public NotificationsController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpGet("me")]
    public async Task<ActionResult<IReadOnlyList<UserNotification>>> GetMine(
        CancellationToken cancellationToken)
    {
        if (!TryGetUserId(out var userId))
        {
            return Unauthorized();
        }

        var role = User.FindFirstValue(ClaimTypes.Role);
        var recentSince = DateTime.UtcNow.AddDays(-30);
        var notifications = await _context.UserNotifications
            .AsNoTracking()
            .Where(notification =>
                notification.UserId == userId &&
                (!notification.IsRead || notification.CreatedAt >= recentSince))
            .ToListAsync(cancellationToken);

        var roleNotifications = string.IsNullOrEmpty(role)
            ? new List<UserNotification>()
            : await _context.UserNotifications
                .AsNoTracking()
                .Where(notification =>
                    notification.UserId == null &&
                    notification.TargetRole == role &&
                    notification.Category == "Emergency" &&
                    (!notification.IsRead || notification.CreatedAt >= recentSince))
                .ToListAsync(cancellationToken);
        var existingRoleCopies = string.IsNullOrEmpty(role)
            ? new List<UserNotification>()
            : await _context.UserNotifications
                .AsNoTracking()
                .Where(notification =>
                    notification.UserId == userId &&
                    notification.TargetRole == role &&
                    notification.Category == "Emergency")
                .ToListAsync(cancellationToken);
        var materializedRoleNotifications = new List<UserNotification>();
        foreach (var source in roleNotifications)
        {
            var personalCopy = existingRoleCopies.FirstOrDefault(notification =>
                notification.TargetRole == role &&
                notification.Category == source.Category &&
                notification.Title == source.Title &&
                notification.Message == source.Message &&
                notification.RelatedEntityId == source.RelatedEntityId &&
                notification.CreatedAt == source.CreatedAt);
            if (personalCopy is not null)
            {
                continue;
            }

            personalCopy = new UserNotification
            {
                UserId = userId,
                TargetRole = role,
                Title = source.Title,
                Message = source.Message,
                Category = source.Category,
                RelatedEntityId = source.RelatedEntityId,
                CreatedAt = source.CreatedAt
            };
            materializedRoleNotifications.Add(personalCopy);
            _context.UserNotifications.Add(personalCopy);
        }

        if (materializedRoleNotifications.Count > 0)
        {
            await _context.SaveChangesAsync(cancellationToken);
        }

        var recentNotifications = notifications
            .Concat(materializedRoleNotifications)
            .Where(notification => !notification.IsRead || notification.CreatedAt >= recentSince)
            .OrderByDescending(notification => notification.CreatedAt)
            .Take(100)
            .ToList();
        return Ok(recentNotifications);
    }

    [HttpPut("{id:int}/read")]
    public async Task<IActionResult> MarkRead(int id, CancellationToken cancellationToken)
    {
        if (!TryGetUserId(out var userId))
        {
            return Unauthorized();
        }

        var notification = await _context.UserNotifications
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (notification is null)
        {
            return NotFound();
        }

        if (notification.UserId != userId)
        {
            return NotFound();
        }

        notification.IsRead = true;
        await _context.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    [HttpPut("read-all")]
    public async Task<IActionResult> MarkAllRead(CancellationToken cancellationToken)
    {
        if (!TryGetUserId(out var userId))
        {
            return Unauthorized();
        }

        var notifications = await _context.UserNotifications
            .Where(item => item.UserId == userId && !item.IsRead)
            .ToListAsync(cancellationToken);
        foreach (var notification in notifications)
        {
            notification.IsRead = true;
        }

        await _context.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    [HttpGet("delivery-logs")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<IReadOnlyList<NotificationLog>>> GetDeliveryLogs(
        CancellationToken cancellationToken)
    {
        var logs = await _context.NotificationLogs
            .AsNoTracking()
            .Where(log => log.Channel == "Email" || log.Channel == "SMS")
            .OrderByDescending(log => log.CreatedAt)
            .Take(500)
            .ToListAsync(cancellationToken);
        return Ok(logs);
    }

    private bool TryGetUserId(out Guid userId)
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? User.FindFirstValue(JwtRegisteredClaimNames.Sub);
        return Guid.TryParse(value, out userId);
    }
}
