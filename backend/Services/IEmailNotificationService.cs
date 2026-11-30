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

    Task<bool> SendOnboardingInvitationAsync(
        string idempotencyKey,
        string recipientEmail,
        string recipientName,
        string invitedBy,
        string role,
        string setupCode,
        string setupUrl,
        CancellationToken cancellationToken = default);
}
