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
        Assert.False(string.IsNullOrWhiteSpace(request.PredictedCategory));
        Assert.InRange(request.PriorityScore, 0, 100);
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
        Assert.Equal("Evacuation", request.PredictedCategory);
        Assert.InRange(request.PriorityScore, 0, 100);
        Assert.Equal("High", (await context.AiDecisionAuditLogs.SingleAsync()).AiRecommendation);
    }

    [Fact]
    public async Task ClassifySeverityAsync_FallsBackWhenGeminiRequestTimesOut()
    {
        await using var context = CreateContext();
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Gemini:ApiKey"] = "test-key" })
            .Build();
        var handler = new SlowHttpMessageHandler();
        using var httpClient = new HttpClient(handler)
        {
            Timeout = TimeSpan.FromSeconds(10)
        };
        var service = CreateService(context, configuration, httpClient);
        var request = new AssistanceRequest
        {
            Title = "Flood report",
            Description = "Flooding affected the eastern road",
            CrisisType = "Flood"
        };

        var severity = await service.ClassifySeverityAsync(request).WaitAsync(TimeSpan.FromSeconds(7));

        Assert.Equal(CrisisSeverity.High, severity);
        Assert.True(handler.CancellationObserved);
        Assert.Equal("High", (await context.AiDecisionAuditLogs.SingleAsync()).AiRecommendation);
    }

    [Fact]
    public async Task ClassifySeverityAsync_RetriesTransient503ThenFallsBack()
    {
        await using var context = CreateContext();
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Gemini:ApiKey"] = "test-key" })
            .Build();
        var handler = new CountingFailingHttpMessageHandler();
        using var httpClient = new HttpClient(handler);
        var service = CreateService(context, configuration, httpClient);
        var request = new AssistanceRequest
        {
            Title = "Fire report",
            Description = "A fire has trapped residents",
            CrisisType = "Fire"
        };

        var severity = await service.ClassifySeverityAsync(request);

        Assert.Equal(CrisisSeverity.Critical, severity);
        Assert.Equal(3, handler.AttemptCount);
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

    private sealed class SlowHttpMessageHandler : HttpMessageHandler
    {
        public bool CancellationObserved { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            try
            {
                await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            }
            catch (OperationCanceledException)
            {
                CancellationObserved = true;
                throw;
            }

            throw new InvalidOperationException("The delay should only complete through cancellation.");
        }
    }

    private sealed class CountingFailingHttpMessageHandler : HttpMessageHandler
    {
        public int AttemptCount { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            AttemptCount++;
            return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.ServiceUnavailable));
        }
    }
}
