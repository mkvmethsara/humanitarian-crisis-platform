using System.Net;
using System.Net.Http;
using HumanitarianPlatform.API.Services;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class OsrmRoutingServiceTests
{
    [Fact]
    public async Task CalculateRouteAsync_MapsOsrmDistanceDurationAndCoordinates()
    {
        const string responseJson = """
            {
              "code": "Ok",
              "routes": [{
                "distance": 2500,
                "duration": 240,
                "geometry": {
                  "coordinates": [[79.86, 6.92], [79.87, 6.93]]
                }
              }]
            }
            """;
        using var httpClient = CreateClient((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(responseJson)
            }));
        var service = new OsrmRoutingService(httpClient, NullLogger<OsrmRoutingService>.Instance);

        var result = await service.CalculateRouteAsync(6.92, 79.86, 6.93, 79.87, CancellationToken.None);

        Assert.Equal("OSRM", result.Source);
        Assert.Equal(2.5, result.DistanceKm);
        Assert.Equal(4, result.DurationMinutes);
        Assert.Equal(2, result.Polyline.Count);
        Assert.Equal(new[] { 6.92, 79.86 }, result.Polyline[0]);
        Assert.Equal(new[] { 6.93, 79.87 }, result.Polyline[1]);
    }

    [Fact]
    public async Task CalculateRouteAsync_WhenOsrmIsUnreachable_ReturnsHaversineFallback()
    {
        using var httpClient = CreateClient((_, _) =>
            Task.FromException<HttpResponseMessage>(new HttpRequestException("OSRM is offline")));
        var service = new OsrmRoutingService(httpClient, NullLogger<OsrmRoutingService>.Instance);

        var result = await service.CalculateRouteAsync(0, 0, 1, 0, CancellationToken.None);

        Assert.Equal("HaversineFallback", result.Source);
        Assert.InRange(result.DistanceKm, 111.1, 111.3);
        Assert.InRange(result.DurationMinutes, 166.6, 166.95);
        Assert.Equal(2, result.Polyline.Count);
        Assert.Equal(new[] { 0d, 0d }, result.Polyline[0]);
        Assert.Equal(new[] { 1d, 0d }, result.Polyline[1]);
    }

    [Fact]
    public async Task CalculateRouteAsync_WhenOsrmRateLimits_ReturnsHaversineFallback()
    {
        using var httpClient = CreateClient((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.TooManyRequests)));
        var service = new OsrmRoutingService(httpClient, NullLogger<OsrmRoutingService>.Instance);

        var result = await service.CalculateRouteAsync(6.9, 79.8, 6.91, 79.8, CancellationToken.None);

        Assert.Equal("HaversineFallback", result.Source);
        Assert.True(result.DistanceKm > 0);
    }

    private static HttpClient CreateClient(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> sendAsync) =>
        new(new StubHttpMessageHandler(sendAsync))
        {
            BaseAddress = new Uri("https://router.project-osrm.org/")
        };

    private sealed class StubHttpMessageHandler(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> sendAsync)
        : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) =>
            sendAsync(request, cancellationToken);
    }
}
