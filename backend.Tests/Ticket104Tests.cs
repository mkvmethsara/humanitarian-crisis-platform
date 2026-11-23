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

public class Ticket104Tests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task EscalateUpdatesSeverityFlagsAndAuditLog()
    {
        using var factory = new TestApiFactory();
        var createClient = factory.CreateClient();
        var createResponse = await createClient.PostAsJsonAsync("/api/AssistanceRequests", new
        {
            title = "Case escalation",
            description = "Residents need immediate coordination",
            severity = "High",
            crisisType = "Flood",
            latitude = 6.9,
            longitude = 79.8
        });
        Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
        var id = await ReadId(createResponse);

        using var coordinator = CreateAuthenticatedClient(factory);
        var escalateResponse = await coordinator.PostAsJsonAsync(
            $"/api/AssistanceRequests/{id}/escalate",
            new { reason = "Response capacity exceeded" });
        Assert.Equal(HttpStatusCode.OK, escalateResponse.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var request = await context.AssistanceRequests.SingleAsync(item => item.Id == id);
        Assert.True(request.IsEscalated);
        Assert.Equal(CrisisSeverity.Critical, request.Severity);
        Assert.False(string.IsNullOrWhiteSpace(request.EscalationReason));
        Assert.Contains(await context.AuditLogs.ToListAsync(), log =>
            log.AssistanceRequestId == id && log.Action == "CaseEscalated");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task MergeLinksSourceAndClosesIt()
    {
        using var factory = new TestApiFactory();
        using var coordinator = CreateAuthenticatedClient(factory);
        var sourceId = await CreateRequest(coordinator, "Source case");
        var targetId = await CreateRequest(coordinator, "Target case");

        var mergeResponse = await coordinator.PostAsJsonAsync(
            $"/api/AssistanceRequests/{sourceId}/merge",
            new { targetRequestId = targetId });
        Assert.Equal(HttpStatusCode.OK, mergeResponse.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var source = await context.AssistanceRequests.SingleAsync(item => item.Id == sourceId);
        var target = await context.AssistanceRequests.SingleAsync(item => item.Id == targetId);
        Assert.Equal(targetId, source.MergedIntoRequestId);
        Assert.Equal(RequestStatus.Closed, source.Status);
        Assert.Contains("Merged case", target.CompletionNotes);
        Assert.Equal(2, (await context.AuditLogs.ToListAsync()).Count(log =>
                (log.AssistanceRequestId == sourceId || log.AssistanceRequestId == targetId) &&
                (log.Action == "CaseMerged" || log.Action == "CaseMergeTarget")));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task OverdueAndEscalatedFiltersReturnExpectedSubsets()
    {
        using var factory = new TestApiFactory();
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var overdue = new AssistanceRequest
        {
            Title = "Old unresolved",
            Description = "Old case",
            CrisisType = "Flood",
            Latitude = 6.9,
            Longitude = 79.8,
            CreatedAt = DateTime.UtcNow.AddHours(-3),
            Status = RequestStatus.Pending
        };
        var escalated = new AssistanceRequest
        {
            Title = "Escalated case",
            Description = "Critical coordination",
            CrisisType = "Medical",
            Latitude = 6.9,
            Longitude = 79.8,
            CreatedAt = DateTime.UtcNow,
            Status = RequestStatus.Pending,
            IsEscalated = true
        };
        context.AssistanceRequests.AddRange(overdue, escalated);
        await context.SaveChangesAsync();

        using var coordinator = CreateAuthenticatedClient(factory);
        var overdueResponse = await coordinator.GetAsync("/api/AssistanceRequests?filter=overdue");
        var escalatedResponse = await coordinator.GetAsync("/api/AssistanceRequests?filter=escalated");
        Assert.Equal(HttpStatusCode.OK, overdueResponse.StatusCode);
        Assert.Equal(HttpStatusCode.OK, escalatedResponse.StatusCode);

        using var overdueJson = JsonDocument.Parse(await overdueResponse.Content.ReadAsStringAsync());
        using var escalatedJson = JsonDocument.Parse(await escalatedResponse.Content.ReadAsStringAsync());
        Assert.Contains(overdueJson.RootElement.EnumerateArray(), item => item.GetProperty("id").GetGuid() == overdue.Id);
        Assert.DoesNotContain(overdueJson.RootElement.EnumerateArray(), item => item.GetProperty("id").GetGuid() == escalated.Id);
        Assert.Contains(escalatedJson.RootElement.EnumerateArray(), item => item.GetProperty("id").GetGuid() == escalated.Id);
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken("Coordinator"));
        return client;
    }

    private static async Task<Guid> CreateRequest(HttpClient client, string title)
    {
        var response = await client.PostAsJsonAsync("/api/AssistanceRequests", new
        {
            title,
            description = "Emergency assistance required",
            severity = "Medium",
            crisisType = "Medical",
            latitude = 6.9,
            longitude = 79.8
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return await ReadId(response);
    }

    private static async Task<Guid> ReadId(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }
}
