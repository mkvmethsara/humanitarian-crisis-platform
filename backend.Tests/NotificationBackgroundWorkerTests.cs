using System.Net.Mail;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class NotificationBackgroundWorkerTests
{
    [Fact]
    public async Task QueuedNotification_IsDeliveredByBackgroundWorker()
    {
        var delivery = new RecordingDeliveryService { BlockDelivery = true };
        await using var testHost = await CreateWorkerAsync(delivery);
        await testHost.Worker.StartAsync(CancellationToken.None);

        await testHost.Queue.EnqueueAsync(CreateNotification("async-delivery"));
        await delivery.DeliveryStarted.Task.WaitAsync(TimeSpan.FromSeconds(5));

        await using (var scope = testHost.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            Assert.Equal("Pending", (await context.NotificationLogs.SingleAsync()).Status);
        }

        delivery.CompleteDelivery.TrySetResult();
        await WaitForStatusAsync(testHost.Services, "async-delivery", "Sent");
        await testHost.Worker.StopAsync(CancellationToken.None);
    }

    [Fact]
    public async Task QueuedNotification_WithDuplicateIdempotencyKey_IsSkipped()
    {
        var delivery = new RecordingDeliveryService();
        await using var testHost = await CreateWorkerAsync(delivery);
        await using (var scope = testHost.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.NotificationLogs.Add(new NotificationLog
            {
                IdempotencyKey = "already-recorded",
                RecipientEmail = "recipient@example.com",
                Subject = "Existing",
                EventType = "Existing",
                Status = "Sent"
            });
            await context.SaveChangesAsync();
        }

        await testHost.Worker.StartAsync(CancellationToken.None);
        await testHost.Queue.EnqueueAsync(CreateNotification("already-recorded"));
        await testHost.Queue.NotificationProcessed.Task.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.Equal(0, delivery.DeliveryCount);
        await testHost.Worker.StopAsync(CancellationToken.None);
    }

    [Fact]
    public async Task FailedDelivery_RetriesThreeTimesThenMarksLogFailed()
    {
        var delivery = new RecordingDeliveryService
        {
            ExceptionToThrow = new SmtpException("SMTP unavailable")
        };
        await using var testHost = await CreateWorkerAsync(delivery);
        await testHost.Worker.StartAsync(CancellationToken.None);

        await testHost.Queue.EnqueueAsync(CreateNotification("retry-failure"));
        await WaitForStatusAsync(testHost.Services, "retry-failure", "Failed");

        Assert.Equal(4, delivery.DeliveryCount);
        await using var scope = testHost.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var log = await context.NotificationLogs.SingleAsync();
        Assert.Equal(3, log.RetryCount);
        Assert.Equal("SMTP unavailable", log.ErrorMessage);
        await testHost.Worker.StopAsync(CancellationToken.None);
    }

    private static async Task<TestWorkerHost> CreateWorkerAsync(RecordingDeliveryService delivery)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        var databaseRoot = new InMemoryDatabaseRoot();
        var databaseName = $"NotificationWorker-{Guid.NewGuid():N}";
        services.AddDbContext<ApplicationDbContext>(options =>
            options.UseInMemoryDatabase(databaseName, databaseRoot));
        services.AddScoped<INotificationDeliveryService>(_ => delivery);
        var provider = services.BuildServiceProvider();
        var queue = new TrackingQueueService();
        var worker = new NotificationBackgroundWorker(
            queue,
            provider.GetRequiredService<IServiceScopeFactory>(),
            provider.GetRequiredService<ILogger<NotificationBackgroundWorker>>());
        return new TestWorkerHost(provider, queue, worker);
    }

    private static async Task WaitForStatusAsync(
        IServiceProvider services,
        string idempotencyKey,
        string expectedStatus)
    {
        var timeout = DateTime.UtcNow.AddSeconds(8);
        while (DateTime.UtcNow < timeout)
        {
            await using var scope = services.CreateAsyncScope();
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var log = await context.NotificationLogs
                .AsNoTracking()
                .SingleOrDefaultAsync(entry => entry.IdempotencyKey == idempotencyKey);
            if (log?.Status == expectedStatus)
            {
                return;
            }

            await Task.Delay(25);
        }

        Assert.Fail($"Notification {idempotencyKey} did not reach status {expectedStatus}.");
    }

    private static NotificationEvent CreateNotification(string key) =>
        new(key, "recipient@example.com", "Subject", "Test", "Body");

    private sealed class TestWorkerHost(
        ServiceProvider services,
        TrackingQueueService queue,
        NotificationBackgroundWorker worker) : IAsyncDisposable
    {
        public ServiceProvider Services { get; } = services;
        public TrackingQueueService Queue { get; } = queue;
        public NotificationBackgroundWorker Worker { get; } = worker;

        public async ValueTask DisposeAsync()
        {
            await Worker.StopAsync(CancellationToken.None);
            await Services.DisposeAsync();
        }
    }

    private sealed class TrackingQueueService : INotificationQueueService
    {
        private readonly NotificationQueueService _queue = new();

        public TaskCompletionSource NotificationProcessed { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        public ValueTask EnqueueAsync(
            NotificationEvent notification,
            CancellationToken cancellationToken = default) =>
            _queue.EnqueueAsync(notification, cancellationToken);

        public async IAsyncEnumerable<NotificationEvent> ReadAllAsync(
            [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancellationToken)
        {
            await foreach (var notification in _queue.ReadAllAsync(cancellationToken))
            {
                yield return notification;
                NotificationProcessed.TrySetResult();
            }
        }
    }

    private sealed class RecordingDeliveryService : INotificationDeliveryService
    {
        public int DeliveryCount { get; private set; }
        public bool BlockDelivery { get; init; }
        public Exception? ExceptionToThrow { get; init; }
        public TaskCompletionSource DeliveryStarted { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource CompleteDelivery { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        public async Task<bool> DeliverQueuedAsync(
            NotificationEvent notification,
            CancellationToken cancellationToken)
        {
            DeliveryCount++;
            DeliveryStarted.TrySetResult();
            if (BlockDelivery)
            {
                await CompleteDelivery.Task.WaitAsync(cancellationToken);
            }

            if (ExceptionToThrow is not null)
            {
                throw ExceptionToThrow;
            }

            return true;
        }
    }
}
