using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class AnomalyDetectionServiceTests
{
    [Fact]
    public async Task DetectAsync_FlagsOutOfBoundsCoordinates()
    {
        await using var context = CreateContext();
        var service = new AnomalyDetectionService(context, NullLogger<AnomalyDetectionService>.Instance);
        var request = new AssistanceRequest
        {
            Title = "Medical emergency",
            Description = "Person needs urgent medical help",
            CrisisType = "Medical",
            Latitude = 51.5,
            Longitude = -0.1
        };

        var result = await service.DetectAsync(request, "127.0.0.1");

        Assert.True(result.IsSuspicious);
        Assert.Contains("bounding box", result.Reason);
        Assert.True(request.IsSuspicious);
    }

    [Fact]
    public async Task DetectAsync_FlagsSpamBurstFromSameIp()
    {
        await using var context = CreateContext();
        var service = new AnomalyDetectionService(context, NullLogger<AnomalyDetectionService>.Instance);

        for (var i = 0; i < 3; i++)
        {
            var request = new AssistanceRequest
            {
                Title = "hi",
                Description = "test",
                CrisisType = "General",
                Latitude = 7,
                Longitude = 80
            };
            context.AssistanceRequests.Add(request);
            var result = await service.DetectAsync(request, "10.20.30.40");
            Assert.Contains("spam", result.Reason, StringComparison.OrdinalIgnoreCase);
        }

        var burstResult = await service.DetectAsync(new AssistanceRequest
        {
            Title = "hello",
            Description = "please",
            CrisisType = "General",
            Latitude = 7,
            Longitude = 80
        }, "10.20.30.40");

        Assert.True(burstResult.IsSuspicious);
        Assert.Contains("IP", burstResult.Reason);
    }

    private static ApplicationDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"AnomalyDetection-{Guid.NewGuid():N}")
            .Options);
}
