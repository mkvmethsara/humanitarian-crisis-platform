using System.Threading.Channels;

namespace HumanitarianPlatform.API.Services;

public sealed record NotificationEvent(
    string IdempotencyKey,
    string RecipientEmail,
    string Subject,
    string EventType,
    string Body,
    string PreferredLanguage = "en",
    bool IsTemplated = false);

public interface INotificationQueueService
{
    ValueTask EnqueueAsync(
        NotificationEvent notification,
        CancellationToken cancellationToken = default);

    IAsyncEnumerable<NotificationEvent> ReadAllAsync(CancellationToken cancellationToken);
}

public sealed class NotificationQueueService : INotificationQueueService
{
    private readonly Channel<NotificationEvent> _channel =
        Channel.CreateUnbounded<NotificationEvent>(new UnboundedChannelOptions
        {
            SingleReader = true,
            SingleWriter = false,
            AllowSynchronousContinuations = false
        });

    public ValueTask EnqueueAsync(
        NotificationEvent notification,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(notification);
        return _channel.Writer.WriteAsync(notification, cancellationToken);
    }

    public IAsyncEnumerable<NotificationEvent> ReadAllAsync(CancellationToken cancellationToken) =>
        _channel.Reader.ReadAllAsync(cancellationToken);
}
