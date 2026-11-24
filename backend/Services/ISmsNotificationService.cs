namespace HumanitarianPlatform.API.Services;

public interface ISmsNotificationService
{
    Task SendAsync(
        string idempotencyKey,
        string recipientPhone,
        string subject,
        string eventType,
        string message,
        string preferredLanguage = "en",
        CancellationToken cancellationToken = default);
}
