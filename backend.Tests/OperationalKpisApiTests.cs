using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class OperationalKpisApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task OperationalKpis_ReturnsAccurateMetricsAndRequiresCoordinatorRole()
    {
        using var factory = new TestApiFactory();
        await SeedOperationalKpisDataAsync(factory);

        using var anonymousClient = factory.CreateClient();
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await anonymousClient.GetAsync("/api/analytics/operational-kpis")).StatusCode);

        using var volunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await volunteerClient.GetAsync("/api/analytics/operational-kpis")).StatusCode);

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var response = await coordinatorClient.GetAsync("/api/analytics/operational-kpis");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var metrics = json.RootElement;
        Assert.Equal(2, metrics.GetProperty("unresolvedCasesCount").GetInt32());
        Assert.Equal(60, metrics.GetProperty("averageResponseTimeMinutes").GetDouble());
        Assert.Equal(25, metrics.GetProperty("resourceUtilisationPercent").GetDouble());
        Assert.Equal(50, metrics.GetProperty("shelterOccupancyPercent").GetDouble());
        Assert.Equal(50, metrics.GetProperty("aiOverrideFrequencyPercent").GetDouble());
    }

    private static async Task SeedOperationalKpisDataAsync(TestApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var createdAt = DateTime.UtcNow.AddHours(-2);
        var acceptedRequestId = Guid.NewGuid();

        context.AssistanceRequests.AddRange(
            new AssistanceRequest
            {
                Title = "Open request",
                Description = "Waiting for assistance",
                CrisisType = "Flood",
                Status = RequestStatus.Pending
            },
            new AssistanceRequest
            {
                Id = acceptedRequestId,
                Title = "Accepted request",
                Description = "Volunteer accepted",
                CrisisType = "Flood",
                Status = RequestStatus.Acknowledged,
                VolunteerId = Guid.NewGuid(),
                CreatedAt = createdAt,
                AcceptedAt = createdAt.AddMinutes(60)
            },
            new AssistanceRequest
            {
                Title = "Resolved request",
                Description = "Completed assistance",
                CrisisType = "Flood",
                Status = RequestStatus.Resolved
            });
        context.AiDecisionAuditLogs.AddRange(
            new AiDecisionAuditLog
            {
                AssistanceRequestId = acceptedRequestId,
                AiRecommendation = "High",
                ConfidenceScore = 0.8,
                HumanOverrideApplied = true,
                CreatedAt = createdAt
            },
            new AiDecisionAuditLog
            {
                AssistanceRequestId = Guid.NewGuid(),
                AiRecommendation = "Medium",
                ConfidenceScore = 0.7,
                HumanOverrideApplied = true,
                CreatedAt = createdAt.AddMinutes(-20)
            },
            new AiDecisionAuditLog
            {
                AssistanceRequestId = Guid.NewGuid(),
                AiRecommendation = "Low",
                ConfidenceScore = 0.6,
                HumanOverrideApplied = false,
                CreatedAt = createdAt.AddMinutes(-10)
            },
            new AiDecisionAuditLog
            {
                AssistanceRequestId = Guid.NewGuid(),
                AiRecommendation = "Low",
                ConfidenceScore = 0.5,
                HumanOverrideApplied = false,
                CreatedAt = createdAt.AddMinutes(-5)
            });
        context.InventoryItems.AddRange(
            new InventoryItem { Id = "KPI-1", Quantity = 60, AllocatedQuantity = 15 },
            new InventoryItem { Id = "KPI-2", Quantity = 40, AllocatedQuantity = 10 });
        context.Shelters.AddRange(
            new Shelter { Name = "KPI Shelter 1", TotalCapacity = 40, CurrentOccupancy = 20 },
            new Shelter { Name = "KPI Shelter 2", TotalCapacity = 20, CurrentOccupancy = 10 });
        await context.SaveChangesAsync();
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role));
        return client;
    }
}
