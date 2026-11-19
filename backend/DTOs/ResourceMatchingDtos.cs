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
}

public class RecommendedInventoryItemDto
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public string Location { get; set; } = string.Empty;
    public double MatchScore { get; set; }
    public string MatchReason { get; set; } = string.Empty;
}

public class ResourceMatchResultDto
{
    public Guid AssistanceRequestId { get; set; }
    public RequestSummaryDto RequestSummary { get; set; } = new();
    public List<RecommendedVolunteerDto> RecommendedVolunteers { get; set; } = [];
    public List<RecommendedInventoryItemDto> RecommendedInventoryItems { get; set; } = [];
}
