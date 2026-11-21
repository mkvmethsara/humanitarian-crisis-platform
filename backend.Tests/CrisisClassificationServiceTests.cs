using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class CrisisClassificationServiceTests
{
    [Theory]
    [InlineData("A fire has trapped residents", CrisisSeverity.Critical)]
    [InlineData("Flooding damaged the bridge", CrisisSeverity.High)]
    [InlineData("Families urgently need water", CrisisSeverity.Medium)]
    [InlineData("Road access is clear", CrisisSeverity.Low)]
    public async Task ClassifySeverityAsync_UsesHeuristicWhenGeminiIsNotConfigured(
        string description,
        CrisisSeverity expectedSeverity)
    {
        await using var context = CreateContext();
        var service = CreateService(context, new ConfigurationBuilder().Build(), new HttpClient());
        var request = new AssistanceRequest
        {
            Title = "Reported incident",
            Description = description,
            CrisisType = "General"
        };

        var severity = await service.ClassifySeverityAsync(request);

        Assert.Equal(expectedSeverity, severity);
        var auditLog = await context.AiDecisionAuditLogs.SingleAsync();
        Assert.Equal(expectedSeverity.ToString(), auditLog.AiRecommendation);
        Assert.Equal(0.85, auditLog.ConfidenceScore);
    }

    [Fact]
    public async Task ClassifySeverityAsync_FallsBackToHeuristicWhenGeminiFails()
    {
        await using var context = CreateContext();
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Gemini:ApiKey"] = "test-key" })
            .Build();
        var service = CreateService(
            context,
            configuration,
            new HttpClient(new FailingHttpMessageHandler()));
        var request = new AssistanceRequest
        {
            Title = "Flood report",
            Description = "Flooding affected the eastern road",
            CrisisType = "Flood"
        };

        var severity = await service.ClassifySeverityAsync(request);

        Assert.Equal(CrisisSeverity.High, severity);
        Assert.Equal("High", (await context.AiDecisionAuditLogs.SingleAsync()).AiRecommendation);
    }

    private static ApplicationDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"CrisisClassification-{Guid.NewGuid():N}")
            .Options);

    private static CrisisClassificationService CreateService(
        ApplicationDbContext context,
        IConfiguration configuration,
        HttpClient httpClient) =>
        new(context, httpClient, configuration, NullLogger<CrisisClassificationService>.Instance);

    private sealed class FailingHttpMessageHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.ServiceUnavailable));
    }
}
