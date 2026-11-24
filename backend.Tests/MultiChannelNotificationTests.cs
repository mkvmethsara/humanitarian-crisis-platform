using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class MultiChannelNotificationTests
{
    [Fact]
    public async Task SmsNotificationService_RecordsSimulatedSmsWithChannelAndLanguage()
    {
        await using var context = CreateContext();
        var service = new SmsNotificationService(
            context,
            Options.Create(new SmsSettings()),
            new HttpClient(),
            NullLogger<SmsNotificationService>.Instance);

        await service.SendAsync(
            "request-created:123",
            "+94770000000",
            "Request received",
            "RequestReceived",
            "உங்கள் கோரிக்கை பெறப்பட்டது",
            "ta");

        var log = await context.NotificationLogs.SingleAsync();
        Assert.Equal("sms:request-created:123", log.IdempotencyKey);
        Assert.Equal("+94770000000", log.RecipientEmail);
        Assert.Equal("Simulated", log.Status);
        Assert.Equal("SMS", log.Channel);
        Assert.Equal("ta", log.Language);
    }

    [Fact]
    public async Task RequestCreation_ShelterAllocationAndEmergencyAlert_DispatchNotifications()
    {
        using var factory = new TestApiFactory();
        var managerId = Guid.NewGuid();
        var requesterId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.Users.Add(new User
            {
                Id = managerId,
                UserName = "manager@example.com",
                NormalizedUserName = "MANAGER@EXAMPLE.COM",
                Email = "manager@example.com",
                NormalizedEmail = "MANAGER@EXAMPLE.COM",
                PhoneNumber = "+94770000001",
                Role = UserRole.ShelterManager,
                IsActive = true
            });
            context.Users.Add(new User
            {
                Id = requesterId,
                UserName = "requester@example.com",
                NormalizedUserName = "REQUESTER@EXAMPLE.COM",
                Email = "requester@example.com",
                NormalizedEmail = "REQUESTER@EXAMPLE.COM",
                PhoneNumber = "+94770000002",
                Role = UserRole.Citizen,
                IsActive = true
            });
            await context.SaveChangesAsync();
        }

        using var requesterClient = CreateAuthenticatedClient(factory, "Citizen", requesterId);
        var requestResponse = await requesterClient.PostAsJsonAsync("/api/AssistanceRequests", new
        {
            title = "Flood support",
            description = "Household needs help",
            severity = "High",
            crisisType = "Flood",
            latitude = 6.9,
            longitude = 79.8,
            contactNumber = "+94770000002",
            preferredLanguage = "si"
        });
        Assert.Equal(HttpStatusCode.Created, requestResponse.StatusCode);
        using var requestJson = await requestResponse.Content.ReadFromJsonAsync<System.Text.Json.JsonDocument>();
        Assert.NotNull(requestJson);
        var assistanceRequestId = requestJson.RootElement.GetProperty("id").GetGuid();

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var shelterResponse = await coordinatorClient.PostAsJsonAsync("/api/shelters", new
        {
            name = "Central shelter",
            latitude = 6.9,
            longitude = 79.8,
            totalCapacity = 25,
            currentOccupancy = 0,
            contactNumber = "+94770000003",
            managerEmail = "manager@example.com"
        });
        Assert.Equal(HttpStatusCode.Created, shelterResponse.StatusCode);
        using var shelterJson = await shelterResponse.Content.ReadFromJsonAsync<System.Text.Json.JsonDocument>();
        Assert.NotNull(shelterJson);
        var shelterId = shelterJson.RootElement.GetProperty("id").GetInt32();

        var allocationResponse = await coordinatorClient.PostAsJsonAsync(
            $"/api/shelters/{shelterId}/allocate",
            new
            {
                householdName = "Flood-affected family",
                peopleCount = 4,
                requiresWheelchair = false,
                requiresMedical = false,
                assistanceRequestId
            });
        Assert.Equal(HttpStatusCode.OK, allocationResponse.StatusCode);

        var alertResponse = await coordinatorClient.PostAsJsonAsync("/api/alerts", new
        {
            title = "Flood evacuation",
            message = "Move to higher ground.",
            severity = "Critical",
            region = "Western Province",
            safetyGuidance = "Follow emergency personnel instructions."
        });
        Assert.Equal(HttpStatusCode.Created, alertResponse.StatusCode);

        await WaitForEmailLogAsync(factory, "RequestReceived");
        await using var verificationScope = factory.Services.CreateAsyncScope();
        var verificationContext = verificationScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var logs = await verificationContext.NotificationLogs
            .AsNoTracking()
            .ToListAsync();
        var smsLogs = logs.Where(log => log.Channel == "SMS").ToList();
        Assert.Contains(smsLogs, log => log.EventType == "RequestReceived" && log.Language == "si");
        Assert.Contains(smsLogs, log => log.EventType == "ShelterAllocation");
        Assert.Contains(smsLogs, log => log.EventType == "EmergencyAlert");
        Assert.Contains(logs, log => log.Channel == "Email" && log.EventType == "RequestReceived");

        var userNotifications = await verificationContext.UserNotifications
            .ToListAsync();
        Assert.Contains(userNotifications, notification =>
            notification.UserId == requesterId &&
            notification.Category == "StatusUpdate");
        Assert.Contains(userNotifications, notification =>
            notification.UserId == requesterId &&
            notification.Category == "Shelter");
        Assert.Contains(userNotifications, notification =>
            notification.UserId == managerId &&
            notification.Category == "Shelter");
        Assert.Contains(userNotifications, notification =>
            notification.Category == "Emergency" &&
            notification.TargetRole == nameof(UserRole.ShelterManager));
    }

    [Fact]
    public async Task NotificationCenter_ReadStatePersistsAndEnforcesOwnershipAndCoordinatorLogs()
    {
        using var factory = new TestApiFactory();
        var ownerId = Guid.NewGuid();
        int notificationId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var notification = new UserNotification
            {
                UserId = ownerId,
                Title = "Status update",
                Message = "Your request changed.",
                Category = "StatusUpdate"
            };
            context.UserNotifications.Add(notification);
            context.UserNotifications.Add(new UserNotification
            {
                TargetRole = "Citizen",
                Title = "Role emergency",
                Message = "Take shelter now.",
                Category = "Emergency"
            });
            context.NotificationLogs.AddRange(
                new NotificationLog
                {
                    IdempotencyKey = "email:status-1",
                    RecipientEmail = "owner@example.com",
                    Subject = "Status",
                    EventType = "StatusUpdated",
                    Status = "Simulated",
                    Channel = "Email"
                },
                new NotificationLog
                {
                    IdempotencyKey = "sms:status-1",
                    RecipientEmail = "+94770000004",
                    Subject = "Status",
                    EventType = "StatusUpdated",
                    Status = "Simulated",
                    Channel = "SMS"
                });
            await context.SaveChangesAsync();
            notificationId = notification.Id;
        }

        using var ownerClient = CreateAuthenticatedClient(factory, "Citizen", ownerId);
        var getResponse = await ownerClient.GetAsync("/api/notifications/me");
        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        var notifications = await getResponse.Content.ReadFromJsonAsync<List<UserNotification>>();
        Assert.NotNull(notifications);
        Assert.Contains(notifications!, notification => notification.Id == notificationId);
        var roleNotification = Assert.Single(notifications!, notification => notification.Title == "Role emergency");
        Assert.Equal(ownerId, roleNotification.UserId);
        Assert.Equal("Citizen", roleNotification.TargetRole);

        var readResponse = await ownerClient.PutAsync($"/api/notifications/{notificationId}/read", null);
        Assert.Equal(HttpStatusCode.NoContent, readResponse.StatusCode);
        var roleReadResponse = await ownerClient.PutAsync($"/api/notifications/{roleNotification.Id}/read", null);
        Assert.Equal(HttpStatusCode.NoContent, roleReadResponse.StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            Assert.All(await context.UserNotifications
                .Where(notification => notification.UserId == ownerId)
                .ToListAsync(), notification => Assert.True(notification.IsRead));
            Assert.False(await context.UserNotifications
                .Where(notification => notification.UserId == null)
                .Select(notification => notification.IsRead)
                .SingleAsync());
        }

        using var otherClient = CreateAuthenticatedClient(factory, "Citizen");
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await otherClient.PutAsync($"/api/notifications/{notificationId}/read", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await ownerClient.GetAsync("/api/notifications/delivery-logs")).StatusCode);

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var logsResponse = await coordinatorClient.GetAsync("/api/notifications/delivery-logs");
        Assert.Equal(HttpStatusCode.OK, logsResponse.StatusCode);
        var logs = await logsResponse.Content.ReadFromJsonAsync<List<NotificationLog>>();
        Assert.NotNull(logs);
        Assert.Contains(logs!, log => log.Channel == "Email");
        Assert.Contains(logs!, log => log.Channel == "SMS");
    }

    private static ApplicationDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"SmsNotifications-{Guid.NewGuid():N}")
            .Options);

    private static async Task WaitForEmailLogAsync(TestApiFactory factory, string eventType)
    {
        var timeout = DateTime.UtcNow.AddSeconds(5);
        while (DateTime.UtcNow < timeout)
        {
            await using var scope = factory.Services.CreateAsyncScope();
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            if (await context.NotificationLogs.AnyAsync(log =>
                    log.Channel == "Email" && log.EventType == eventType))
            {
                return;
            }

            await Task.Delay(50);
        }

        Assert.Fail($"No {eventType} email delivery log was recorded.");
    }

    private static HttpClient CreateAuthenticatedClient(
        TestApiFactory factory,
        string role,
        Guid? userId = null)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role, userId));
        return client;
    }
}
