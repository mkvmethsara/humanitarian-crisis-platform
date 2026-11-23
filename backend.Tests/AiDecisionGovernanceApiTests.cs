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

public class AiDecisionGovernanceApiTests
{
    [Theory]
    [InlineData("Approved")]
    [InlineData("Modified")]
    [InlineData("Rejected")]
    [InlineData("Deferred")]
    [Trait("Category", "Integration")]
    public async Task ReviewDecision_PersistsHumanDecisionAndReviewer(string decision)
    {
        using var factory = new TestApiFactory();
        var (requestId, auditLogId) = await SeedPendingRecommendation(factory);
        using var client = CreateAuthenticatedClient(factory, "Coordinator", "coordinator@example.com");
        var payload = new
        {
            decision,
            modifiedValue = decision == "Modified" ? "Critical" : null,
            notes = "Reviewed by coordinator"
        };

        var response = await client.PostAsJsonAsync(
            $"/api/ai-governance/decisions/{auditLogId}/review",
            payload);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var savedLog = await context.AiDecisionAuditLogs.SingleAsync(log => log.Id == auditLogId);
        Assert.Equal(decision, savedLog.HumanDecision);
        Assert.NotNull(savedLog.DecidedAt);
        Assert.Equal("coordinator@example.com", savedLog.DecidedBy);

        if (decision == "Modified")
        {
            var savedRequest = await context.AssistanceRequests.SingleAsync(request => request.Id == requestId);
            Assert.Equal(CrisisSeverity.Critical, savedRequest.Severity);
            var auditEntry = await context.AuditLogs.SingleAsync(entry => entry.AssistanceRequestId == requestId);
            Assert.Equal("Low", auditEntry.OldValue);
            Assert.Equal("Critical", auditEntry.NewValue);
            Assert.Equal("coordinator@example.com", auditEntry.UserEmail);
        }
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ReviewDecision_RequiresCoordinatorRole()
    {
        using var factory = new TestApiFactory();
        var (_, auditLogId) = await SeedPendingRecommendation(factory);
        using var anonymousClient = factory.CreateClient();
        using var fieldVolunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer", "volunteer@example.com");
        var route = $"/api/ai-governance/decisions/{auditLogId}/review";

        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anonymousClient.PostAsJsonAsync(route, new { decision = "Approved" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await fieldVolunteerClient.PostAsJsonAsync(route, new { decision = "Approved" })).StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task GetAuditLogs_ComputesReviewRatesAndFiltersResults()
    {
        using var factory = new TestApiFactory();
        var reviewedAt = new DateTime(2026, 10, 5, 12, 0, 0, DateTimeKind.Utc);
        await SeedReviewMetrics(factory, reviewedAt);
        using var client = CreateAuthenticatedClient(factory, "Coordinator", "coordinator@example.com");

        var response = await client.GetAsync(
            "/api/AiDecisionAuditLogs?decision=Modified&startDate=2026-10-01T00%3A00%3A00Z&endDate=2026-10-31T23%3A59%3A59Z");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = json.RootElement;
        var logs = root.GetProperty("auditLogs");
        var summary = root.GetProperty("summary");
        Assert.Single(logs.EnumerateArray());
        Assert.Equal("Modified", logs[0].GetProperty("humanDecision").GetString());
        Assert.Equal(4, summary.GetProperty("totalReviewed").GetInt32());
        Assert.Equal(25d, summary.GetProperty("aiAgreementRatePercent").GetDouble());
        Assert.Equal(25d, summary.GetProperty("overrideModificationRatePercent").GetDouble());
        Assert.Equal(25d, summary.GetProperty("rejectionRatePercent").GetDouble());
        Assert.Equal(1, summary.GetProperty("deferredCount").GetInt32());

        var pendingResponse = await client.GetAsync(
            "/api/AiDecisionAuditLogs?decision=Pending&startDate=2026-09-01T00%3A00%3A00Z&endDate=2026-09-30T23%3A59%3A59Z");
        using var pendingJson = JsonDocument.Parse(await pendingResponse.Content.ReadAsStringAsync());
        var emptySummary = pendingJson.RootElement.GetProperty("summary");
        Assert.Equal(0, emptySummary.GetProperty("totalReviewed").GetInt32());
        Assert.Equal(0d, emptySummary.GetProperty("aiAgreementRatePercent").GetDouble());
        Assert.Equal(0d, emptySummary.GetProperty("overrideModificationRatePercent").GetDouble());
        Assert.Equal(0d, emptySummary.GetProperty("rejectionRatePercent").GetDouble());
    }

    private static async Task<(Guid RequestId, Guid AuditLogId)> SeedPendingRecommendation(TestApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var request = new AssistanceRequest
        {
            Title = "Flood response",
            Description = "Flood assistance required",
            CrisisType = "Flood",
            Severity = CrisisSeverity.Low,
            Latitude = 6.9,
            Longitude = 79.8
        };
        var auditLog = new AiDecisionAuditLog
        {
            AssistanceRequestId = request.Id,
            AiRecommendation = "High",
            ConfidenceScore = 0.9
        };
        context.AssistanceRequests.Add(request);
        context.AiDecisionAuditLogs.Add(auditLog);
        await context.SaveChangesAsync();
        return (request.Id, auditLog.Id);
    }

    private static async Task SeedReviewMetrics(TestApiFactory factory, DateTime createdAt)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var decisions = new[] { "Approved", "Modified", "Rejected", "Deferred", "Pending" };
        foreach (var decision in decisions)
        {
            context.AiDecisionAuditLogs.Add(new AiDecisionAuditLog
            {
                AssistanceRequestId = Guid.NewGuid(),
                AiRecommendation = "High",
                ConfidenceScore = 0.8,
                HumanDecision = decision,
                DecidedAt = decision == "Pending" ? null : createdAt,
                DecidedBy = decision == "Pending" ? null : "coordinator@example.com",
                CreatedAt = createdAt
            });
        }

        context.AiDecisionAuditLogs.Add(new AiDecisionAuditLog
        {
            AssistanceRequestId = Guid.NewGuid(),
            AiRecommendation = "Low",
            ConfidenceScore = 0.7,
            HumanDecision = "Approved",
            CreatedAt = createdAt.AddMonths(-2),
            DecidedAt = createdAt.AddMonths(-2),
            DecidedBy = "coordinator@example.com"
        });
        await context.SaveChangesAsync();
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role, string email)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role, email: email));
        return client;
    }
}
