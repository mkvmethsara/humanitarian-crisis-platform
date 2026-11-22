namespace HumanitarianPlatform.API.Services;

public interface IEmailNotificationService
{
    Task SendAsync(
        string idempotencyKey,
        string recipientEmail,
        string subject,
        string eventType,
        string body,
        CancellationToken cancellationToken = default,
        string preferredLanguage = "en");
}
