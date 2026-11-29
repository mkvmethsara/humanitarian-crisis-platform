using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class DonorCampaignApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task DonorRegistrationAndLogin_UsesDonorRole()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var register = await client.PostAsJsonAsync("/api/Auth/register", new
        {
            fullName = "Test Donor",
            contactNumber = "",
            email = "donor116@example.com",
            password = "Password123!",
            role = "Donor"
        });
        Assert.Equal(HttpStatusCode.OK, register.StatusCode);

        var verify = await client.PostAsJsonAsync("/api/Auth/verify-email", new
        {
            email = "donor116@example.com",
            code = factory.SmtpMailSender.GetLatestCode("donor116@example.com")
        });
        Assert.Equal(HttpStatusCode.OK, verify.StatusCode);

        var login = await client.PostAsJsonAsync("/api/Auth/login", new
        {
            email = "donor116@example.com",
            password = "Password123!"
        });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        using var json = JsonDocument.Parse(await login.Content.ReadAsStringAsync());
        Assert.Equal("Donor", json.RootElement.GetProperty("role").GetString());
        Assert.False(string.IsNullOrWhiteSpace(json.RootElement.GetProperty("token").GetString()));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CampaignCreateUpdateAndExpenditureWorkflows()
    {
        using var factory = new TestApiFactory();
        using var coordinator = CreateAuthenticatedClient(factory, "Coordinator");

        var create = await coordinator.PostAsJsonAsync("/api/campaigns", new
        {
            title = "Ampara Relief",
            description = "Support for affected families",
            targetAmount = 1000m,
            raisedAmount = 500m,
            startDate = DateTime.UtcNow,
            endDate = DateTime.UtcNow.AddDays(30),
            status = "Active"
        });
        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
        using var createdJson = JsonDocument.Parse(await create.Content.ReadAsStringAsync());
        var campaignId = createdJson.RootElement.GetProperty("id").GetInt32();

        var update = await coordinator.PutAsJsonAsync($"/api/campaigns/{campaignId}", new
        {
            title = "Ampara Relief Updated",
            description = "Updated support campaign",
            targetAmount = 1200m,
            raisedAmount = 500m,
            startDate = DateTime.UtcNow,
            endDate = DateTime.UtcNow.AddDays(45),
            status = "Paused"
        });
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        var blocked = await coordinator.PostAsJsonAsync($"/api/campaigns/{campaignId}/expenditures", new
        {
            category = "Medical",
            amount = 501m,
            description = "Medical supplies",
            recipientOrVendor = "Regional clinic"
        });
        Assert.Equal(HttpStatusCode.BadRequest, blocked.StatusCode);

        var allowed = await coordinator.PostAsJsonAsync($"/api/campaigns/{campaignId}/expenditures", new
        {
            category = "Medical",
            amount = 100m,
            description = "Medical kits",
            recipientOrVendor = "Regional clinic"
        });
        Assert.Equal(HttpStatusCode.OK, allowed.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task DonationLinksToCampaignAndAllocationPersistsTargetMetadata()
    {
        using var factory = new TestApiFactory();
        using var coordinator = CreateAuthenticatedClient(factory, "Coordinator");

        var campaignResponse = await coordinator.PostAsJsonAsync("/api/campaigns", new
        {
            title = "Jaffna Water Response",
            description = "Clean water campaign",
            targetAmount = 5000m,
            raisedAmount = 0m,
            startDate = DateTime.UtcNow,
            endDate = DateTime.UtcNow.AddDays(30),
            status = "Active"
        });
        Assert.Equal(HttpStatusCode.Created, campaignResponse.StatusCode);
        using var campaignJson = JsonDocument.Parse(await campaignResponse.Content.ReadAsStringAsync());
        var campaignId = campaignJson.RootElement.GetProperty("id").GetInt32();

        using var publicClient = factory.CreateClient();
        var donationResponse = await publicClient.PostAsJsonAsync("/api/donations", new
        {
            donorName = "Campaign Donor",
            donorEmail = "campaign-donor@example.com",
            donationType = "Monetary",
            amount = 250m,
            campaignId,
            category = "Water"
        });
        Assert.Equal(HttpStatusCode.Created, donationResponse.StatusCode);
        using var donationJson = JsonDocument.Parse(await donationResponse.Content.ReadAsStringAsync());
        var donationId = donationJson.RootElement.GetProperty("id").GetGuid();

        var received = await coordinator.PutAsJsonAsync($"/api/donations/{donationId}/status", new { status = "Received" });
        Assert.Equal(HttpStatusCode.OK, received.StatusCode);

        var allocated = await coordinator.PostAsJsonAsync($"/api/donations/{donationId}/allocate", new
        {
            allocatedTargetType = "Inventory",
            allocatedTargetName = "Jaffna Water Depot",
            allocatedAmount = 200m
        });
        Assert.Equal(HttpStatusCode.OK, allocated.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var donation = await context.Donations.FindAsync(donationId);
        Assert.NotNull(donation);
        Assert.Equal(campaignId, donation!.CampaignId);
        Assert.Equal("Water", donation.Category);
        Assert.Equal("Allocated", donation.Status);
        Assert.Equal("Inventory", donation.AllocatedTargetType);
        Assert.Equal("Jaffna Water Depot", donation.AllocatedTargetName);
        Assert.Equal(200m, donation.AllocatedAmount);
        var campaign = await context.Campaigns.FindAsync(campaignId);
        Assert.NotNull(campaign);
        Assert.Equal(250m, campaign!.RaisedAmount);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ExpenditureCannotExceedAvailableRaisedFunds()
    {
        using var factory = new TestApiFactory();
        using var coordinator = CreateAuthenticatedClient(factory, "Coordinator");

        var create = await coordinator.PostAsJsonAsync("/api/campaigns", new
        {
            title = "Kandy Logistics",
            description = "Logistics fund",
            targetAmount = 500m,
            raisedAmount = 100m,
            startDate = DateTime.UtcNow,
            endDate = DateTime.UtcNow.AddDays(20),
            status = "Active"
        });
        using var json = JsonDocument.Parse(await create.Content.ReadAsStringAsync());
        var campaignId = json.RootElement.GetProperty("id").GetInt32();

        var response = await coordinator.PostAsJsonAsync($"/api/campaigns/{campaignId}/expenditures", new
        {
            category = "Logistics",
            amount = 101m,
            description = "Transport",
            recipientOrVendor = "Local transport provider"
        });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role));
        return client;
    }
}
