using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Services;

public class ResourceMatchingService : IResourceMatchingService
{
    private const int RecommendationLimit = 5;
    private readonly ApplicationDbContext _context;

    public ResourceMatchingService(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<ResourceMatchResultDto?> GetRecommendedResourcesAsync(Guid assistanceRequestId)
    {
        var request = await _context.AssistanceRequests
            .AsNoTracking()
            .FirstOrDefaultAsync(item => item.Id == assistanceRequestId);

        if (request is null)
        {
            return null;
        }

        var volunteers = await _context.Volunteers
            .AsNoTracking()
            .Where(volunteer => volunteer.IsAvailable)
            .ToListAsync();

        var inventoryItems = await _context.InventoryItems
            .AsNoTracking()
            .Where(item => item.Quantity > 0)
            .ToListAsync();

        var requestText = $"{request.CrisisType} {request.Description}";
        var volunteerMatches = volunteers
            .Select(volunteer =>
            {
                var distance = CalculateDistanceKm(
                    request.Latitude,
                    request.Longitude,
                    volunteer.Latitude,
                    volunteer.Longitude);
                var skillMatches = GetMatchingTerms(volunteer.Skills, requestText);
                var score = (skillMatches.Count * 20d) + (100d / (1d + distance));

                return new
                {
                    Volunteer = volunteer,
                    Distance = distance,
                    SkillMatches = skillMatches,
                    Score = score
                };
            })
            .OrderByDescending(match => match.Score)
            .ThenBy(match => match.Distance)
            .Take(RecommendationLimit)
            .Select(match =>
            {
                var reason = match.SkillMatches.Count > 0
                    ? $"Skills match: {string.Join(", ", match.SkillMatches)}"
                    : "Available volunteer";

                reason += $"; {match.Distance:F1} km from request";

                return new RecommendedVolunteerDto
                {
                    Id = match.Volunteer.Id,
                    FullName = match.Volunteer.FullName,
                    Skills = match.Volunteer.Skills,
                    DistanceKm = Math.Round(match.Distance, 1),
                    MatchScore = Math.Round(match.Score, 2),
                    MatchReason = reason
                };
            })
            .ToList();

        var inventoryMatches = inventoryItems
            .Select(item =>
            {
                var nameMatches = GetMatchingTerms(item.Name, requestText);
                var categoryMatches = GetMatchingTerms(item.Category, requestText);
                var matches = nameMatches.Concat(categoryMatches).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
                var score = (nameMatches.Count * 15d) + (categoryMatches.Count * 10d) + (item.Quantity / 10d);

                return new
                {
                    Item = item,
                    Matches = matches,
                    Score = score
                };
            })
            .OrderByDescending(match => match.Score)
            .ThenBy(match => match.Item.Name)
            .Take(RecommendationLimit)
            .Select(match =>
            {
                var reason = match.Matches.Count > 0
                    ? $"Item matches: {string.Join(", ", match.Matches)}"
                    : "In-stock resource";

                return new RecommendedInventoryItemDto
                {
                    Id = match.Item.Id,
                    Name = match.Item.Name,
                    Category = match.Item.Category,
                    Quantity = match.Item.Quantity,
                    Location = match.Item.Location,
                    MatchScore = Math.Round(match.Score, 2),
                    MatchReason = reason
                };
            })
            .ToList();

        return new ResourceMatchResultDto
        {
            AssistanceRequestId = request.Id,
            RequestSummary = new RequestSummaryDto
            {
                Id = request.Id,
                Title = request.Title,
                Description = request.Description,
                CrisisType = request.CrisisType,
                Severity = request.Severity.ToString(),
                Latitude = request.Latitude,
                Longitude = request.Longitude
            },
            RecommendedVolunteers = volunteerMatches,
            RecommendedInventoryItems = inventoryMatches
        };
    }

    private static List<string> GetMatchingTerms(string source, string requestText)
    {
        if (string.IsNullOrWhiteSpace(source) || string.IsNullOrWhiteSpace(requestText))
        {
            return [];
        }

        var sourceTerms = source
            .Split([' ', ',', ';', '/', '|', '-', '\n', '\r'], StringSplitOptions.RemoveEmptyEntries)
            .Select(term => term.Trim().Trim('.', ':'))
            .Where(term => term.Length >= 3)
            .Distinct(StringComparer.OrdinalIgnoreCase);

        return sourceTerms
            .Where(term => requestText.Contains(term, StringComparison.OrdinalIgnoreCase))
            .ToList();
    }

    private static double CalculateDistanceKm(
        double latitude1,
        double longitude1,
        double latitude2,
        double longitude2)
    {
        const double earthRadiusKm = 6371d;
        var lat1 = DegreesToRadians(latitude1);
        var lat2 = DegreesToRadians(latitude2);
        var latitudeDelta = DegreesToRadians(latitude2 - latitude1);
        var longitudeDelta = DegreesToRadians(longitude2 - longitude1);

        var haversine =
            Math.Sin(latitudeDelta / 2d) * Math.Sin(latitudeDelta / 2d) +
            Math.Cos(lat1) * Math.Cos(lat2) *
            Math.Sin(longitudeDelta / 2d) * Math.Sin(longitudeDelta / 2d);

        var centralAngle = 2d * Math.Atan2(Math.Sqrt(haversine), Math.Sqrt(1d - haversine));
        return earthRadiusKm * centralAngle;
    }

    private static double DegreesToRadians(double degrees) => degrees * Math.PI / 180d;
}
