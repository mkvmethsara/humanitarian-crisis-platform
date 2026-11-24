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

public class CoordinatorControllerTests
{
    [Fact]
    public async Task Dispatch_RejectsEmptyVolunteerId()
    {
        await using var factory = new TestApiFactory();
        var requestId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.AssistanceRequests.Add(CreateRequest(requestId));
            await context.SaveChangesAsync();
        }

        using var client = CreateCoordinatorClient(factory);
        var response = await client.PutAsJsonAsync(
            $"/api/coordinator/requests/{requestId}/dispatch",
            new { volunteerId = Guid.Empty });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData(RequestStatus.Resolved)]
    [InlineData(RequestStatus.Closed)]
    public async Task Dispatch_RejectsResolvedOrClosedRequest(RequestStatus status)
    {
        await using var factory = new TestApiFactory();
        var requestId = Guid.NewGuid();
        var volunteerUserId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.Users.Add(CreateUser(volunteerUserId, "available@example.com", true));
            context.Volunteers.Add(new Volunteer
            {
                UserId = volunteerUserId,
                FullName = "Available volunteer",
                IsAvailable = true,
                IsVerified = true
            });
            context.AssistanceRequests.Add(CreateRequest(requestId, status));
            await context.SaveChangesAsync();
        }

        using var client = CreateCoordinatorClient(factory);
        var response = await client.PutAsJsonAsync(
            $"/api/coordinator/requests/{requestId}/dispatch",
            new { volunteerId = volunteerUserId });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        await using var verifyScope = factory.Services.CreateAsyncScope();
        var verifyContext = verifyScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        Assert.Equal(status, (await verifyContext.AssistanceRequests.SingleAsync()).Status);
        Assert.True((await verifyContext.Volunteers.SingleAsync()).IsAvailable);
        Assert.True((await verifyContext.Users.SingleAsync()).IsAvailable);
    }

    [Fact]
    public async Task Dispatch_ReassignmentRestoresPreviousVolunteerAvailability()
    {
        await using var factory = new TestApiFactory();
        var requestId = Guid.NewGuid();
        var previousVolunteerId = Guid.NewGuid();
        var newVolunteerId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.Users.AddRange(
                CreateUser(previousVolunteerId, "previous@example.com", false),
                CreateUser(newVolunteerId, "new@example.com", true));
            context.Volunteers.AddRange(
                new Volunteer
                {
                    UserId = previousVolunteerId,
                    FullName = "Previous volunteer",
                    IsAvailable = false,
                    IsVerified = true
                },
                new Volunteer
                {
                    UserId = newVolunteerId,
                    FullName = "New volunteer",
                    IsAvailable = true,
                    IsVerified = true
                });
            context.AssistanceRequests.Add(CreateRequest(requestId, RequestStatus.Assigned, previousVolunteerId));
            await context.SaveChangesAsync();
        }

        using var client = CreateCoordinatorClient(factory);
        var response = await client.PutAsJsonAsync(
            $"/api/coordinator/requests/{requestId}/dispatch",
            new { volunteerId = newVolunteerId });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using var verifyScope = factory.Services.CreateAsyncScope();
        var verifyContext = verifyScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var request = await verifyContext.AssistanceRequests.SingleAsync();
        Assert.Equal(newVolunteerId, request.VolunteerId);
        Assert.Equal("PendingAcceptance", request.AssignmentStatus);
        Assert.True((await verifyContext.Volunteers.SingleAsync(item => item.UserId == previousVolunteerId)).IsAvailable);
        Assert.True((await verifyContext.Users.SingleAsync(user => user.Id == previousVolunteerId)).IsAvailable);
        Assert.False((await verifyContext.Volunteers.SingleAsync(item => item.UserId == newVolunteerId)).IsAvailable);
        Assert.False((await verifyContext.Users.SingleAsync(user => user.Id == newVolunteerId)).IsAvailable);
    }

    [Fact]
    public async Task OperationalSummary_ReturnsCorrectTotalsWhenRequestsHaveNoAuditLog()
    {
        await using var factory = new TestApiFactory();
        var volunteerUserId = Guid.NewGuid();
        var overdueRequestId = Guid.NewGuid();
        var missingAuditRequestId = Guid.NewGuid();
        var assignedRequestId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.Users.Add(CreateUser(volunteerUserId, "summary.volunteer@example.com", false));
            context.Volunteers.Add(new Volunteer
            {
                UserId = volunteerUserId,
                FullName = "Summary volunteer",
                IsAvailable = false,
                IsVerified = true
            });
            context.AssistanceRequests.AddRange(
                CreateRequest(overdueRequestId, RequestStatus.Pending, severity: CrisisSeverity.High),
                CreateRequest(missingAuditRequestId, RequestStatus.Pending, severity: CrisisSeverity.Critical),
                CreateRequest(assignedRequestId, RequestStatus.Assigned, volunteerUserId, CrisisSeverity.High),
                CreateRequest(Guid.NewGuid(), RequestStatus.Resolved),
                CreateRequest(Guid.NewGuid(), RequestStatus.Closed));
            context.AiDecisionAuditLogs.Add(new AiDecisionAuditLog
            {
                AssistanceRequestId = overdueRequestId,
                AiRecommendation = "Urgent response",
                CreatedAt = DateTime.UtcNow.AddHours(-25)
            });
            await context.SaveChangesAsync();
        }

        using var client = CreateCoordinatorClient(factory);
        var response = await client.GetAsync("/api/coordinator/operational-summary");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var totals = json.RootElement.GetProperty("totals");
        Assert.Equal(3, totals.GetProperty("openRequests").GetInt32());
        Assert.Equal(1, totals.GetProperty("overdueRequests").GetInt32());
        Assert.Equal(3, totals.GetProperty("escalatedRequests").GetInt32());
        Assert.Equal(2, totals.GetProperty("resolvedRequests").GetInt32());

        var workload = Assert.Single(json.RootElement.GetProperty("volunteerWorkloads").EnumerateArray());
        Assert.Equal(1, workload.GetProperty("activeAssignmentCount").GetInt32());
        Assert.Equal(0, workload.GetProperty("completedAssignmentCount").GetInt32());
    }

    private static AssistanceRequest CreateRequest(
        Guid id,
        RequestStatus status = RequestStatus.Pending,
        Guid? volunteerId = null,
        CrisisSeverity severity = CrisisSeverity.Medium) =>
        new()
        {
            Id = id,
            Title = "Emergency assistance",
            Description = "Assistance is required.",
            CrisisType = "Flood",
            Status = status,
            VolunteerId = volunteerId,
            Severity = severity,
            CreatedAt = DateTime.UtcNow.AddHours(-48)
        };

    private static User CreateUser(Guid id, string email, bool isAvailable) =>
        new()
        {
            Id = id,
            Email = email,
            UserName = email,
            PasswordHash = "not-used",
            SecurityStamp = Guid.NewGuid().ToString(),
            Role = UserRole.FieldVolunteer,
            IsAvailable = isAvailable
        };

    private static HttpClient CreateCoordinatorClient(TestApiFactory factory)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            TestApiFactory.CreateToken("Coordinator"));
        return client;
    }
}
