using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class AdminAndRequestApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task PublicSosAndShelterRead_AreAvailableWithoutAuthentication()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var sheltersResponse = await client.GetAsync("/api/Shelters");
        var sosResponse = await client.PostAsJsonAsync("/api/AssistanceRequests", new
        {
            title = "Flood rescue",
            description = "Several residents are trapped",
            severity = "Low",
            crisisType = "Flood",
            latitude = 6.9271,
            longitude = 79.8612,
            contactNumber = "555-0100"
        });

        Assert.Equal(HttpStatusCode.OK, sheltersResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Created, sosResponse.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ProtectedRoutes_Return401ForAnonymousAnd403ForNonCoordinator()
    {
        using var factory = new TestApiFactory();
        using var anonymousClient = factory.CreateClient();

        var requestsResponse = await anonymousClient.GetAsync("/api/AssistanceRequests");
        var adminResponse = await anonymousClient.GetAsync("/api/admin/users");
        Assert.Equal(HttpStatusCode.Unauthorized, requestsResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, adminResponse.StatusCode);

        using var fieldVolunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        var adminForbidden = await fieldVolunteerClient.GetAsync("/api/admin/users");
        var coordinatorRouteForbidden = await fieldVolunteerClient.GetAsync($"/api/ResourceMatching/{Guid.NewGuid()}");
        Assert.Equal(HttpStatusCode.Forbidden, adminForbidden.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, coordinatorRouteForbidden.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task AssistanceRequest_CanProgressThroughLifecycle()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var createResponse = await client.PostAsJsonAsync("/api/AssistanceRequests", new
        {
            title = "Flood rescue",
            description = "Residents need urgent shelter",
            severity = "Low",
            crisisType = "Flood",
            latitude = 6.9271,
            longitude = 79.8612
        });
        Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
        using var createdJson = JsonDocument.Parse(await createResponse.Content.ReadAsStringAsync());
        var requestId = createdJson.RootElement.GetProperty("id").GetGuid();

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var acknowledgedResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/Requests/{requestId}/status",
            "Acknowledged");
        Assert.Equal(HttpStatusCode.OK, acknowledgedResponse.StatusCode);

        var resolvedResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/Requests/{requestId}/status",
            "Resolved");
        Assert.Equal(HttpStatusCode.OK, resolvedResponse.StatusCode);

        var getResponse = await coordinatorClient.GetAsync($"/api/AssistanceRequests/{requestId}");
        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        using var requestJson = JsonDocument.Parse(await getResponse.Content.ReadAsStringAsync());
        Assert.Equal("Resolved", requestJson.RootElement.GetProperty("status").GetString());
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role));
        return client;
    }
}
