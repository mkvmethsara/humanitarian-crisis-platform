namespace HumanitarianPlatform.API.DTOs;

/// <summary>Road route metrics and a latitude/longitude polyline.</summary>
public sealed record RoutingResponse(
    double DistanceKm,
    double DurationMinutes,
    IReadOnlyList<double[]> Polyline,
    string Source);
