namespace HumanitarianPlatform.API.DTOs;

/// <summary>One coordinate cluster of open requests in an operational area and severity band.</summary>
public sealed record RequestDensityClusterResponse(
    string OperationalArea,
    string Severity,
    double Latitude,
    double Longitude,
    int RequestCount);

/// <summary>Open request coverage distances to the nearest available response facilities.</summary>
public sealed record RequestServiceCoverageResponse(
    Guid AssistanceRequestId,
    string Title,
    string OperationalArea,
    string Severity,
    double Latitude,
    double Longitude,
    string? NearestShelterName,
    double? DistanceToNearestShelterKm,
    string? NearestServiceCentreName,
    double? DistanceToNearestServiceCentreKm,
    bool IsUnderserved);

/// <summary>Service coverage totals and the requests covered or underserved by nearby shelters.</summary>
public sealed record ServiceCoverageAnalysisResponse(
    int TotalOpenRequests,
    int RequestsWithinCoverageRadius,
    double PercentWithinCoverageRadius,
    double? AverageDistanceToNearestShelterKm,
    IReadOnlyList<RequestServiceCoverageResponse> Requests,
    IReadOnlyList<RequestServiceCoverageResponse> UnderservedAreas);

/// <summary>Coordinates and capacity for an open shelter shown on the coverage map.</summary>
public sealed record CoverageShelterResponse(
    int Id,
    string Name,
    double Latitude,
    double Longitude,
    int RemainingCapacity);

/// <summary>Coordinates and type for an open service centre shown on the coverage map.</summary>
public sealed record CoverageServiceCentreResponse(
    Guid Id,
    string Name,
    string CentreType,
    double Latitude,
    double Longitude);

/// <summary>An active operational area circle shown on the coverage map.</summary>
public sealed record OperationalZoneResponse(
    Guid Id,
    string Name,
    string OperationalArea,
    double? CenterLatitude,
    double? CenterLongitude,
    double RadiusKm);

/// <summary>Request density and service coverage data for the operations map.</summary>
public sealed record GeographicalCoverageResponse(
    double CoverageRadiusKm,
    IReadOnlyList<RequestDensityClusterResponse> RequestDensityClusters,
    ServiceCoverageAnalysisResponse ServiceCoverageAnalysis,
    IReadOnlyList<CoverageShelterResponse> OpenShelters,
    IReadOnlyList<CoverageServiceCentreResponse> OpenServiceCentres,
    IReadOnlyList<OperationalZoneResponse> ActiveOperationalZones);
