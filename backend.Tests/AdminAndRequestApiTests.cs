using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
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

    [Fact]
    [Trait("Category", "Integration")]
    public async Task PublicTracking_ExposesSafeFieldsAndFeedbackIsAvailableOnlyOnceAfterResolution()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var createResponse = await SubmitRequest(client, "Flood rescue", "Flood", 6.9, 79.8, "555-0100");
        var requestId = await ReadRequestId(createResponse);

        var trackingResponse = await client.GetAsync($"/api/AssistanceRequests/{requestId}/track");
        Assert.Equal(HttpStatusCode.OK, trackingResponse.StatusCode);
        using (var trackingJson = JsonDocument.Parse(await trackingResponse.Content.ReadAsStringAsync()))
        {
            var tracking = trackingJson.RootElement;
            Assert.Equal(requestId, tracking.GetProperty("id").GetGuid());
            Assert.Equal("Flood rescue", tracking.GetProperty("title").GetString());
            Assert.Equal("Flood", tracking.GetProperty("crisisType").GetString());
            Assert.Equal("Pending", tracking.GetProperty("status").GetString());
            Assert.Equal("Medium", tracking.GetProperty("severity").GetString());
            Assert.True(tracking.TryGetProperty("createdAt", out var createdAt));
            Assert.NotEqual(JsonValueKind.Null, createdAt.ValueKind);
            Assert.False(tracking.GetProperty("hasFeedback").GetBoolean());
            Assert.False(tracking.TryGetProperty("description", out _));
            Assert.False(tracking.TryGetProperty("contactNumber", out _));
            Assert.False(tracking.TryGetProperty("volunteerId", out _));
        }

        var earlyFeedbackResponse = await client.PostAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/feedback",
            new { rating = 5, comment = "Thank you" });
        Assert.Equal(HttpStatusCode.BadRequest, earlyFeedbackResponse.StatusCode);

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var resolvedResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/Requests/{requestId}/status",
            "Resolved");
        Assert.Equal(HttpStatusCode.OK, resolvedResponse.StatusCode);

        var invalidRatingResponse = await client.PostAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/feedback",
            new { rating = 6, comment = "Thank you" });
        Assert.Equal(HttpStatusCode.BadRequest, invalidRatingResponse.StatusCode);

        var feedbackResponse = await client.PostAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/feedback",
            new { rating = 5, comment = "  Thank you  " });
        Assert.Equal(HttpStatusCode.OK, feedbackResponse.StatusCode);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var savedRequest = await context.AssistanceRequests.SingleAsync(request => request.Id == requestId);
            Assert.Equal(5, savedRequest.FeedbackRating);
            Assert.Equal("Thank you", savedRequest.FeedbackComment);
            Assert.NotNull(savedRequest.FeedbackSubmittedAt);
        }

        var duplicateFeedbackResponse = await client.PostAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/feedback",
            new { rating = 4, comment = (string?)null });
        Assert.Equal(HttpStatusCode.BadRequest, duplicateFeedbackResponse.StatusCode);

        var updatedTrackingResponse = await client.GetAsync($"/api/AssistanceRequests/{requestId}/track");
        using var updatedTrackingJson = JsonDocument.Parse(await updatedTrackingResponse.Content.ReadAsStringAsync());
        Assert.True(updatedTrackingJson.RootElement.GetProperty("hasFeedback").GetBoolean());

        var missingRequestId = Guid.NewGuid();
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await client.GetAsync($"/api/AssistanceRequests/{missingRequestId}/track")).StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await client.PostAsJsonAsync(
                $"/api/AssistanceRequests/{missingRequestId}/feedback",
                new { rating = 5, comment = (string?)null })).StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CreateRequest_WhenRecentActiveRequestHasSameContact_ReturnsConflictWithoutDuplicate()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var firstResponse = await SubmitRequest(
            client,
            "Flood at bridge",
            "Flood",
            6.9,
            79.8,
            " 555-0100 ");
        Assert.Equal(HttpStatusCode.Created, firstResponse.StatusCode);
        var existingId = await ReadRequestId(firstResponse);

        var duplicateResponse = await SubmitRequest(
            client,
            "Another report title",
            "Flood",
            7.2,
            80.1,
            "555-0100");

        Assert.Equal(HttpStatusCode.Conflict, duplicateResponse.StatusCode);
        using var conflictJson = JsonDocument.Parse(await duplicateResponse.Content.ReadAsStringAsync());
        Assert.Equal(
            existingId,
            conflictJson.RootElement.GetProperty("existingRequestId").GetGuid());
        Assert.Equal("Pending", conflictJson.RootElement.GetProperty("status").GetString());
        Assert.Equal(
            "A similar active assistance request was already submitted recently.",
            conflictJson.RootElement.GetProperty("message").GetString());
        Assert.Equal(1, await GetAssistanceRequestCount(factory));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CreateRequest_WhenRecentRequestMatchesNearbyTitle_ReturnsConflict()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var firstResponse = await SubmitRequest(client, "River rescue", "Flood", 6.9, 79.8, "111");
        Assert.Equal(HttpStatusCode.Created, firstResponse.StatusCode);

        var duplicateResponse = await SubmitRequest(client, "rIvEr ReScUe", "Flood", 6.9015, 79.8015, "222");

        Assert.Equal(HttpStatusCode.Conflict, duplicateResponse.StatusCode);
        Assert.Equal(1, await GetAssistanceRequestCount(factory));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CreateRequest_WhenNotDuplicate_ReturnsCreatedAndPersistsBothRequests()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var firstResponse = await SubmitRequest(client, "Flood rescue", "Flood", 6.9, 79.8, "111");
        var distinctResponse = await SubmitRequest(client, "Road injury", "Medical", 6.9, 79.8, "111");

        Assert.Equal(HttpStatusCode.Created, firstResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Created, distinctResponse.StatusCode);
        Assert.Equal(2, await GetAssistanceRequestCount(factory));
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role));
        return client;
    }

    private static Task<HttpResponseMessage> SubmitRequest(
        HttpClient client,
        string title,
        string crisisType,
        double latitude,
        double longitude,
        string? contactNumber) =>
        client.PostAsJsonAsync("/api/AssistanceRequests", new
        {
            title,
            description = "People need emergency assistance",
            severity = "Low",
            crisisType,
            latitude,
            longitude,
            contactNumber
        });

    private static async Task<Guid> ReadRequestId(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<int> GetAssistanceRequestCount(TestApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await context.AssistanceRequests.CountAsync();
    }
}
