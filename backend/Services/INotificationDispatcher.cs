namespace HumanitarianPlatform.API.Services;

public sealed record NotificationRecipient(
    Guid? UserId = null,
    string? Email = null,
    string? PhoneNumber = null,
    string? TargetRole = null);

public sealed record NotificationDispatchRequest(
    string EventType,
    string Category,
    string Title,
    string Details,
    Guid? TemplateEntityId = null,
    int? RelatedEntityId = null,
    string Language = "en",
    IReadOnlyList<NotificationRecipient>? Recipients = null,
    string? TargetRole = null,
    string? SignalREventName = null,
    bool Broadcast = false,
    bool SendEmail = true,
    bool SendSms = true,
    bool CreateInApp = true);

public interface INotificationDispatcher
{
    Task DispatchAsync(
        NotificationDispatchRequest notification,
        CancellationToken cancellationToken = default);
}
