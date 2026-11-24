using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Services;

public sealed class NotificationBackgroundWorker : BackgroundService
{
    private const int MaxRetries = 3;
    private readonly INotificationQueueService _queue;
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly ILogger<NotificationBackgroundWorker> _logger;

    public NotificationBackgroundWorker(
        INotificationQueueService queue,
        IServiceScopeFactory scopeFactory,
        ILogger<NotificationBackgroundWorker> logger)
    {
        _queue = queue;
        _scopeFactory = scopeFactory;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await foreach (var notification in _queue.ReadAllAsync(stoppingToken))
            {
                try
                {
                    await ProcessNotificationAsync(notification, stoppingToken);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    throw;
                }
                catch (Exception exception)
                {
                    _logger.LogError(
                        exception,
                        "Could not process {EventType} notification to {RecipientEmail}.",
                        notification.EventType,
                        notification.RecipientEmail);
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
    }

    private async Task ProcessNotificationAsync(
        NotificationEvent notification,
        CancellationToken cancellationToken)
    {
        await using var scope = _scopeFactory.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var deliveryService = scope.ServiceProvider.GetRequiredService<INotificationDeliveryService>();

        if (await context.NotificationLogs
                .AsNoTracking()
                .AnyAsync(log => log.IdempotencyKey == notification.IdempotencyKey, cancellationToken))
        {
            _logger.LogInformation(
                "Skipped duplicate notification {IdempotencyKey}.",
                notification.IdempotencyKey);
            return;
        }

        var log = new NotificationLog
        {
            IdempotencyKey = notification.IdempotencyKey,
            RecipientEmail = notification.RecipientEmail,
            Subject = notification.Subject,
            EventType = notification.EventType,
            Status = "Pending",
            Channel = "Email",
            Language = notification.PreferredLanguage,
            CreatedAt = DateTime.UtcNow
        };
        context.NotificationLogs.Add(log);
        try
        {
            await context.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            context.Entry(log).State = EntityState.Detached;
            if (await context.NotificationLogs
                    .AsNoTracking()
                    .AnyAsync(entry => entry.IdempotencyKey == notification.IdempotencyKey, cancellationToken))
            {
                _logger.LogInformation(
                    "Skipped concurrently queued duplicate notification {IdempotencyKey}.",
                    notification.IdempotencyKey);
                return;
            }

            throw;
        }

        for (var attempt = 0; ; attempt++)
        {
            bool delivered;
            try
            {
                delivered = await deliveryService.DeliverQueuedAsync(notification, cancellationToken);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception exception)
            {
                log.ErrorMessage = exception.Message;
                log.RetryCount = Math.Min(attempt + 1, MaxRetries);
                if (attempt >= MaxRetries)
                {
                    log.Status = "Failed";
                    await context.SaveChangesAsync(cancellationToken);
                    _logger.LogError(
                        exception,
                        "Failed to deliver {EventType} notification to {RecipientEmail} after {RetryCount} retries.",
                        notification.EventType,
                        notification.RecipientEmail,
                        log.RetryCount);
                    return;
                }

                await context.SaveChangesAsync(cancellationToken);
                _logger.LogWarning(
                    exception,
                    "Retrying {EventType} notification to {RecipientEmail} (retry {RetryCount} of {MaxRetries}).",
                    notification.EventType,
                    notification.RecipientEmail,
                    log.RetryCount,
                    MaxRetries);
                await Task.Delay(TimeSpan.FromMilliseconds(200 * (1 << attempt)), cancellationToken);
                continue;
            }

            log.Status = delivered ? "Sent" : "Simulated";
            log.ErrorMessage = null;
            await context.SaveChangesAsync(cancellationToken);
            return;
        }
    }
}
