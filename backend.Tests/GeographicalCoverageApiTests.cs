using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class GeographicalCoverageApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task GeographicalCoverage_IdentifiesUnderservedRequestsAndRequiresCoordinatorRole()
    {
        using var factory = new TestApiFactory();
        await SeedCoverageData(factory);

        using var anonymousClient = factory.CreateClient();
        var anonymousResponse = await anonymousClient.GetAsync(
            "/api/analytics/geographical-coverage?coverageRadiusKm=10");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        using var volunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        var forbiddenResponse = await volunteerClient.GetAsync(
            "/api/analytics/geographical-coverage?coverageRadiusKm=10");
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenResponse.StatusCode);

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var response = await coordinatorClient.GetAsync(
            "/api/analytics/geographical-coverage?coverageRadiusKm=10");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var coverage = json.RootElement.GetProperty("serviceCoverageAnalysis");
        Assert.Equal(2, coverage.GetProperty("totalOpenRequests").GetInt32());
        Assert.Equal(1, coverage.GetProperty("requestsWithinCoverageRadius").GetInt32());
        Assert.Equal(50, coverage.GetProperty("percentWithinCoverageRadius").GetDouble());
        Assert.Equal(1, coverage.GetProperty("underservedAreas").GetArrayLength());

        var underservedRequest = coverage.GetProperty("underservedAreas")
            .EnumerateArray()
            .Single(request => request.GetProperty("title").GetString() == "Remote flood support");
        Assert.True(underservedRequest.GetProperty("isUnderserved").GetBoolean());
        Assert.Equal("Unassigned", underservedRequest.GetProperty("operationalArea").GetString());
        Assert.True(underservedRequest.GetProperty("distanceToNearestShelterKm").GetDouble() > 10);
        Assert.True(underservedRequest.GetProperty("distanceToNearestServiceCentreKm").GetDouble() > 10);

        var clusters = json.RootElement.GetProperty("requestDensityClusters");
        Assert.Contains(clusters.EnumerateArray(), cluster =>
            cluster.GetProperty("operationalArea").GetString() == "Western Area" &&
            cluster.GetProperty("severity").GetString() == "High" &&
            cluster.GetProperty("requestCount").GetInt32() == 1);
    }

    private static async Task SeedCoverageData(TestApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        context.AssistanceRequests.AddRange(
            new AssistanceRequest
            {
                Id = Guid.NewGuid(),
                Title = "Nearby flood support",
                Description = "Nearby request",
                CrisisType = "Flood",
                Severity = CrisisSeverity.High,
                Latitude = 0,
                Longitude = 0,
                Status = RequestStatus.Pending
            },
            new AssistanceRequest
            {
                Id = Guid.NewGuid(),
                Title = "Remote flood support",
                Description = "Remote request",
                CrisisType = "Flood",
                Severity = CrisisSeverity.Critical,
                Latitude = 1,
                Longitude = 1,
                Status = RequestStatus.Assigned
            },
            new AssistanceRequest
            {
                Id = Guid.NewGuid(),
                Title = "Resolved request",
                Description = "Already resolved",
                CrisisType = "Flood",
                Latitude = 8,
                Longitude = 8,
                Status = RequestStatus.Resolved
            });
        context.Shelters.Add(new Shelter
        {
            Name = "Local shelter",
            Latitude = 0.01,
            Longitude = 0,
            TotalCapacity = 50,
            CurrentOccupancy = 5,
            IsActive = true
        });
        context.ServiceCentres.Add(new ServiceCentre
        {
            Name = "Local medical centre",
            CentreType = ServiceCentreType.MedicalClinic,
            Address = "Local",
            Latitude = 0.01,
            Longitude = 0.01,
            IsOpen = true
        });
        context.CrisisEvents.Add(new CrisisEvent
        {
            Name = "Western floods",
            OperationalArea = "Western Area",
            CenterLatitude = 0,
            CenterLongitude = 0,
            RadiusKm = 5,
            IsActive = true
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
