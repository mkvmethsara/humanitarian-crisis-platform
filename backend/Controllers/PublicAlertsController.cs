using System.Security.Claims;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/alerts")]
public class PublicAlertsController : ControllerBase
{
    private readonly ApplicationDbContext _context;
    private readonly INotificationDispatcher _notificationDispatcher;

    public PublicAlertsController(
        ApplicationDbContext context,
        INotificationDispatcher notificationDispatcher)
    {
        _context = context;
        _notificationDispatcher = notificationDispatcher;
    }

    [HttpGet("active")]
    [AllowAnonymous]
    public async Task<ActionResult<IReadOnlyList<PublicAlert>>> GetActive(CancellationToken cancellationToken)
    {
        var now = DateTime.UtcNow;
        var alerts = await _context.PublicAlerts
            .AsNoTracking()
            .Where(alert => alert.IsActive && (!alert.ExpiresAt.HasValue || alert.ExpiresAt.Value > now))
            .OrderByDescending(alert => alert.Severity)
            .ThenByDescending(alert => alert.CreatedAt)
            .ToListAsync(cancellationToken);

        return Ok(alerts);
    }

    [HttpPost]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<PublicAlert>> Create(
        [FromBody] CreatePublicAlertRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Title) ||
            string.IsNullOrWhiteSpace(request.Message) ||
            string.IsNullOrWhiteSpace(request.Region))
        {
            return BadRequest("Title, message, and region are required.");
        }

        var alert = new PublicAlert
        {
            Title = request.Title.Trim(),
            Message = request.Message.Trim(),
            Severity = request.Severity,
            Region = request.Region.Trim(),
            SafetyGuidance = request.SafetyGuidance?.Trim() ?? string.Empty,
            IsActive = true,
            CreatedBy = User.FindFirstValue(ClaimTypes.Email)
                ?? User.FindFirstValue("email")
                ?? User.Identity?.Name
                ?? string.Empty,
            CreatedAt = DateTime.UtcNow,
            ExpiresAt = request.ExpiresAt
        };

        _context.PublicAlerts.Add(alert);
        _context.AuditLogs.Add(CreateAuditLog(
            $"Public alert published: {alert.Title}",
            string.Empty,
            $"{alert.Id}; {alert.Region}; {alert.Severity}"));
        await _context.SaveChangesAsync(cancellationToken);

        var users = await _context.Users
            .AsNoTracking()
            .Where(user => user.IsActive)
            .ToListAsync(cancellationToken);
        var recipients = users
            .Select(user => new NotificationRecipient(
                user.Id,
                user.Email,
                user.PhoneNumber,
                user.Role.ToString()))
            .ToArray();
        await _notificationDispatcher.DispatchAsync(
            new NotificationDispatchRequest(
                "EmergencyAlert",
                "Emergency",
                alert.Title,
                $"{alert.Region}: {alert.Message} {alert.SafetyGuidance}".Trim(),
                alert.Id,
                Language: "en",
                Recipients: recipients,
                SignalREventName: "ReceiveEmergencyAlert",
                Broadcast: true),
            cancellationToken);

        return CreatedAtAction(nameof(GetActive), new { id = alert.Id }, alert);
    }

    [HttpPut("{id:guid}/deactivate")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<PublicAlert>> Deactivate(Guid id, CancellationToken cancellationToken)
    {
        var alert = await _context.PublicAlerts.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (alert is null)
        {
            return NotFound();
        }

        if (alert.IsActive)
        {
            alert.IsActive = false;
            _context.AuditLogs.Add(CreateAuditLog(
                $"Public alert deactivated: {alert.Title}",
                "true",
                "false"));
            await _context.SaveChangesAsync(cancellationToken);
        }

        return Ok(alert);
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
}

public record CreatePublicAlertRequest(
    string Title,
    string Message,
    PublicAlertSeverity Severity,
    string Region,
    string? SafetyGuidance,
    DateTime? ExpiresAt);
