using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class DonationTransparencyApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task HighValueAndRapidDuplicatePledges_AreAutomaticallyFlagged()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var highValue = await client.PostAsJsonAsync("/api/donations", new
        {
            donorName = "High Value Donor",
            donorEmail = "high-value@example.com",
            donationType = "Monetary",
            amount = 500001m,
            category = "General Relief"
        });
        Assert.Equal(HttpStatusCode.Created, highValue.StatusCode);

        var firstDuplicate = await client.PostAsJsonAsync("/api/donations", new
        {
            donorName = "Rapid Donor",
            donorEmail = "rapid@example.com",
            donationType = "Monetary",
            amount = 100m,
            category = "Food"
        });
        Assert.Equal(HttpStatusCode.Created, firstDuplicate.StatusCode);
        var secondDuplicate = await client.PostAsJsonAsync("/api/donations", new
        {
            donorName = "Rapid Donor",
            donorEmail = "rapid@example.com",
            donationType = "Monetary",
            amount = 100m,
            category = "Food"
        });
        Assert.Equal(HttpStatusCode.Created, secondDuplicate.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var donations = await context.Donations.ToListAsync();
        Assert.Contains(donations, donation => donation.Amount == 500001m &&
            donation.IsFlagged &&
            donation.ReviewStatus == "PendingReview");
        Assert.Contains(donations, donation => donation.DonorEmail == "rapid@example.com" &&
            donation.IsFlagged &&
            donation.ReviewStatus == "PendingReview");
        Assert.Contains(donations, donation => donation.DonorEmail == "rapid@example.com" &&
            donation.FlagReason != null &&
            donation.FlagReason.Contains("duplicate", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CoordinatorCanFlagAndReviewAndReject_WithRbac()
    {
        using var factory = new TestApiFactory();
        using var publicClient = factory.CreateClient();
        var create = await publicClient.PostAsJsonAsync("/api/donations", new
        {
            donorName = "Review Donor",
            donorEmail = "review@example.com",
            donationType = "Monetary",
            amount = 300m,
            category = "Medical"
        });
        using var createdJson = JsonDocument.Parse(await create.Content.ReadAsStringAsync());
        var donationId = createdJson.RootElement.GetProperty("id").GetGuid();

        using var volunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        Assert.Equal(HttpStatusCode.Forbidden,
            (await volunteerClient.PostAsJsonAsync($"/api/donations/{donationId}/flag", new { reason = "Review" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await volunteerClient.PostAsJsonAsync($"/api/donations/{donationId}/review", new
            {
                reviewStatus = "Cleared",
                reviewNotes = "Not suspicious"
            })).StatusCode);

        using var coordinator = CreateAuthenticatedClient(factory, "Coordinator");
        Assert.Equal(HttpStatusCode.OK,
            (await coordinator.PostAsJsonAsync($"/api/donations/{donationId}/flag", new { reason = "Manual anomaly" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await coordinator.PostAsJsonAsync($"/api/donations/{donationId}/review", new
            {
                reviewStatus = "Cleared",
                reviewNotes = "Verified"
            })).StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var donation = await context.Donations.FindAsync(donationId);
        Assert.NotNull(donation);
        Assert.True(donation!.IsFlagged);
        Assert.Equal("Cleared", donation.ReviewStatus);
        Assert.Equal("test@example.com", donation.ReviewedBy);
        Assert.NotNull(donation.ReviewedAt);
        Assert.Equal("Verified", donation.ReviewNotes);

        Assert.Equal(HttpStatusCode.OK,
            (await coordinator.PostAsJsonAsync($"/api/donations/{donationId}/flag", new { reason = "Second review" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await coordinator.PostAsJsonAsync($"/api/donations/{donationId}/review", new
            {
                reviewStatus = "Rejected",
                reviewNotes = "Invalid"
            })).StatusCode);
        await context.Entry(donation).ReloadAsync();
        Assert.Equal("Rejected", donation.ReviewStatus);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task TransparencyReport_ReconcilesFundsAllocationsAndExpendituresWithoutRejectedRecords()
    {
        using var factory = new TestApiFactory();
        using var coordinator = CreateAuthenticatedClient(factory, "Coordinator");

        var campaignResponse = await coordinator.PostAsJsonAsync("/api/campaigns", new
        {
            title = "Transparency Test Campaign",
            description = "Reconciliation test",
            targetAmount = 1000m,
            raisedAmount = 1000m,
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
            donorName = "Report Donor",
            donorEmail = "report@example.com",
            donationType = "Monetary",
            amount = 500m,
            campaignId,
            category = "Medical"
        });
        using var donationJson = JsonDocument.Parse(await donationResponse.Content.ReadAsStringAsync());
        var donationId = donationJson.RootElement.GetProperty("id").GetGuid();

        Assert.Equal(HttpStatusCode.OK,
            (await coordinator.PutAsJsonAsync($"/api/donations/{donationId}/status", new { status = "Received" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await coordinator.PostAsJsonAsync($"/api/donations/{donationId}/allocate", new
            {
                allocatedTargetType = "Campaign",
                allocatedTargetName = "Transparency Test Campaign",
                allocatedAmount = 300m
            })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await coordinator.PostAsJsonAsync($"/api/campaigns/{campaignId}/expenditures", new
            {
                category = "Medical",
                amount = 200m,
                description = "Medical equipment",
                recipientOrVendor = "Clinic"
            })).StatusCode);

        var reportResponse = await publicClient.GetAsync($"/api/donations/transparency-report?campaignId={campaignId}");
        Assert.Equal(HttpStatusCode.OK, reportResponse.StatusCode);
        using var reportJson = JsonDocument.Parse(await reportResponse.Content.ReadAsStringAsync());
        Assert.True(reportJson.RootElement.GetProperty("totalMonetaryReceived").GetDecimal() >= 1000m);
        Assert.Equal(300m, reportJson.RootElement.GetProperty("totalAllocated").GetDecimal());
        Assert.Equal(1200m, reportJson.RootElement.GetProperty("unallocatedBalance").GetDecimal());

        var campaign = reportJson.RootElement.GetProperty("campaigns")[0];
        Assert.Equal(300m, campaign.GetProperty("allocatedAmount").GetDecimal());
        Assert.Equal(200m, campaign.GetProperty("totalExpenditure").GetDecimal());
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role));
        return client;
    }
}
