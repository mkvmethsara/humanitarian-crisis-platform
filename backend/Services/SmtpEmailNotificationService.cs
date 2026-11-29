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
        var fromAddress = string.IsNullOrWhiteSpace(settings.FromName)
            ? new MailAddress(settings.FromEmail)
            : new MailAddress(settings.FromEmail, settings.FromName);
        using var message = new MailMessage(fromAddress, new MailAddress(recipientEmail))
        {
            Subject = subject
        };
        message.ReplyToList.Add(new MailAddress(settings.FromEmail));
        if (body.StartsWith("<!DOCTYPE html>", StringComparison.OrdinalIgnoreCase))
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

        using var client = new SmtpClient(settings.Host, settings.Port)
        {
            Credentials = new NetworkCredential(settings.Username, settings.Password),
            EnableSsl = true
        };

        await client.SendMailAsync(message, cancellationToken);
    }

    private static string CreatePlainTextFallback(string htmlBody)
    {
        var body = Regex.Replace(
            htmlBody,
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
        if (_templateService is not null && !isPasswordReset)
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
