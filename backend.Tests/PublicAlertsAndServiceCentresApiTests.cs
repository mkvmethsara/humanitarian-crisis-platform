using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class PublicAlertsAndServiceCentresApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task PublicEndpoints_ReturnSeededActiveAlertsAndServiceCentres()
    {
        using var factory = new TestApiFactory();
        await EnsureSeededDatabase(factory);
        using var client = factory.CreateClient();

        var alertsResponse = await client.GetAsync("/api/alerts/active");
        Assert.Equal(HttpStatusCode.OK, alertsResponse.StatusCode);
        var alerts = await alertsResponse.Content.ReadFromJsonAsync<List<JsonPublicAlert>>();
        Assert.NotNull(alerts);
        Assert.NotEmpty(alerts);
        Assert.All(alerts, alert => Assert.True(alert.IsActive));

        var centresResponse = await client.GetAsync("/api/servicecentres");
        Assert.Equal(HttpStatusCode.OK, centresResponse.StatusCode);
        var centres = await centresResponse.Content.ReadFromJsonAsync<List<JsonServiceCentre>>();
        Assert.NotNull(centres);
        Assert.NotEmpty(centres);

        var openResponse = await client.GetAsync("/api/servicecentres?isOpen=true");
        Assert.Equal(HttpStatusCode.OK, openResponse.StatusCode);
        var openCentres = await openResponse.Content.ReadFromJsonAsync<List<JsonServiceCentre>>();
        Assert.NotNull(openCentres);
        Assert.All(openCentres, centre => Assert.True(centre.IsOpen));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task AlertAndCentreWrites_EnforceCoordinatorRbac()
    {
        using var factory = new TestApiFactory();
        using var anonymousClient = factory.CreateClient();

        var anonymousPost = await anonymousClient.PostAsJsonAsync("/api/alerts", new
        {
            title = "Test alert",
            message = "Test message",
            severity = "Warning",
            region = "Colombo",
            safetyGuidance = "Stay safe",
            expiresAt = (DateTime?)null
        });
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousPost.StatusCode);

        var anonymousCentrePost = await anonymousClient.PostAsJsonAsync("/api/servicecentres", new
        {
            name = "Test centre",
            centreType = "MedicalClinic",
            address = "Colombo",
            latitude = 6.9,
            longitude = 79.8,
            operatingHours = "24 hours",
            contactNumber = "119",
            isOpen = true
        });
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousCentrePost.StatusCode);

        using var volunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        var forbiddenPost = await volunteerClient.PostAsJsonAsync("/api/alerts", new
        {
            title = "Test alert",
            message = "Test message",
            severity = "Warning",
            region = "Colombo",
            safetyGuidance = "Stay safe",
            expiresAt = (DateTime?)null
        });
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenPost.StatusCode);

        var forbiddenPut = await volunteerClient.PutAsJsonAsync(
            $"/api/servicecentres/{Guid.NewGuid()}",
            new
            {
                name = "Test centre",
                centreType = "MedicalClinic",
                address = "Colombo",
                latitude = 6.9,
                longitude = 79.8,
                operatingHours = "24 hours",
                contactNumber = "119",
                isOpen = true
            });
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenPut.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CoordinatorCanPublishDeactivateAlertAndUpdateServiceCentre()
    {
        using var factory = new TestApiFactory();
        await EnsureSeededDatabase(factory);
        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");

        var alertResponse = await coordinatorClient.PostAsJsonAsync("/api/alerts", new
        {
            title = "Heavy rain advisory",
            message = "Avoid low-lying roads.",
            severity = "Critical",
            region = "Western Province",
            safetyGuidance = "Move to higher ground.",
            expiresAt = DateTime.UtcNow.AddHours(12)
        });
        Assert.Equal(HttpStatusCode.Created, alertResponse.StatusCode);

        using var alertJson = await alertResponse.Content.ReadFromJsonAsync<System.Text.Json.JsonDocument>();
        Assert.NotNull(alertJson);
        var alertId = alertJson.RootElement.GetProperty("id").GetGuid();

        var deactivateResponse = await coordinatorClient.PutAsync(
            $"/api/alerts/{alertId}/deactivate",
            null);
        Assert.Equal(HttpStatusCode.OK, deactivateResponse.StatusCode);

        var centreResponse = await coordinatorClient.GetAsync("/api/servicecentres");
        var centres = await centreResponse.Content.ReadFromJsonAsync<List<JsonServiceCentre>>();
        Assert.NotNull(centres);
        Assert.NotEmpty(centres);
        var centreId = centres[0].Id;

        var updateResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/servicecentres/{centreId}",
            new
            {
                name = centres[0].Name,
                centreType = centres[0].CentreType,
                address = "Updated Colombo Address",
                latitude = 6.9271,
                longitude = 79.8612,
                operatingHours = "24 hours",
                contactNumber = "119",
                isOpen = true
            });
        Assert.Equal(HttpStatusCode.OK, updateResponse.StatusCode);
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role));
        return client;
    }

    private static async Task EnsureSeededDatabase(TestApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<HumanitarianPlatform.API.Data.ApplicationDbContext>();
        await context.Database.EnsureCreatedAsync();
    }

    private sealed class JsonPublicAlert
    {
        public string Id { get; set; } = string.Empty;
        public bool IsActive { get; set; }
    }

    private sealed class JsonServiceCentre
    {
        public Guid Id { get; set; }
        public string Name { get; set; } = string.Empty;
        public string CentreType { get; set; } = string.Empty;
        public bool IsOpen { get; set; }
    }
}
