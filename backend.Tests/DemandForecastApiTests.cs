using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class DemandForecastApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task DemandForecast_ReturnsRecentProjectionsStockRiskAndRequiresCoordinatorRole()
    {
        using var factory = new TestApiFactory();
        await SeedForecastData(factory);

        using var anonymousClient = factory.CreateClient();
        var anonymousResponse = await anonymousClient.GetAsync(
            "/api/analytics/demand-forecast?category=Food&days=7");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        using var volunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        var forbiddenResponse = await volunteerClient.GetAsync(
            "/api/analytics/demand-forecast?category=Food&days=7");
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenResponse.StatusCode);

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var response = await coordinatorClient.GetAsync(
            "/api/analytics/demand-forecast?category=Food&days=7");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var forecast = json.RootElement;
        Assert.Equal("Food", forecast.GetProperty("category").GetString());
        Assert.Equal(7, forecast.GetProperty("daysAnalyzed").GetInt32());
        Assert.Equal(2, forecast.GetProperty("recentRequestCount").GetInt32());
        Assert.Equal(21m, forecast.GetProperty("recentDemandUnits").GetDecimal());
        Assert.Equal(3m, forecast.GetProperty("averageDailyDemand").GetDecimal());
        Assert.Equal(3m, forecast.GetProperty("projectedDemand24Hours").GetDecimal());
        Assert.Equal(9m, forecast.GetProperty("projectedDemand72Hours").GetDecimal());
        Assert.Equal(21m, forecast.GetProperty("projectedDemand7Days").GetDecimal());
        Assert.Equal(8, forecast.GetProperty("currentStock").GetInt32());
        Assert.Equal("High", forecast.GetProperty("stockOutRisk").GetString());
        Assert.Equal(18m, forecast.GetProperty("recommendedRestockQuantity").GetDecimal());
    }

    private static async Task SeedForecastData(TestApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var firstRequest = new AssistanceRequest
        {
            Id = Guid.NewGuid(),
            Title = "Food supplies",
            Description = "Need 14 food kits",
            CrisisType = "Flood",
            Latitude = 6.9,
            Longitude = 79.8
        };
        var secondRequest = new AssistanceRequest
        {
            Id = Guid.NewGuid(),
            Title = "Meal support",
            Description = "Request 7 meal packs",
            CrisisType = "Food",
            Latitude = 6.9,
            Longitude = 79.8
        };
        var waterRequest = new AssistanceRequest
        {
            Id = Guid.NewGuid(),
            Title = "Water supplies",
            Description = "Need 500 water bottles",
            CrisisType = "Flood",
            Latitude = 6.9,
            Longitude = 79.8
        };
        context.AssistanceRequests.AddRange(firstRequest, secondRequest, waterRequest);
        context.AiDecisionAuditLogs.AddRange(
            new AiDecisionAuditLog
            {
                AssistanceRequestId = firstRequest.Id,
                CreatedAt = DateTime.UtcNow.AddDays(-2)
            },
            new AiDecisionAuditLog
            {
                AssistanceRequestId = secondRequest.Id,
                CreatedAt = DateTime.UtcNow.AddDays(-5)
            },
            new AiDecisionAuditLog
            {
                AssistanceRequestId = waterRequest.Id,
                CreatedAt = DateTime.UtcNow.AddDays(-1)
            });
        context.InventoryItems.AddRange(
            new InventoryItem
            {
                Id = "FOOD-01",
                Name = "Food kits",
                Category = "Food",
                Quantity = 10,
                AllocatedQuantity = 2,
                MinimumThreshold = 5
            },
            new InventoryItem
            {
                Id = "WATER-01",
                Name = "Bottled water",
                Category = "Water",
                Quantity = 100
            });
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
