using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Hubs;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.SignalR;

namespace HumanitarianPlatform.API.Services;

public sealed class NotificationDispatcher : INotificationDispatcher
{
    private readonly ApplicationDbContext _context;
    private readonly INotificationQueueService _emailQueue;
    private readonly ISmsNotificationService _smsService;
    private readonly INotificationTemplateService _templateService;
    private readonly IHubContext<CrisisHub> _hubContext;

    public NotificationDispatcher(
        ApplicationDbContext context,
        INotificationQueueService emailQueue,
        ISmsNotificationService smsService,
        INotificationTemplateService templateService,
        IHubContext<CrisisHub> hubContext)
    {
        _context = context;
        _emailQueue = emailQueue;
        _smsService = smsService;
        _templateService = templateService;
        _hubContext = hubContext;
    }

    public async Task DispatchAsync(
        NotificationDispatchRequest notification,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(notification);

        var language = NormalizeLanguage(notification.Language);
        var template = _templateService.Generate(
            language,
            notification.EventType,
            notification.Title,
            notification.TemplateEntityId ?? Guid.Empty,
            notification.Details);
        var recipients = (notification.Recipients ?? Array.Empty<NotificationRecipient>())
            .Distinct()
            .ToArray();
        var createdNotifications = new List<UserNotification>();

        if (notification.CreateInApp)
        {
            foreach (var recipient in recipients)
            {
                if (!recipient.UserId.HasValue && string.IsNullOrWhiteSpace(notification.TargetRole))
                {
                    continue;
                }

                var userNotification = new UserNotification
                {
                    UserId = recipient.UserId,
                    TargetRole = recipient.TargetRole ?? notification.TargetRole,
                    Title = template.Subject,
                    Message = template.Body,
                    Category = notification.Category,
                    RelatedEntityId = notification.RelatedEntityId,
                    CreatedAt = DateTime.UtcNow
                };
                createdNotifications.Add(userNotification);
                _context.UserNotifications.Add(userNotification);
            }

            if (recipients.Length == 0 && !string.IsNullOrWhiteSpace(notification.TargetRole))
            {
                var roleNotification = new UserNotification
                {
                    TargetRole = notification.TargetRole,
                    Title = template.Subject,
                    Message = template.Body,
                    Category = notification.Category,
                    RelatedEntityId = notification.RelatedEntityId,
                    CreatedAt = DateTime.UtcNow
                };
                createdNotifications.Add(roleNotification);
                _context.UserNotifications.Add(roleNotification);
            }

            if (createdNotifications.Count > 0)
            {
                await _context.SaveChangesAsync(cancellationToken);
            }
        }

        foreach (var recipient in recipients)
        {
            var recipientKey = recipient.UserId?.ToString()
                ?? recipient.Email
                ?? recipient.PhoneNumber
                ?? Guid.NewGuid().ToString("N");
            var eventKey = $"{notification.EventType}:{notification.TemplateEntityId}:{recipientKey}";

            if (notification.SendEmail && !string.IsNullOrWhiteSpace(recipient.Email))
            {
                await _emailQueue.EnqueueAsync(
                    new NotificationEvent(
                        $"email:{eventKey}",
                        recipient.Email,
                        template.Subject,
                        notification.EventType,
                        template.Body,
                        language,
                        IsTemplated: true),
                    cancellationToken);
            }

            if (notification.SendSms && !string.IsNullOrWhiteSpace(recipient.PhoneNumber))
            {
                await _smsService.SendAsync(
                    eventKey,
                    recipient.PhoneNumber,
                    template.Subject,
                    notification.EventType,
                    template.Body,
                    language,
                    cancellationToken);
            }
        }

        if (notification.Broadcast && !string.IsNullOrWhiteSpace(notification.SignalREventName))
        {
            await _hubContext.Clients.All.SendAsync(
                notification.SignalREventName,
                ToLiveNotification(template, notification, null),
                cancellationToken);
        }

        if (string.IsNullOrWhiteSpace(notification.SignalREventName) ||
            notification.Broadcast)
        {
            return;
        }

        foreach (var recipient in recipients)
        {
            var userId = recipient.UserId;
            if (!userId.HasValue)
            {
                continue;
            }

            var userNotification = createdNotifications
                .FirstOrDefault(item => item.UserId == userId.Value);
            await _hubContext.Clients.User(userId.Value.ToString())
                .SendAsync(
                    notification.SignalREventName,
                    ToLiveNotification(template, notification, userNotification),
                    cancellationToken);
        }
    }

    private static LiveNotification ToLiveNotification(
        NotificationTemplate template,
        NotificationDispatchRequest request,
        UserNotification? userNotification) =>
        new(
            userNotification?.Id,
            template.Subject,
            template.Body,
            request.Category,
            request.RelatedEntityId,
            userNotification?.IsRead ?? false,
            userNotification?.CreatedAt ?? DateTime.UtcNow);

    private static string NormalizeLanguage(string? language) =>
        language?.Trim().ToLowerInvariant() switch
        {
            "si" => "si",
            "ta" => "ta",
            _ => "en"
        };

    private sealed record LiveNotification(
        int? Id,
        string Title,
        string Message,
        string Category,
        int? RelatedEntityId,
        bool IsRead,
        DateTime CreatedAt);
}
