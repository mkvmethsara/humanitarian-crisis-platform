namespace HumanitarianPlatform.API.DTOs;

public class RequestSummaryDto
{
    public Guid Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string CrisisType { get; set; } = string.Empty;
    public string Severity { get; set; } = string.Empty;
    public double Latitude { get; set; }
    public double Longitude { get; set; }
}

public class RecommendedVolunteerDto
{
    public int Id { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Skills { get; set; } = string.Empty;
    public double DistanceKm { get; set; }
    public double Distance => DistanceKm;
    public double MatchScore { get; set; }
    public string MatchReason { get; set; } = string.Empty;
    public VolunteerConstraintBreakdownDto ConstraintBreakdown { get; set; } = new();
}

public class RecommendedInventoryItemDto
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public int AllocatedQuantity { get; set; }
    public int AvailableQuantity { get; set; }
    public int MinimumThreshold { get; set; }
    public string Unit { get; set; } = "units";
    public string Location { get; set; } = string.Empty;
    public double MatchScore { get; set; }
    public string MatchReason { get; set; } = string.Empty;
    public ResourceConstraintBreakdownDto ConstraintBreakdown { get; set; } = new();
}

public class RecommendedShelterDto
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public double DistanceKm { get; set; }
    public int RemainingCapacity { get; set; }
    public double SuitabilityMatchScore { get; set; }
    public double MatchScore { get; set; }
    public List<string> MatchingNeeds { get; set; } = [];
    public string MatchReason { get; set; } = string.Empty;
}

public class ResourceConstraintBreakdownDto
{
    public bool StockAvailable { get; set; }
    public int AvailableQuantity { get; set; }
    public int RequestedQuantity { get; set; }
    public string ProximityStatus { get; set; } = string.Empty;
    public double ProximityScore { get; set; }
    public bool ThresholdSafe { get; set; }
    public int QuantityAfterAllocation { get; set; }
    public int MinimumThreshold { get; set; }
}

public class VolunteerConstraintBreakdownDto
{
    public bool SkillMatch { get; set; }
    public List<string> MatchingSkills { get; set; } = [];
    public bool WorkloadAvailable { get; set; }
    public int ActiveAssignmentCount { get; set; }
    public string ProximityStatus { get; set; } = string.Empty;
    public double DistanceKm { get; set; }
}

public class AlternativeAllocationDto
{
    public string Type { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Explanation { get; set; } = string.Empty;
    public string ActionLabel { get; set; } = string.Empty;
    public string? InventoryItemId { get; set; }
    public int Quantity { get; set; }
    public List<AlternativeAllocationItemDto> Items { get; set; } = [];
    public List<string> Tradeoffs { get; set; } = [];
}

public class AlternativeAllocationItemDto
{
    public string InventoryItemId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public string Location { get; set; } = string.Empty;
}

public class ResourceMatchResultDto
{
    public Guid AssistanceRequestId { get; set; }
    public RequestSummaryDto RequestSummary { get; set; } = new();
    public List<RecommendedVolunteerDto> RecommendedVolunteers { get; set; } = [];
    public List<RecommendedInventoryItemDto> RecommendedInventoryItems { get; set; } = [];
    public List<RecommendedShelterDto> RecommendedShelters { get; set; } = [];
    public int RequestedQuantity { get; set; }
    public List<AlternativeAllocationDto> Alternatives { get; set; } = [];
}

public enum ShelterRecommendationStatus
{
    NotFound,
    Unavailable,
    Recommended
}

public sealed record ShelterRecommendationActionDto(
    Guid AssistanceRequestId,
    int ShelterId,
    string Status);
