using System.Globalization;
using System.Net.Http;
using System.Text.Json;
using HumanitarianPlatform.API.DTOs;

namespace HumanitarianPlatform.API.Services;

public sealed class OsrmRoutingService : IRoutingService
{
    private const double AverageFallbackSpeedKmh = 40d;
    private readonly HttpClient _httpClient;
    private readonly ILogger<OsrmRoutingService> _logger;

    public OsrmRoutingService(HttpClient httpClient, ILogger<OsrmRoutingService> logger)
    {
        _httpClient = httpClient;
        _logger = logger;
    }

    public async Task<RoutingResponse> CalculateRouteAsync(
        double fromLatitude,
        double fromLongitude,
        double toLatitude,
        double toLongitude,
        CancellationToken cancellationToken)
    {
        var path = string.Format(
            CultureInfo.InvariantCulture,
            "route/v1/driving/{0},{1};{2},{3}?overview=full&geometries=geojson",
            fromLongitude,
            fromLatitude,
            toLongitude,
            toLatitude);

        try
        {
            using var response = await _httpClient.GetAsync(
                path, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning(
                    "OSRM returned HTTP {StatusCode}; using the straight-line route fallback.",
                    (int)response.StatusCode);
                return CreateFallback(fromLatitude, fromLongitude, toLatitude, toLongitude);
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var document = await JsonDocument.ParseAsync(
                stream, cancellationToken: cancellationToken);
            if (TryReadOsrmRoute(document.RootElement, out var route))
            {
                return route;
            }

            _logger.LogWarning("OSRM returned no valid route; using the straight-line route fallback.");
        }
        catch (HttpRequestException exception)
        {
            _logger.LogWarning(exception, "OSRM is unreachable; using the straight-line route fallback.");
        }
        catch (TaskCanceledException exception) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning(exception, "OSRM routing timed out; using the straight-line route fallback.");
        }
        catch (JsonException exception)
        {
            _logger.LogWarning(exception, "OSRM returned invalid route data; using the straight-line route fallback.");
        }

        cancellationToken.ThrowIfCancellationRequested();
        return CreateFallback(fromLatitude, fromLongitude, toLatitude, toLongitude);
    }

    private static bool TryReadOsrmRoute(JsonElement root, out RoutingResponse route)
    {
        route = default!;
        if (root.ValueKind != JsonValueKind.Object ||
            !root.TryGetProperty("code", out var code) ||
            code.ValueKind != JsonValueKind.String ||
            code.GetString() != "Ok" ||
            !root.TryGetProperty("routes", out var routes) ||
            routes.ValueKind != JsonValueKind.Array ||
            routes.GetArrayLength() == 0)
        {
            return false;
        }

        var firstRoute = routes[0];
        if (firstRoute.ValueKind != JsonValueKind.Object ||
            !firstRoute.TryGetProperty("distance", out var distance) ||
            !distance.TryGetDouble(out var distanceMeters) ||
            !firstRoute.TryGetProperty("duration", out var duration) ||
            !duration.TryGetDouble(out var durationSeconds) ||
            !firstRoute.TryGetProperty("geometry", out var geometry) ||
            geometry.ValueKind != JsonValueKind.Object ||
            !geometry.TryGetProperty("coordinates", out var coordinates) ||
            coordinates.ValueKind != JsonValueKind.Array ||
            distanceMeters < 0 ||
            durationSeconds < 0)
        {
            return false;
        }

        var polyline = new List<double[]>();
        foreach (var coordinate in coordinates.EnumerateArray())
        {
            if (coordinate.ValueKind != JsonValueKind.Array || coordinate.GetArrayLength() < 2)
            {
                return false;
            }

            var values = coordinate.EnumerateArray().ToArray();
            if (!values[0].TryGetDouble(out var longitude) ||
                !values[1].TryGetDouble(out var latitude) ||
                !double.IsFinite(latitude) ||
                !double.IsFinite(longitude))
            {
                return false;
            }

            polyline.Add([latitude, longitude]);
        }

        if (polyline.Count == 0 || !double.IsFinite(distanceMeters) || !double.IsFinite(durationSeconds))
        {
            return false;
        }

        route = new RoutingResponse(distanceMeters / 1000d, durationSeconds / 60d, polyline, "OSRM");
        return true;
    }

    private static RoutingResponse CreateFallback(
        double fromLatitude,
        double fromLongitude,
        double toLatitude,
        double toLongitude)
    {
        var distanceKm = CalculateHaversineDistanceKm(
            fromLatitude, fromLongitude, toLatitude, toLongitude);
        var durationMinutes = distanceKm / AverageFallbackSpeedKmh * 60d;

        return new RoutingResponse(
            distanceKm,
            durationMinutes,
            [[fromLatitude, fromLongitude], [toLatitude, toLongitude]],
            "HaversineFallback");
    }

    private static double CalculateHaversineDistanceKm(
        double fromLatitude,
        double fromLongitude,
        double toLatitude,
        double toLongitude)
    {
        const double earthRadiusKm = 6371d;
        var fromLatitudeRadians = DegreesToRadians(fromLatitude);
        var toLatitudeRadians = DegreesToRadians(toLatitude);
        var latitudeDelta = DegreesToRadians(toLatitude - fromLatitude);
        var longitudeDelta = DegreesToRadians(toLongitude - fromLongitude);
        var haversine =
            Math.Pow(Math.Sin(latitudeDelta / 2d), 2d) +
            Math.Cos(fromLatitudeRadians) * Math.Cos(toLatitudeRadians) *
            Math.Pow(Math.Sin(longitudeDelta / 2d), 2d);
        var centralAngle = 2d * Math.Atan2(
            Math.Sqrt(Math.Clamp(haversine, 0d, 1d)),
            Math.Sqrt(Math.Clamp(1d - haversine, 0d, 1d)));
        return earthRadiusKm * centralAngle;
    }

    private static double DegreesToRadians(double degrees) => degrees * Math.PI / 180d;
}
