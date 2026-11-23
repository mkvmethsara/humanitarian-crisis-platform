using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class VolunteerTaskApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task Coordinator_DispatchSetsAssignmentPendingAcceptance()
    {
        using var factory = new TestApiFactory();
        var userId = Guid.NewGuid();
        var requestId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.Users.Add(new User
            {
                Id = userId,
                Email = "dispatch.volunteer@example.com",
                UserName = "dispatch.volunteer@example.com",
                PasswordHash = "not-used",
                SecurityStamp = Guid.NewGuid().ToString(),
                Role = UserRole.FieldVolunteer,
                IsAvailable = true
            });
            context.Volunteers.Add(new Volunteer
            {
                UserId = userId,
                FullName = "Available verified volunteer",
                IsAvailable = true,
                IsVerified = true
            });
            context.AssistanceRequests.Add(new AssistanceRequest
            {
                Id = requestId,
                Title = "Flood response",
                Description = "Deliver emergency supplies.",
                CrisisType = "Flood"
            });
            await context.SaveChangesAsync();
        }

        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            TestApiFactory.CreateToken("Coordinator"));
        var response = await client.PutAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/dispatch",
            new { volunteerId = userId.ToString() });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using var verifyScope = factory.Services.CreateAsyncScope();
        var verifyContext = verifyScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var request = await verifyContext.AssistanceRequests.SingleAsync();
        Assert.Equal("PendingAcceptance", request.AssignmentStatus);
        Assert.Equal(RequestStatus.Assigned, request.Status);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task FieldVolunteer_AcceptingAssignmentStampsAcceptanceAndAuditLog()
    {
        using var factory = new TestApiFactory();
        var assignment = await SeedAssignment(factory, "PendingAcceptance", RequestStatus.Assigned);
        using var client = CreateVolunteerClient(factory, assignment.UserId);

        var response = await client.PostAsync($"/api/AssistanceRequests/{assignment.RequestId}/accept", null);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var request = await context.AssistanceRequests.SingleAsync();
        Assert.Equal("Accepted", request.AssignmentStatus);
        Assert.Equal(RequestStatus.Acknowledged, request.Status);
        Assert.NotNull(request.AcceptedAt);
        var auditLogs = await context.AuditLogs.ToListAsync();
        Assert.Contains(auditLogs, log => log.Action == "VolunteerTaskAccepted");
        Assert.Contains(auditLogs, log => log.Action == "StatusChanged" &&
            log.OldValue == RequestStatus.Assigned.ToString() &&
            log.NewValue == RequestStatus.Acknowledged.ToString());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task FieldVolunteer_DecliningAssignmentReleasesVolunteerAndUnassignsRequest()
    {
        using var factory = new TestApiFactory();
        var assignment = await SeedAssignment(factory, "PendingAcceptance", RequestStatus.Assigned);
        using var client = CreateVolunteerClient(factory, assignment.UserId);

        var response = await client.PostAsJsonAsync(
            $"/api/AssistanceRequests/{assignment.RequestId}/decline",
            new { reason = "Unavailable during this shift." });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var request = await context.AssistanceRequests.SingleAsync();
        var volunteer = await context.Volunteers.SingleAsync();
        var user = await context.Users.SingleAsync();
        Assert.Null(request.VolunteerId);
        Assert.Equal(RequestStatus.Pending, request.Status);
        Assert.Equal("Declined", request.AssignmentStatus);
        Assert.True(volunteer.IsAvailable);
        Assert.True(user.IsAvailable);
        var auditLogs = await context.AuditLogs.ToListAsync();
        Assert.Contains("Unavailable during this shift.",
            auditLogs.Single(log => log.Action == "VolunteerTaskDeclined").NewValue);
        Assert.Contains(auditLogs, log => log.Action == "StatusChanged" &&
            log.OldValue == RequestStatus.Assigned.ToString() &&
            log.NewValue == RequestStatus.Pending.ToString());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task FieldVolunteer_ResolvingAssignmentPersistsCompletionDetails()
    {
        using var factory = new TestApiFactory();
        var assignment = await SeedAssignment(factory, "Accepted", RequestStatus.Acknowledged);
        using var client = CreateVolunteerClient(factory, assignment.UserId);

        var response = await client.PutAsJsonAsync(
            $"/api/Requests/{assignment.RequestId}/status",
            new
            {
                status = "Resolved",
                completionNotes = "Delivered supplies and checked the household.",
                hoursLogged = 2.5m
            });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var request = await context.AssistanceRequests.SingleAsync();
        Assert.Equal(RequestStatus.Resolved, request.Status);
        Assert.Equal("Completed", request.AssignmentStatus);
        Assert.Equal("Delivered supplies and checked the household.", request.CompletionNotes);
        Assert.Equal(2.5m, request.HoursLogged);
        Assert.NotNull(request.CompletedAt);
        Assert.True((await context.Volunteers.SingleAsync()).IsAvailable);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task Coordinator_CanReadCompletedVolunteerActivityTotalsAndNotes()
    {
        using var factory = new TestApiFactory();
        var assignment = await SeedAssignment(factory, "Completed", RequestStatus.Resolved, isAvailable: true);
        var completedAt = DateTime.UtcNow.AddDays(-1);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var first = await context.AssistanceRequests.SingleAsync();
            first.AssignmentStatus = "Completed";
            first.CompletedAt = completedAt;
            first.CompletionNotes = "Delivered food packs.";
            first.HoursLogged = 3.5m;
            context.AssistanceRequests.Add(new AssistanceRequest
            {
                Title = "Medical aid",
                Description = "Delivered first-aid materials.",
                CrisisType = "Medical",
                VolunteerId = assignment.UserId,
                Status = RequestStatus.Resolved,
                AssignmentStatus = "Completed",
                CompletedAt = completedAt.AddHours(-2),
                CompletionNotes = "Provided first aid.",
                HoursLogged = 2m
            });
            context.AssistanceRequests.Add(new AssistanceRequest
            {
                Title = "In progress task",
                Description = "Still in progress.",
                CrisisType = "Flood",
                VolunteerId = assignment.UserId,
                Status = RequestStatus.Acknowledged,
                AssignmentStatus = "Accepted"
            });
            await context.SaveChangesAsync();
        }

        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            TestApiFactory.CreateToken("Coordinator"));
        var response = await client.GetAsync($"/api/Volunteers/{assignment.VolunteerId}/activity");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var activityJson = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var activity = activityJson.RootElement;
        Assert.Equal(2, activity.GetProperty("totalMissionsCompleted").GetInt32());
        Assert.Equal(5.5m, activity.GetProperty("totalHoursLogged").GetDecimal());
        var missions = activity.GetProperty("completedMissions");
        Assert.Equal(2, missions.GetArrayLength());
        Assert.Equal("Delivered food packs.", missions[0].GetProperty("completionNotes").GetString());
        Assert.Equal(completedAt, missions[0].GetProperty("completedAt").GetDateTime());
    }

    private static async Task<(Guid UserId, int VolunteerId, Guid RequestId)> SeedAssignment(
        TestApiFactory factory,
        string assignmentStatus,
        RequestStatus status,
        bool isAvailable = false)
    {
        var userId = Guid.NewGuid();
        var requestId = Guid.NewGuid();
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var user = new User
        {
            Id = userId,
            Email = "mission.volunteer@example.com",
            UserName = "mission.volunteer@example.com",
            PasswordHash = "not-used",
            SecurityStamp = Guid.NewGuid().ToString(),
            Role = UserRole.FieldVolunteer,
            IsAvailable = isAvailable
        };
        var volunteer = new Volunteer
        {
            UserId = userId,
            FullName = "Mission Volunteer",
            IsAvailable = isAvailable,
            IsVerified = true
        };
        context.Users.Add(user);
        context.Volunteers.Add(volunteer);
        context.AssistanceRequests.Add(new AssistanceRequest
        {
            Id = requestId,
            Title = "Emergency assistance",
            Description = "Deliver emergency supplies.",
            CrisisType = "Flood",
            VolunteerId = userId,
            Status = status,
            AssignmentStatus = assignmentStatus,
            AcceptedAt = assignmentStatus == "Accepted" ? DateTime.UtcNow.AddMinutes(-5) : null
        });
        await context.SaveChangesAsync();
        return (userId, volunteer.Id, requestId);
    }

    private static HttpClient CreateVolunteerClient(TestApiFactory factory, Guid userId)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            TestApiFactory.CreateToken("FieldVolunteer", userId, "mission.volunteer@example.com"));
        return client;
    }
}
