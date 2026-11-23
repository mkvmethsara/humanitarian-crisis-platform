using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Services;

public sealed class GeographicalCoverageService : IGeographicalCoverageService
{
    private const double DefaultOperationalZoneRadiusKm = 10d;
    private readonly ApplicationDbContext _context;

    public GeographicalCoverageService(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<GeographicalCoverageResponse> GetCoverageAsync(
        double coverageRadiusKm,
        CancellationToken cancellationToken)
    {
        if (!double.IsFinite(coverageRadiusKm) || coverageRadiusKm <= 0 || coverageRadiusKm > 500)
        {
            throw new ArgumentOutOfRangeException(
                nameof(coverageRadiusKm), "Coverage radius must be greater than 0 and no more than 500 km.");
        }

        var requests = await _context.AssistanceRequests
            .AsNoTracking()
            .Where(request =>
                request.Status != RequestStatus.Resolved &&
                request.Status != RequestStatus.Closed)
            .ToListAsync(cancellationToken);
        var allShelters = await _context.Shelters
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        var allServiceCentres = await _context.ServiceCentres
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        var allCrisisEvents = await _context.CrisisEvents
            .AsNoTracking()
            .ToListAsync(cancellationToken);

        var openShelters = allShelters
            .Where(shelter =>
                shelter.IsActive &&
                shelter.TotalCapacity > Math.Max(0, shelter.CurrentOccupancy) &&
                IsValidCoordinate(shelter.Latitude, shelter.Longitude))
            .ToList();
        var openServiceCentres = allServiceCentres
            .Where(centre =>
                centre.IsOpen &&
                IsValidCoordinate(centre.Latitude, centre.Longitude))
            .ToList();
        var activeOperationalZones = allCrisisEvents
            .Where(crisisEvent =>
                crisisEvent.IsActive &&
                crisisEvent.CenterLatitude.HasValue &&
                crisisEvent.CenterLongitude.HasValue &&
                IsValidCoordinate(crisisEvent.CenterLatitude.Value, crisisEvent.CenterLongitude.Value))
            .ToList();

        var requestCoverage = requests
            .Select(request => CreateRequestCoverage(
                request, openShelters, openServiceCentres, activeOperationalZones, coverageRadiusKm))
            .ToList();
        var underservedAreas = requestCoverage
            .Where(request => request.IsUnderserved)
            .ToList();
        var requestsWithinCoverageRadius = requestCoverage.Count(request => !request.IsUnderserved);
        var shelterDistances = requestCoverage
            .Where(request => request.DistanceToNearestShelterKm.HasValue)
            .Select(request => request.DistanceToNearestShelterKm!.Value)
            .ToList();
        var averageDistanceToNearestShelter = shelterDistances.Count > 0
            ? Math.Round(shelterDistances.Average(), 2)
            : (double?)null;

        var clusters = requestCoverage
            .Where(request => IsValidCoordinate(request.Latitude, request.Longitude))
            .GroupBy(request => new { request.OperationalArea, request.Severity })
            .Select(group => new RequestDensityClusterResponse(
                group.Key.OperationalArea,
                group.Key.Severity,
                group.Average(request => request.Latitude),
                group.Average(request => request.Longitude),
                group.Count()))
            .OrderByDescending(cluster => cluster.RequestCount)
            .ThenBy(cluster => cluster.OperationalArea)
            .ThenBy(cluster => cluster.Severity)
            .ToList();

        var percentWithinCoverageRadius = requestCoverage.Count > 0
            ? Math.Round(requestsWithinCoverageRadius * 100d / requestCoverage.Count, 1)
            : 0d;
        var serviceCoverage = new ServiceCoverageAnalysisResponse(
            requestCoverage.Count,
            requestsWithinCoverageRadius,
            percentWithinCoverageRadius,
            averageDistanceToNearestShelter,
            requestCoverage,
            underservedAreas);

        return new GeographicalCoverageResponse(
            coverageRadiusKm,
            clusters,
            serviceCoverage,
            openShelters.Select(shelter => new CoverageShelterResponse(
                shelter.Id,
                shelter.Name,
                shelter.Latitude,
                shelter.Longitude,
                Math.Max(0, shelter.TotalCapacity - Math.Max(0, shelter.CurrentOccupancy)))).ToList(),
            openServiceCentres.Select(centre => new CoverageServiceCentreResponse(
                centre.Id,
                centre.Name,
                centre.CentreType.ToString(),
                centre.Latitude,
                centre.Longitude)).ToList(),
            activeOperationalZones.Select(crisisEvent => new OperationalZoneResponse(
                crisisEvent.Id,
                crisisEvent.Name,
                crisisEvent.OperationalArea,
                crisisEvent.CenterLatitude,
                crisisEvent.CenterLongitude,
                crisisEvent.RadiusKm ?? DefaultOperationalZoneRadiusKm)).ToList());
    }

    private static RequestServiceCoverageResponse CreateRequestCoverage(
        AssistanceRequest request,
        IReadOnlyList<Shelter> shelters,
        IReadOnlyList<ServiceCentre> serviceCentres,
        IReadOnlyList<CrisisEvent> operationalZones,
        double coverageRadiusKm)
    {
        var validCoordinates = IsValidCoordinate(request.Latitude, request.Longitude);
        var nearestShelter = validCoordinates
            ? shelters
                .Select(shelter => new
                {
                    Shelter = shelter,
                    Distance = CalculateDistanceKm(
                        request.Latitude, request.Longitude, shelter.Latitude, shelter.Longitude)
                })
                .OrderBy(match => match.Distance)
                .FirstOrDefault()
            : null;
        var nearestServiceCentre = validCoordinates
            ? serviceCentres
                .Select(centre => new
                {
                    Centre = centre,
                    Distance = CalculateDistanceKm(
                        request.Latitude, request.Longitude, centre.Latitude, centre.Longitude)
                })
                .OrderBy(match => match.Distance)
                .FirstOrDefault()
            : null;
        var operationalArea = validCoordinates
            ? FindOperationalArea(request.Latitude, request.Longitude, operationalZones)
            : "Unassigned";
        var shelterDistance = nearestShelter?.Distance;

        return new RequestServiceCoverageResponse(
            request.Id,
            request.Title,
            operationalArea,
            request.Severity.ToString(),
            request.Latitude,
            request.Longitude,
            nearestShelter?.Shelter.Name,
            shelterDistance.HasValue ? Math.Round(shelterDistance.Value, 2) : null,
            nearestServiceCentre?.Centre.Name,
            nearestServiceCentre is null ? null : Math.Round(nearestServiceCentre.Distance, 2),
            !shelterDistance.HasValue || shelterDistance.Value > coverageRadiusKm);
    }

    private static string FindOperationalArea(
        double latitude,
        double longitude,
        IReadOnlyList<CrisisEvent> operationalZones)
    {
        var matchedZone = operationalZones
            .Select(zone => new
            {
                Zone = zone,
                Distance = CalculateDistanceKm(
                    latitude,
                    longitude,
                    zone.CenterLatitude!.Value,
                    zone.CenterLongitude!.Value),
                RadiusKm = zone.RadiusKm ?? DefaultOperationalZoneRadiusKm
            })
            .Where(match => match.Distance <= match.RadiusKm)
            .OrderBy(match => match.Distance)
            .FirstOrDefault();

        if (matchedZone is null)
        {
            return "Unassigned";
        }

        return string.IsNullOrWhiteSpace(matchedZone.Zone.OperationalArea)
            ? matchedZone.Zone.Name
            : matchedZone.Zone.OperationalArea.Trim();
    }

    private static bool IsValidCoordinate(double latitude, double longitude) =>
        double.IsFinite(latitude) &&
        double.IsFinite(longitude) &&
        latitude is >= -90 and <= 90 &&
        longitude is >= -180 and <= 180;

    private static double CalculateDistanceKm(
        double latitude1,
        double longitude1,
        double latitude2,
        double longitude2)
    {
        const double earthRadiusKm = 6371d;
        var latitude1Radians = DegreesToRadians(latitude1);
        var latitude2Radians = DegreesToRadians(latitude2);
        var latitudeDelta = DegreesToRadians(latitude2 - latitude1);
        var longitudeDelta = DegreesToRadians(longitude2 - longitude1);
        var haversine =
            Math.Pow(Math.Sin(latitudeDelta / 2d), 2d) +
            Math.Cos(latitude1Radians) * Math.Cos(latitude2Radians) *
            Math.Pow(Math.Sin(longitudeDelta / 2d), 2d);
        var centralAngle = 2d * Math.Atan2(
            Math.Sqrt(Math.Clamp(haversine, 0d, 1d)),
            Math.Sqrt(Math.Clamp(1d - haversine, 0d, 1d)));
        return earthRadiusKm * centralAngle;
    }

    private static double DegreesToRadians(double degrees) => degrees * Math.PI / 180d;
}
