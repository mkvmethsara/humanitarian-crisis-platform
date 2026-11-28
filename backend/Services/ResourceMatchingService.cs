using System.Text.RegularExpressions;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Models;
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
        if (request is null) return null;

        var requestedQuantity = GetRequestedQuantity(request);
        var requestText = $"{request.CrisisType} {request.Description}";

        var volunteers = await _context.Volunteers
            .AsNoTracking()
            .Where(volunteer => volunteer.IsVerified)
            .ToListAsync();
        var volunteerMatches = new List<RecommendedVolunteerDto>();

        var activeAssignments = await _context.AssistanceRequests
            .AsNoTracking()
            .Where(item => item.VolunteerId != null &&
                item.Status != RequestStatus.Resolved &&
                item.Status != RequestStatus.Closed)
            .GroupBy(item => item.VolunteerId)
            .Select(group => new { VolunteerId = group.Key!.Value, Count = group.Count() })
            .ToDictionaryAsync(item => item.VolunteerId, item => item.Count);

        foreach (var volunteer in volunteers)
        {
            var distance = CalculateDistanceKm(request.Latitude, request.Longitude, volunteer.Latitude, volunteer.Longitude);
            var skillMatches = GetMatchingTerms(volunteer.Skills, requestText);
            var activeCount = volunteer.UserId.HasValue &&
                activeAssignments.TryGetValue(volunteer.UserId.Value, out var count)
                ? count
                : 0;
            var workloadAvailable = volunteer.IsAvailable && activeCount < 3;
            var skillMatch = skillMatches.Count > 0;

            if (!workloadAvailable && (!skillMatch || activeCount == 0))
            {
                continue;
            }

            var severityWeight = Math.Max(1, (int)request.Severity + 1);
            var score = (skillMatches.Count * 30d) +
                        (100d / (1d + distance)) +
                        (workloadAvailable ? 25d : -40d) +
                        severityWeight * (skillMatch ? 3d : 0d);

            volunteerMatches.Add(new RecommendedVolunteerDto
            {
                Id = volunteer.Id,
                FullName = volunteer.FullName,
                Skills = volunteer.Skills,
                DistanceKm = Math.Round(distance, 1),
                MatchScore = Math.Round(score, 2),
                MatchReason = BuildVolunteerReason(volunteer, skillMatches, workloadAvailable, distance, activeCount),
                ConstraintBreakdown = new VolunteerConstraintBreakdownDto
                {
                    SkillMatch = skillMatch,
                    MatchingSkills = skillMatches,
                    WorkloadAvailable = workloadAvailable,
                    ActiveAssignmentCount = activeCount,
                    ProximityStatus = distance <= 25 ? "Nearby" : distance <= 100 ? "Regional" : "Distant",
                    DistanceKm = Math.Round(distance, 1)
                }
            });
        }

        volunteerMatches = volunteerMatches
            .OrderByDescending(match => match.ConstraintBreakdown.WorkloadAvailable)
            .ThenByDescending(match => match.ConstraintBreakdown.SkillMatch)
            .ThenBy(match => match.ConstraintBreakdown.DistanceKm)
            .ThenByDescending(match => match.MatchScore)
            .Take(RecommendationLimit)
            .ToList();

        var inventoryItems = await _context.InventoryItems
            .AsNoTracking()
            .Where(item => item.Quantity >= 0)
            .ToListAsync();

        var inventoryMatches = inventoryItems
            .Select(item =>
            {
                var available = Math.Max(0, item.Quantity - item.AllocatedQuantity);
                var nameMatches = GetMatchingTerms(item.Name, requestText);
                var categoryMatches = GetMatchingTerms(item.Category, requestText);
                var matches = nameMatches.Concat(categoryMatches).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
                var thresholdSafe = item.Quantity - item.AllocatedQuantity - requestedQuantity >= item.MinimumThreshold;
                var stockAvailable = available >= requestedQuantity;
                var thresholdImpact = available - requestedQuantity;
                var proximityStatus = GetInventoryProximityStatus(item.Location, requestText, request.CrisisType);

                var score = 0d;
                if (stockAvailable) score += 50d;
                if (thresholdSafe) score += 35d;
                score += matches.Count * 15d;
                score += available >= requestedQuantity ? 20d : 0d;
                score += proximityStatus == "Local" ? 20d : proximityStatus == "Regional" ? 10d : 0d;
                score -= stockAvailable ? 0d : 30d;
                score -= thresholdImpact < 0 ? Math.Abs(thresholdImpact) * 2d : 0d;

                var severityMultiplier = 1d + ((int)request.Severity * 0.1d);
                score *= severityMultiplier;

                return new
                {
                    Item = item,
                    Available = available,
                    ThresholdSafe = thresholdSafe,
                    StockAvailable = stockAvailable,
                    ProximityStatus = proximityStatus,
                    Matches = matches,
                    Score = score
                };
            })
            .Where(match => match.Available > 0 && (match.StockAvailable || match.Matches.Count > 0))
            .OrderByDescending(match => match.ThresholdSafe)
            .ThenByDescending(match => match.StockAvailable)
            .ThenByDescending(match => match.Score)
            .ThenBy(match => match.Item.Name)
            .Take(RecommendationLimit)
            .Select(match => new RecommendedInventoryItemDto
            {
                Id = match.Item.Id,
                Name = match.Item.Name,
                Category = match.Item.Category,
                Quantity = match.Item.Quantity,
                AllocatedQuantity = match.Item.AllocatedQuantity,
                AvailableQuantity = match.Available,
                MinimumThreshold = match.Item.MinimumThreshold,
                Unit = match.Item.Unit,
                Location = match.Item.Location,
                MatchScore = Math.Round(match.Score, 2),
                MatchReason = BuildInventoryReason(match.Item, match.Available, requestedQuantity,
                    match.ThresholdSafe, match.ProximityStatus, match.Matches),
                ConstraintBreakdown = new ResourceConstraintBreakdownDto
                {
                    StockAvailable = match.StockAvailable,
                    AvailableQuantity = match.Available,
                    RequestedQuantity = requestedQuantity,
                    ProximityStatus = match.ProximityStatus,
                    ProximityScore = match.ProximityStatus == "Local" ? 1d :
                        match.ProximityStatus == "Regional" ? 0.6d : 0.2d,
                    ThresholdSafe = match.ThresholdSafe,
                    QuantityAfterAllocation = match.Available - requestedQuantity,
                    MinimumThreshold = match.Item.MinimumThreshold
                }
            })
            .ToList();

        var shelterRequestText = $"{request.CrisisType} {request.Title} {request.Description}";
        var requiredShelterNeeds = GetShelterNeeds(shelterRequestText);
        var shelters = await _context.Shelters
            .AsNoTracking()
            .Where(shelter => shelter.IsActive &&
                shelter.TotalCapacity > 0 &&
                shelter.TotalCapacity > shelter.CurrentOccupancy)
            .ToListAsync();
        var shelterMatches = shelters
            .Select(shelter =>
            {
                var distance = CalculateDistanceKm(
                    request.Latitude, request.Longitude, shelter.Latitude, shelter.Longitude);
                var matchingNeeds = requiredShelterNeeds
                    .Where(need => ShelterMeetsNeed(shelter, need))
                    .ToList();
                var suitabilityScore = requiredShelterNeeds.Count == 0
                    ? 100d
                    : matchingNeeds.Count * 100d / requiredShelterNeeds.Count;
                var proximityScore = 100d / (1d + distance);
                var remainingCapacity = Math.Max(
                    0, shelter.TotalCapacity - Math.Max(0, shelter.CurrentOccupancy));

                return new
                {
                    Shelter = shelter,
                    Distance = distance,
                    RemainingCapacity = remainingCapacity,
                    MatchingNeeds = matchingNeeds,
                    SuitabilityScore = suitabilityScore,
                    MatchScore = suitabilityScore * 0.7d + proximityScore * 0.3d
                };
            })
            .Where(match => match.RemainingCapacity > 0)
            .OrderByDescending(match => match.SuitabilityScore)
            .ThenBy(match => match.Distance)
            .ThenByDescending(match => match.RemainingCapacity)
            .Take(RecommendationLimit)
            .Select(match => new RecommendedShelterDto
            {
                Id = match.Shelter.Id,
                Name = match.Shelter.Name,
                DistanceKm = Math.Round(match.Distance, 1),
                RemainingCapacity = match.RemainingCapacity,
                SuitabilityMatchScore = Math.Round(match.SuitabilityScore, 1),
                MatchScore = Math.Round(match.MatchScore, 2),
                MatchingNeeds = match.MatchingNeeds,
                MatchReason = BuildShelterReason(
                    match.MatchingNeeds, match.Distance, match.RemainingCapacity)
            })
            .ToList();

        var alternatives = BuildAlternatives(requestedQuantity, inventoryItems, requestText, request.CrisisType,
            volunteers, request.Latitude, request.Longitude);

        return new ResourceMatchResultDto
        {
            AssistanceRequestId = request.Id,
            RequestedQuantity = requestedQuantity,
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
            RecommendedInventoryItems = inventoryMatches,
            RecommendedShelters = shelterMatches,
            Alternatives = alternatives
        };
    }

    public async Task<ShelterRecommendationStatus> RecommendShelterAsync(
        Guid assistanceRequestId,
        int shelterId,
        string coordinatorEmail,
        CancellationToken cancellationToken)
    {
        var requestExists = await _context.AssistanceRequests
            .AnyAsync(request => request.Id == assistanceRequestId, cancellationToken);
        if (!requestExists)
        {
            return ShelterRecommendationStatus.NotFound;
        }

        var shelter = await _context.Shelters
            .FirstOrDefaultAsync(item => item.Id == shelterId, cancellationToken);
        if (shelter is null)
        {
            return ShelterRecommendationStatus.NotFound;
        }

        var remainingCapacity = Math.Max(
            0, shelter.TotalCapacity - Math.Max(0, shelter.CurrentOccupancy));
        if (!shelter.IsActive || remainingCapacity == 0)
        {
            return ShelterRecommendationStatus.Unavailable;
        }

        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = assistanceRequestId,
            Action = "ShelterRecommended",
            NewValue = $"{shelter.Id}; {shelter.Name}",
            UserEmail = coordinatorEmail,
            Timestamp = DateTime.UtcNow
        });
        await _context.SaveChangesAsync(cancellationToken);

        return ShelterRecommendationStatus.Recommended;
    }

    private static int GetRequestedQuantity(AssistanceRequest request)
    {
        var numericMatch = Regex.Match(
            request.Description,
            @"\b(?:need(?:s)?|request(?:s)?|require(?:s)?|demand(?:s)?|qty|quantity)\s*(?:of)?\s*(\d+)\b",
            RegexOptions.IgnoreCase);
        if (numericMatch.Success && int.TryParse(numericMatch.Groups[1].Value, out var explicitQuantity))
            return explicitQuantity;

        var anyNumber = Regex.Match(request.Description, @"\b(\d+)\b");
        if (anyNumber.Success && int.TryParse(anyNumber.Groups[1].Value, out var quantity))
            return quantity;

        return (int)request.Severity switch
        {
            3 => 25,
            2 => 15,
            1 => 10,
            _ => 5
        };
    }

    private static List<AlternativeAllocationDto> BuildAlternatives(
        int requestedQuantity,
        List<InventoryItem> inventoryItems,
        string requestText,
        string crisisType,
        List<Volunteer> volunteers,
        double requestLatitude,
        double requestLongitude)
    {
        var alternatives = new List<AlternativeAllocationDto>();
        var compatible = inventoryItems
            .Select(item => new
            {
                Item = item,
                Available = Math.Max(0, item.Quantity - item.AllocatedQuantity),
                Matches = GetMatchingTerms(item.Category, requestText).Count +
                          GetMatchingTerms(item.Name, requestText).Count
            })
            .Where(entry => entry.Available > 0 && entry.Matches > 0)
            .OrderByDescending(entry => entry.Matches)
            .ThenByDescending(entry => entry.Available)
            .ToList();

        var splitItems = new List<AlternativeAllocationItemDto>();
        var remaining = requestedQuantity;
        foreach (var entry in compatible)
        {
            if (remaining <= 0) break;
            var quantity = Math.Min(entry.Available, remaining);
            if (quantity <= 0) continue;
            splitItems.Add(new AlternativeAllocationItemDto
            {
                InventoryItemId = entry.Item.Id,
                Name = entry.Item.Name,
                Quantity = quantity,
                Location = entry.Item.Location
            });
            remaining -= quantity;
        }

        if (splitItems.Count > 0)
        {
            alternatives.Add(new AlternativeAllocationDto
            {
                Type = "PartialSplitFulfillment",
                Title = "Partial / Split Fulfillment",
                Explanation = remaining == 0
                    ? $"Combine {splitItems.Count} local item(s) to meet the full requested quantity."
                    : $"Combine available stock across {splitItems.Count} item(s); {remaining} unit(s) would remain unmet.",
                ActionLabel = remaining == 0 ? "Allocate Split Resources" : "Allocate Available Portion",
                Quantity = requestedQuantity - remaining,
                Items = splitItems,
                Tradeoffs = ["May require coordination across multiple locations", "Transport and dispatch timing may vary"]
            });
        }

        var substitute = compatible
            .Where(entry => entry.Item.Category != crisisType)
            .OrderBy(entry => entry.Item.Name)
            .FirstOrDefault();
        if (substitute is not null)
        {
            var quantity = Math.Min(substitute.Available, requestedQuantity);
            alternatives.Add(new AlternativeAllocationDto
            {
                Type = "SubstituteResource",
                Title = "Substitute Resource",
                Explanation = $"Use {substitute.Item.Name} as a compatible substitute.",
                ActionLabel = "Allocate Substitute",
                InventoryItemId = substitute.Item.Id,
                Quantity = quantity,
                Items = [new AlternativeAllocationItemDto
                {
                    InventoryItemId = substitute.Item.Id,
                    Name = substitute.Item.Name,
                    Quantity = quantity,
                    Location = substitute.Item.Location
                }],
                Tradeoffs = ["Different category or capability than the preferred resource", "Effectiveness may vary for the incident"]
            });
        }

        var unavailablePreferredVolunteer = volunteers
            .Where(volunteer => !volunteer.IsAvailable)
            .OrderBy(volunteer => CalculateDistanceKm(requestLatitude, requestLongitude, volunteer.Latitude, volunteer.Longitude))
            .FirstOrDefault();
        if (unavailablePreferredVolunteer is null)
        {
            unavailablePreferredVolunteer = volunteers
                .OrderBy(volunteer => CalculateDistanceKm(requestLatitude, requestLongitude, volunteer.Latitude, volunteer.Longitude))
                .FirstOrDefault(volunteer => GetMatchingTerms(volunteer.Skills, requestText).Count == 0);
        }
        if (unavailablePreferredVolunteer is not null)
        {
            alternatives.Add(new AlternativeAllocationDto
            {
                Type = "CrossSkilledVolunteer",
                Title = "Cross-Skilled Volunteer",
                Explanation = $"Consider {unavailablePreferredVolunteer.FullName} as a secondary-skill or cross-trained alternative.",
                ActionLabel = "Review Cross-Skilled Volunteer",
                Quantity = 1,
                Tradeoffs = ["Secondary skills may require additional supervision", "Distance or availability could affect response time"]
            });
        }

        var partnerTarget = inventoryItems
            .OrderBy(item => Math.Max(0, item.Quantity - item.AllocatedQuantity))
            .ThenByDescending(item => GetMatchingTerms(item.Category, requestText).Count)
            .FirstOrDefault(item => GetMatchingTerms(item.Category, requestText).Count > 0 ||
                                     GetMatchingTerms(item.Name, requestText).Count > 0);
        partnerTarget ??= inventoryItems.OrderBy(item => item.Name).FirstOrDefault();

        if (partnerTarget is not null)
        {
            var available = Math.Max(0, partnerTarget.Quantity - partnerTarget.AllocatedQuantity);
            if (available < requestedQuantity)
            {
                var partnerType = string.IsNullOrWhiteSpace(partnerTarget.Category) ? "Humanitarian logistics" : partnerTarget.Category;
                alternatives.Add(new AlternativeAllocationDto
                {
                    Type = "PartnerEscalation",
                    Title = "Partner Organisation Escalation",
                    Explanation = $"Escalate for a partner specialising in {partnerType}. Target inventory: {partnerTarget.Name}.",
                    ActionLabel = "Request Partner Assistance",
                    InventoryItemId = partnerTarget.Id,
                    Quantity = requestedQuantity - available,
                    Items = [new AlternativeAllocationItemDto
                    {
                        InventoryItemId = partnerTarget.Id,
                        Name = partnerTarget.Name,
                        Quantity = requestedQuantity - available,
                        Location = partnerTarget.Location
                    }],
                    Tradeoffs = ["External partner response time is not guaranteed", "Supply delivery or compatibility may require verification"]
                });
            }
        }

        return alternatives;
    }

    private static string BuildVolunteerReason(Volunteer volunteer, List<string> skillMatches,
        bool workloadAvailable, double distance, int activeCount)
    {
        var skillReason = skillMatches.Count > 0
            ? $"Skill match: {string.Join(", ", skillMatches)}"
            : "Cross-skill/capability match";
        var workloadReason = workloadAvailable
            ? $"Workload available ({activeCount} active assignments)"
            : $"Busy ({activeCount} active assignments)";
        return $"{skillReason}; {workloadReason}; {distance:F1} km from request";
    }

    private static string BuildInventoryReason(InventoryItem item, int available, int requestedQuantity,
        bool thresholdSafe, string proximityStatus, List<string> matches)
    {
        var matchReason = matches.Count > 0
            ? $"Demand match: {string.Join(", ", matches)}"
            : "Compatible/available resource";
        var stockReason = available >= requestedQuantity
            ? $"Stock available ({available} unallocated)"
            : $"Short by {requestedQuantity - available}";
        var thresholdReason = thresholdSafe
            ? "Threshold protected"
            : "Allocation would breach minimum threshold";
        return $"{matchReason}; {stockReason}; {thresholdReason}; {proximityStatus} location";
    }

    private static string GetInventoryProximityStatus(string location, string requestText, string crisisType)
    {
        if (!string.IsNullOrWhiteSpace(location) &&
            (requestText.Contains(location, StringComparison.OrdinalIgnoreCase) ||
             location.Contains(crisisType, StringComparison.OrdinalIgnoreCase)))
            return "Local";
        return string.IsNullOrWhiteSpace(location) ? "Unknown" : "Regional";
    }

    private static List<string> GetMatchingTerms(string source, string requestText)
    {
        if (string.IsNullOrWhiteSpace(source) || string.IsNullOrWhiteSpace(requestText)) return [];
        var sourceTerms = source
            .Split([' ', ',', ';', '/', '|', '-', '\n', '\r'], StringSplitOptions.RemoveEmptyEntries)
            .Select(term => term.Trim().Trim('.', ':'))
            .Where(term => term.Length >= 3)
            .Distinct(StringComparer.OrdinalIgnoreCase);
        return sourceTerms.Where(term => requestText.Contains(term, StringComparison.OrdinalIgnoreCase)).ToList();
    }

    private static List<string> GetShelterNeeds(string requestText)
    {
        var needs = new List<string>();
        if (ContainsAny(requestText, "wheelchair", "accessible", "accessibility", "mobility", "disability", "disabled"))
            needs.Add("Accessibility");
        if (ContainsAny(requestText, "medical", "medicine", "medication", "injured", "injury", "hospital", "treatment", "first aid"))
            needs.Add("Medical support");
        if (ContainsAny(requestText, "family", "families", "child", "children", "infant", "baby", "household"))
            needs.Add("Family-friendly");
        return needs;
    }

    private static bool ShelterMeetsNeed(Shelter shelter, string need) => need switch
    {
        "Accessibility" => shelter.IsWheelchairAccessible ||
            ContainsAny(shelter.Facilities, "wheelchair", "accessible", "accessibility", "mobility"),
        "Medical support" => shelter.HasMedicalSupport ||
            ContainsAny(shelter.Facilities, "medical", "medicine", "clinic", "first aid"),
        "Family-friendly" => shelter.IsFamilyFriendly ||
            ContainsAny(shelter.Facilities, "family", "child", "children", "infant"),
        _ => false
    };

    private static bool ContainsAny(string? source, params string[] terms) =>
        !string.IsNullOrWhiteSpace(source) &&
        terms.Any(term => source.Contains(term, StringComparison.OrdinalIgnoreCase));

    private static string BuildShelterReason(
        List<string> matchingNeeds,
        double distance,
        int remainingCapacity)
    {
        var suitability = matchingNeeds.Count > 0
            ? $"Matches {string.Join(", ", matchingNeeds)} needs"
            : "No specific suitability requirements detected";
        return $"{suitability}; {distance:F1} km away; {remainingCapacity} spaces available";
    }

    private static double CalculateDistanceKm(double latitude1, double longitude1,
        double latitude2, double longitude2)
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
