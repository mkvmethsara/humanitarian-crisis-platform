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

public class PartnerOrganizationsApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task PartnerCrudAndRequestAssignment_RequireCoordinatorAndPersistChanges()
    {
        using var factory = new TestApiFactory();
        using var anonymousClient = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymousClient.GetAsync("/api/partners")).StatusCode);

        using var volunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        Assert.Equal(HttpStatusCode.Forbidden, (await volunteerClient.GetAsync("/api/partners")).StatusCode);

        var requestId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.AssistanceRequests.Add(new AssistanceRequest
            {
                Id = requestId,
                Title = "Flood relief supplies",
                Description = "Households need emergency supplies.",
                CrisisType = "Flood",
                Severity = CrisisSeverity.Medium,
                Latitude = 6.9271,
                Longitude = 79.8612,
                Status = RequestStatus.Pending
            });
            await context.SaveChangesAsync();
        }

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var createResponse = await coordinatorClient.PostAsJsonAsync("/api/partners", new
        {
            name = "Community Relief Network",
            organizationType = "NGO",
            contactPerson = "Operations Desk",
            contactEmail = "relief@example.lk",
            contactPhone = "+94 11 222 3344",
            operationalArea = "Colombo District",
            capabilities = "Food distribution and temporary shelter",
            isActive = true
        });
        Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
        using var createdJson = JsonDocument.Parse(await createResponse.Content.ReadAsStringAsync());
        var partnerId = createdJson.RootElement.GetProperty("id").GetGuid();
        Assert.Equal("/api/partners/" + partnerId, createResponse.Headers.Location?.AbsolutePath);

        var updateResponse = await coordinatorClient.PutAsJsonAsync($"/api/partners/{partnerId}", new
        {
            name = "Community Relief Network - Colombo",
            organizationType = "NGO",
            contactPerson = "Operations Desk",
            contactEmail = "relief@example.lk",
            contactPhone = "+94 11 222 3344",
            operationalArea = "Colombo and Gampaha Districts",
            capabilities = "Food distribution, temporary shelter, and transport",
            isActive = true
        });
        Assert.Equal(HttpStatusCode.OK, updateResponse.StatusCode);

        var getResponse = await coordinatorClient.GetAsync("/api/partners");
        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        using (var partnersJson = JsonDocument.Parse(await getResponse.Content.ReadAsStringAsync()))
        {
            Assert.Contains(
                partnersJson.RootElement.EnumerateArray(),
                partner => partner.GetProperty("name").GetString() == "Community Relief Network - Colombo");
        }

        var assignmentResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/assistancerequests/{requestId}/assign-partner",
            new { partnerId });
        Assert.Equal(HttpStatusCode.OK, assignmentResponse.StatusCode);
        using (var assignmentJson = JsonDocument.Parse(await assignmentResponse.Content.ReadAsStringAsync()))
        {
            Assert.Equal(partnerId, assignmentJson.RootElement.GetProperty("assignedPartnerId").GetGuid());
        }

        using var nonCoordinatorClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await nonCoordinatorClient.PutAsJsonAsync(
                $"/api/assistancerequests/{requestId}/assign-partner",
                new { partnerId })).StatusCode);

        await using var verifyScope = factory.Services.CreateAsyncScope();
        var verifyContext = verifyScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        Assert.Equal(partnerId, (await verifyContext.AssistanceRequests.SingleAsync()).AssignedPartnerId);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task OperationalSummary_ComputesRequestAndVolunteerTotalsAndThresholdShortages()
    {
        using var factory = new TestApiFactory();
        var volunteerUserId = Guid.NewGuid();
        var overdueRequestId = Guid.NewGuid();
        var recentRequestId = Guid.NewGuid();
        var resolvedRequestId = Guid.NewGuid();

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.Users.Add(new User
            {
                Id = volunteerUserId,
                UserName = "nimali@example.lk",
                Email = "nimali@example.lk",
                Role = UserRole.FieldVolunteer,
                IsAvailable = false
            });
            context.Volunteers.Add(new Volunteer
            {
                Id = 51,
                UserId = volunteerUserId,
                FullName = "Nimali Perera",
                ContactNumber = "+94 77 123 4567",
                Skills = "First aid",
                IsVerified = true,
                IsAvailable = false
            });
            context.AssistanceRequests.AddRange(
                new AssistanceRequest
                {
                    Id = overdueRequestId,
                    Title = "Urgent flood response",
                    Description = "Emergency assistance required.",
                    CrisisType = "Flood",
                    Severity = CrisisSeverity.Critical,
                    Status = RequestStatus.Assigned,
                    VolunteerId = volunteerUserId
                },
                new AssistanceRequest
                {
                    Id = recentRequestId,
                    Title = "Water distribution",
                    Description = "Drinking water requested.",
                    CrisisType = "Flood",
                    Severity = CrisisSeverity.Medium,
                    Status = RequestStatus.Pending,
                    VolunteerId = volunteerUserId
                },
                new AssistanceRequest
                {
                    Id = resolvedRequestId,
                    Title = "Medical check",
                    Description = "Medical assistance completed.",
                    CrisisType = "Medical",
                    Severity = CrisisSeverity.Low,
                    Status = RequestStatus.Closed,
                    VolunteerId = volunteerUserId
                });
            context.AiDecisionAuditLogs.AddRange(
                new AiDecisionAuditLog
                {
                    AssistanceRequestId = overdueRequestId,
                    AiRecommendation = "Critical response",
                    CreatedAt = DateTime.UtcNow.AddHours(-25)
                },
                new AiDecisionAuditLog
                {
                    AssistanceRequestId = recentRequestId,
                    AiRecommendation = "Standard response",
                    CreatedAt = DateTime.UtcNow.AddHours(-2)
                },
                new AiDecisionAuditLog
                {
                    AssistanceRequestId = resolvedRequestId,
                    AiRecommendation = "Completed response",
                    CreatedAt = DateTime.UtcNow.AddHours(-30)
                });
            context.InventoryItems.AddRange(
                new InventoryItem
                {
                    Id = "drinking-water",
                    Name = "Drinking water",
                    Category = "Water",
                    Quantity = 10,
                    AllocatedQuantity = 7,
                    MinimumThreshold = 3,
                    Unit = "packs",
                    Location = "Colombo"
                },
                new InventoryItem
                {
                    Id = "blankets",
                    Name = "Blankets",
                    Category = "Shelter",
                    Quantity = 10,
                    AllocatedQuantity = 6,
                    MinimumThreshold = 3,
                    Unit = "items",
                    Location = "Gampaha"
                });
            await context.SaveChangesAsync();
        }

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var response = await coordinatorClient.GetAsync("/api/coordinator/operational-summary");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        using var summaryJson = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var summary = summaryJson.RootElement;
        var totals = summary.GetProperty("totals");
        Assert.Equal(2, totals.GetProperty("openRequests").GetInt32());
        Assert.Equal(1, totals.GetProperty("overdueRequests").GetInt32());
        Assert.Equal(1, totals.GetProperty("escalatedRequests").GetInt32());
        Assert.Equal(1, totals.GetProperty("resolvedRequests").GetInt32());

        var workload = Assert.Single(summary.GetProperty("volunteerWorkloads").EnumerateArray());
        Assert.Equal(2, workload.GetProperty("activeAssignmentCount").GetInt32());
        Assert.Equal(1, workload.GetProperty("completedAssignmentCount").GetInt32());
        Assert.False(workload.GetProperty("isAvailable").GetBoolean());

        var shortages = summary.GetProperty("resourceShortages").EnumerateArray().ToArray();
        var shortage = Assert.Single(shortages);
        Assert.Equal("drinking-water", shortage.GetProperty("id").GetString());
        Assert.Equal(3, shortage.GetProperty("availableQuantity").GetInt32());
        Assert.Equal(3, shortage.GetProperty("minimumThreshold").GetInt32());
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            TestApiFactory.CreateToken(role));
        return client;
    }
}
