using System.Net.Http.Headers;
using System.Net.Http.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace HumanitarianPlatform.API.Services;

public sealed class SmsNotificationService : ISmsNotificationService
{
    private readonly ApplicationDbContext _context;
    private readonly SmsSettings _settings;
    private readonly HttpClient _httpClient;
    private readonly ILogger<SmsNotificationService> _logger;

    public SmsNotificationService(
        ApplicationDbContext context,
        IOptions<SmsSettings> settings,
        HttpClient httpClient,
        ILogger<SmsNotificationService> logger)
    {
        _context = context;
        _settings = settings.Value;
        _httpClient = httpClient;
        _logger = logger;
    }

    public async Task SendAsync(
        string idempotencyKey,
        string recipientPhone,
        string subject,
        string eventType,
        string message,
        string preferredLanguage = "en",
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(idempotencyKey);
        ArgumentException.ThrowIfNullOrWhiteSpace(recipientPhone);

        var logKey = $"sms:{idempotencyKey}";
        if (await _context.NotificationLogs.AsNoTracking()
                .AnyAsync(log => log.IdempotencyKey == logKey, cancellationToken))
        {
            return;
        }

        var log = new NotificationLog
        {
            IdempotencyKey = logKey,
            RecipientEmail = recipientPhone,
            Subject = subject,
            EventType = eventType,
            Status = "Pending",
            Channel = "SMS",
            Language = NormalizeLanguage(preferredLanguage),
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
            if (await _context.NotificationLogs.AsNoTracking()
                    .AnyAsync(entry => entry.IdempotencyKey == logKey, cancellationToken))
            {
                return;
            }

            throw;
        }

        if (!HasGatewayConfiguration())
        {
            log.Status = "Simulated";
            await _context.SaveChangesAsync(cancellationToken);
            _logger.LogInformation(
                "Simulated {EventType} SMS delivery to {RecipientPhone}.",
                eventType,
                recipientPhone);
            return;
        }

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, _settings.GatewayUrl)
            {
                Content = JsonContent.Create(new SmsGatewayRequest(
                    recipientPhone,
                    _settings.FromNumber,
                    $"{subject}: {message}"))
            };
            if (!string.IsNullOrWhiteSpace(_settings.ApiKey))
            {
                request.Headers.Authorization =
                    new AuthenticationHeaderValue("Bearer", _settings.ApiKey);
            }

            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            using var response = await _httpClient.SendAsync(request, timeout.Token);
            response.EnsureSuccessStatusCode();
            log.Status = "Sent";
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception) when (
            exception is HttpRequestException or IOException or InvalidOperationException or
                ArgumentException or TimeoutException ||
            exception is OperationCanceledException)
        {
            log.Status = "Failed";
            log.ErrorMessage = exception.Message;
            _logger.LogError(
                exception,
                "Failed to send {EventType} SMS to {RecipientPhone}.",
                eventType,
                recipientPhone);
        }

        await _context.SaveChangesAsync(cancellationToken);
    }

    private bool HasGatewayConfiguration() =>
        _settings.Enabled &&
        Uri.TryCreate(_settings.GatewayUrl, UriKind.Absolute, out _) &&
        !string.IsNullOrWhiteSpace(_settings.FromNumber);

    private static string NormalizeLanguage(string? language) =>
        language?.Trim().ToLowerInvariant() switch
        {
            "si" => "si",
            "ta" => "ta",
            _ => "en"
        };

    private sealed record SmsGatewayRequest(string To, string From, string Message);
}
