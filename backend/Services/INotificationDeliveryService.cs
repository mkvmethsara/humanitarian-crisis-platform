namespace HumanitarianPlatform.API.Services;

public interface INotificationDeliveryService
{
    Task<bool> DeliverQueuedAsync(
        NotificationEvent notification,
        CancellationToken cancellationToken);
}
