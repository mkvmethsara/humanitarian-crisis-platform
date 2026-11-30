using System.Net;
using System.Net.Mime;
using System.Net.Mail;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Text;
using System.Text.RegularExpressions;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace HumanitarianPlatform.API.Services;

public interface ISmtpMailSender
{
    Task SendAsync(
        SmtpSettings settings,
        string recipientEmail,
        string subject,
        string body,
        CancellationToken cancellationToken);
}

public sealed class SmtpMailSender : ISmtpMailSender
{
    public async Task SendAsync(
        SmtpSettings settings,
        string recipientEmail,
        string subject,
        string body,
        CancellationToken cancellationToken)
    {
        using var message = CreateMailMessage(settings, recipientEmail, subject, body);

        using var client = new SmtpClient(settings.Host, settings.Port)
        {
            Credentials = new NetworkCredential(settings.Username, settings.Password),
            EnableSsl = true
        };

        await client.SendMailAsync(message, cancellationToken);
    }

    internal static MailMessage CreateMailMessage(
        SmtpSettings settings,
        string recipientEmail,
        string subject,
        string body)
    {
        var fromName = string.IsNullOrWhiteSpace(settings.FromName) ? "Human Aid" : settings.FromName.Trim();
        var message = new MailMessage(
            new MailAddress(settings.FromEmail, fromName),
            new MailAddress(recipientEmail))
        {
            Subject = subject
        };

        try
        {
            message.ReplyToList.Add(new MailAddress(settings.FromEmail));
            if (IsHtmlBody(body))
            {
                message.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(
                    CreatePlainTextFallback(body),
                    Encoding.UTF8,
                    MediaTypeNames.Text.Plain));
                message.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(
                    body,
                    Encoding.UTF8,
                    MediaTypeNames.Text.Html));
            }
            else
            {
                message.Body = body;
            }

            return message;
        }
        catch
        {
            message.Dispose();
            throw;
        }
    }

    private static bool IsHtmlBody(string body) =>
        body.TrimStart().StartsWith("<!DOCTYPE html>", StringComparison.OrdinalIgnoreCase) ||
        Regex.IsMatch(body, @"<html\b", RegexOptions.IgnoreCase);

    private static string CreatePlainTextFallback(string htmlBody)
    {
        var body = Regex.Replace(
            htmlBody,
            @"<a\b[^>]*href\s*=\s*[""'](?<url>[^""']+)[""'][^>]*>(?<text>[\s\S]*?)</a>",
            match => $"{match.Groups["text"].Value} ({WebUtility.HtmlDecode(match.Groups["url"].Value)})",
            RegexOptions.IgnoreCase);
        body = Regex.Replace(
            body,
            @"<head\b[^>]*>[\s\S]*?</head>",
            string.Empty,
            RegexOptions.IgnoreCase);
        var plainText = Regex.Replace(
            body,
            @"<\s*(br|/p|/div|/tr|/td|/h[1-6])\b[^>]*>",
            Environment.NewLine,
            RegexOptions.IgnoreCase);
        plainText = Regex.Replace(plainText, @"<[^>]+>", string.Empty);
        plainText = WebUtility.HtmlDecode(plainText);
        plainText = Regex.Replace(plainText, @"[ \t]+\r?\n", Environment.NewLine);
        plainText = Regex.Replace(plainText, @"(\r?\n){3,}", Environment.NewLine + Environment.NewLine);

        return plainText.Trim();
    }
}

public sealed class SmtpEmailNotificationService : IEmailNotificationService, INotificationDeliveryService
{
    private readonly ApplicationDbContext _context;
    private readonly SmtpSettings _settings;
    private readonly ISmtpMailSender _mailSender;
    private readonly ILogger<SmtpEmailNotificationService> _logger;
    private readonly INotificationTemplateService? _templateService;

    public SmtpEmailNotificationService(
        ApplicationDbContext context,
        IOptions<SmtpSettings> settings,
        ISmtpMailSender mailSender,
        ILogger<SmtpEmailNotificationService> logger,
        INotificationTemplateService? templateService = null,
        IConfiguration? configuration = null)
    {
        _context = context;
        _settings = configuration is null
            ? settings.Value
            : SmtpSettings.FromConfiguration(configuration, settings.Value);
        _mailSender = mailSender;
        _logger = logger;
        _templateService = templateService;
    }

    public async Task SendAsync(
        string idempotencyKey,
        string recipientEmail,
        string subject,
        string eventType,
        string body,
        CancellationToken cancellationToken = default,
        string preferredLanguage = "en")
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(idempotencyKey);
        ArgumentException.ThrowIfNullOrWhiteSpace(recipientEmail);

        var isPasswordReset = string.Equals(eventType, "PasswordReset", StringComparison.OrdinalIgnoreCase);
        var isOnboardingInvitation = string.Equals(eventType, "UserOnboarding", StringComparison.OrdinalIgnoreCase);
        if (_templateService is not null && !isPasswordReset && !isOnboardingInvitation)
        {
            var requestId = Guid.Empty;
            foreach (var segment in idempotencyKey.Split(':'))
            {
                if (Guid.TryParse(segment, out var parsedId))
                {
                    requestId = parsedId;
                    break;
                }
            }

            var status = eventType.Contains("Status", StringComparison.OrdinalIgnoreCase)
                ? idempotencyKey.Split(':').LastOrDefault()
                : null;
            var template = _templateService.Generate(
                preferredLanguage,
                eventType,
                "assistance request",
                requestId,
                status);
            subject = template.Subject;
            body = template.Body;
        }

        if (await _context.NotificationLogs
                .AsNoTracking()
                .AnyAsync(notification => notification.IdempotencyKey == idempotencyKey, cancellationToken))
        {
            return;
        }

        var log = new NotificationLog
        {
            IdempotencyKey = idempotencyKey,
            RecipientEmail = recipientEmail,
            Subject = subject,
            EventType = eventType,
            Status = "Pending",
            Channel = "Email",
            Language = preferredLanguage,
            CreatedAt = DateTime.UtcNow
        };
        _context.NotificationLogs.Add(log);

        try
        {
            await _context.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            _context.Entry(log).State = EntityState.Detached;
            if (await _context.NotificationLogs
                    .AsNoTracking()
                    .AnyAsync(notification => notification.IdempotencyKey == idempotencyKey, cancellationToken))
            {
                return;
            }

            throw;
        }

        if (!HasSmtpCredentials(requireEnabled: !isPasswordReset))
        {
            if (isPasswordReset)
            {
                var exception = new InvalidOperationException(
                    "Password-reset email SMTP configuration is incomplete.");
                log.Status = "Failed";
                log.ErrorMessage = exception.Message;
                await _context.SaveChangesAsync(cancellationToken);
                _logger.LogError(exception, "Failed to send {EventType} notification to {RecipientEmail}.", eventType, recipientEmail);
                throw exception;
            }

            log.Status = "Simulated";
            await _context.SaveChangesAsync(cancellationToken);
            return;
        }

        try
        {
            var maxAttempts = 3;
            var attempt = 0;
            while (true)
            {
                attempt++;
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                timeout.CancelAfter(TimeSpan.FromSeconds(10));
                try
                {
                    await _mailSender.SendAsync(_settings, recipientEmail, subject, body, timeout.Token);
                    break;
                }
                catch (Exception exception) when (
                    exception is SmtpException or TimeoutException or IOException or
                        SocketException or AuthenticationException ||
                    (exception is OperationCanceledException && !cancellationToken.IsCancellationRequested))
                {
                    if (attempt >= maxAttempts)
                    {
                        throw;
                    }

                    await Task.Delay(200 * (1 << (attempt - 1)), cancellationToken);
                }
            }
            log.Status = "Sent";
        }
        catch (Exception exception) when (
            isPasswordReset ||
            exception is SmtpException or TimeoutException or InvalidOperationException or
                ArgumentException or IOException or SocketException or AuthenticationException ||
            (exception is OperationCanceledException && !cancellationToken.IsCancellationRequested))
        {
            log.Status = "Failed";
            log.ErrorMessage = exception.Message;
            _logger.LogError(exception, "Failed to send {EventType} notification to {RecipientEmail}.", eventType, recipientEmail);
            await _context.SaveChangesAsync(cancellationToken);
            if (isPasswordReset)
            {
                throw;
            }

            return;
        }

        await _context.SaveChangesAsync(cancellationToken);
    }

    public async Task<bool> SendOnboardingInvitationAsync(
        string idempotencyKey,
        string recipientEmail,
        string recipientName,
        string invitedBy,
        string role,
        string setupCode,
        string setupUrl,
        CancellationToken cancellationToken = default)
    {
        var safeName = WebUtility.HtmlEncode(recipientName);
        var safeInviter = WebUtility.HtmlEncode(GetInviterDisplayName(invitedBy));
        var safeRole = WebUtility.HtmlEncode(role);
        var safeSetupUrl = WebUtility.HtmlEncode(setupUrl);
        var setupAction = $"<p style=\"text-align:center;margin:28px 0;\"><a href=\"{safeSetupUrl}\" style=\"display:inline-block;padding:12px 24px;border-radius:999px;background:#0d9488;color:#ffffff;text-decoration:none;font-weight:bold;\">Set your password</a></p>";
        var body = $"""
            <!DOCTYPE html>
            <html lang="en">
            <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Human Aid account invitation</title></head>
            <body style="margin:0;padding:24px 12px;background-color:#0b1120;font-family:Arial,Helvetica,sans-serif;color:#ffffff;">
              <table role="presentation" width="100%" style="border-collapse:collapse;background-color:#0b1120;">
                <tr><td align="center">
                  <table role="presentation" width="100%" style="max-width:520px;border-collapse:separate;border-spacing:0;background-color:#0f1d2e;border-radius:16px;">
                    <tr><td style="padding:28px 24px 20px;text-align:center;">
                      <div style="font-size:26px;line-height:32px;font-weight:bold;letter-spacing:1px;color:#ffffff;">HUMAN AID</div>
                      <div style="padding-top:6px;font-size:14px;line-height:20px;color:#cbd5e1;">Humanitarian Crisis Response Platform</div>
                    </td></tr>
                    <tr><td style="padding:0 24px 24px;font-size:15px;line-height:24px;color:#cbd5e1;">
                      <p>Hello {safeName},</p>
                      <p>{safeInviter} invited you to join Human Aid as a <strong style="color:#ffffff;">{safeRole}</strong>.</p>
                      <p>Use this six-digit setup code to choose your password:</p>
                      <div style="padding:18px;border:2px dashed #2dd4bf;border-radius:12px;background:#070d17;text-align:center;font-family:Consolas,'Courier New',monospace;font-size:32px;font-weight:bold;letter-spacing:6px;color:#34d399;">{setupCode}</div>
                      <p>This code expires in two minutes. If it expires, request a fresh code from the password setup page.</p>
                      {setupAction}
                    </td></tr>
                  </table>
                </td></tr>
              </table>
            </body>
            </html>
            """;

        var subject = $"Your Human Aid {role} account invitation";
        await SendAsync(
            idempotencyKey,
            recipientEmail,
            subject,
            "UserOnboarding",
            body,
            cancellationToken);

        var status = await _context.NotificationLogs
            .AsNoTracking()
            .Where(notification => notification.IdempotencyKey == idempotencyKey)
            .Select(notification => notification.Status)
            .SingleOrDefaultAsync(cancellationToken);
        return string.Equals(status, "Sent", StringComparison.OrdinalIgnoreCase);
    }

    private static string GetInviterDisplayName(string invitedBy)
    {
        return MailAddress.TryCreate(invitedBy, out var address) &&
            address.Host.EndsWith(".local", StringComparison.OrdinalIgnoreCase)
                ? "Human Aid Administration"
                : invitedBy;
    }

    public async Task<bool> DeliverQueuedAsync(
        NotificationEvent notification,
        CancellationToken cancellationToken)
    {
        var subject = notification.Subject;
        var body = notification.Body;
        if (_templateService is not null && !notification.IsTemplated)
        {
            var requestId = Guid.Empty;
            foreach (var segment in notification.IdempotencyKey.Split(':'))
            {
                if (Guid.TryParse(segment, out var parsedId))
                {
                    requestId = parsedId;
                    break;
                }
            }

            var status = notification.EventType.Contains("Status", StringComparison.OrdinalIgnoreCase)
                ? notification.IdempotencyKey.Split(':').LastOrDefault()
                : null;
            var template = _templateService.Generate(
                notification.PreferredLanguage,
                notification.EventType,
                "assistance request",
                requestId,
                status);
            subject = template.Subject;
            body = template.Body;
        }

        if (!HasSmtpCredentials())
        {
            return false;
        }

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(10));
        await _mailSender.SendAsync(
            _settings,
            notification.RecipientEmail,
            subject,
            body,
            timeout.Token);
        return true;
    }

    private bool HasSmtpCredentials(bool requireEnabled = true) =>
        (!requireEnabled || _settings.Enabled) &&
        !string.IsNullOrWhiteSpace(_settings.Host) &&
        _settings.Port > 0 &&
        !string.IsNullOrWhiteSpace(_settings.Username) &&
        !string.IsNullOrWhiteSpace(_settings.Password) &&
        !string.IsNullOrWhiteSpace(_settings.FromEmail);
}
