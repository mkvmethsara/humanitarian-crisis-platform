using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class DonationApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task CreateDonation_AllowsAnonymousPledge()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/donations", new
        {
            donorName = "Community donor",
            donorEmail = "donor@example.com",
            donationType = "Monetary",
            amount = 125.50m
        });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var responseJson = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal("Pledged", responseJson.RootElement.GetProperty("status").GetString());
        Assert.Equal("Monetary", responseJson.RootElement.GetProperty("donationType").GetString());
        Assert.Equal(1, await GetDonationCount(factory));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task DonationManagement_RequiresCoordinatorRole()
    {
        using var factory = new TestApiFactory();
        using var anonymousClient = factory.CreateClient();

        var anonymousListResponse = await anonymousClient.GetAsync("/api/donations");
        var anonymousUpdateResponse = await anonymousClient.PutAsJsonAsync(
            $"/api/donations/{Guid.NewGuid()}/status",
            new { status = "Received" });
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousListResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousUpdateResponse.StatusCode);

        using var fieldVolunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        var forbiddenListResponse = await fieldVolunteerClient.GetAsync("/api/donations");
        var forbiddenUpdateResponse = await fieldVolunteerClient.PutAsJsonAsync(
            $"/api/donations/{Guid.NewGuid()}/status",
            new { status = "Received" });
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenListResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenUpdateResponse.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task UpdateDonationStatus_AdvancesStatusAndWritesAuditLog()
    {
        using var factory = new TestApiFactory();
        using var anonymousClient = factory.CreateClient();
        var createResponse = await anonymousClient.PostAsJsonAsync("/api/donations", new
        {
            donorName = "Supply donor",
            donationType = "Supply",
            itemDescription = "Emergency blankets",
            quantity = 25
        });
        Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
        using var createdJson = JsonDocument.Parse(await createResponse.Content.ReadAsStringAsync());
        var donationId = createdJson.RootElement.GetProperty("id").GetGuid();

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var receivedResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/donations/{donationId}/status",
            new { status = "Received" });
        Assert.Equal(HttpStatusCode.OK, receivedResponse.StatusCode);

        var allocatedResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/donations/{donationId}/status",
            new { status = "Allocated" });
        Assert.Equal(HttpStatusCode.OK, allocatedResponse.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var donation = await context.Donations.SingleAsync();
        var auditLogs = await context.AuditLogs.ToListAsync();

        Assert.Equal("Allocated", donation.Status);
        Assert.Equal(2, auditLogs.Count);
        Assert.All(auditLogs, auditLog =>
        {
            Assert.Equal(Guid.Empty, auditLog.AssistanceRequestId);
            Assert.Equal("test@example.com", auditLog.UserEmail);
            Assert.True(auditLog.Timestamp > DateTime.MinValue);
        });
        Assert.Contains(auditLogs, auditLog =>
            auditLog.OldValue == "Pledged" && auditLog.NewValue == "Received");
        Assert.Contains(auditLogs, auditLog =>
            auditLog.OldValue == "Received" && auditLog.NewValue == "Allocated");
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role));
        return client;
    }

    private static async Task<int> GetDonationCount(TestApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await context.Donations.CountAsync();
    }
}
