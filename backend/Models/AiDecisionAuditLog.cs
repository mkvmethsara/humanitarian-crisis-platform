namespace HumanitarianPlatform.API.Models;

public class AiDecisionAuditLog
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public Guid AssistanceRequestId { get; set; }

    public string AiRecommendation { get; set; } = string.Empty;

    public double ConfidenceScore { get; set; }

    public string? Rationale { get; set; }

    public bool HumanOverrideApplied { get; set; }

    public string HumanDecision { get; set; } = "Pending";

    public string? FinalDecisionValue { get; set; }

    public string? DecisionNotes { get; set; }

    public DateTime? DecidedAt { get; set; }

    public string? DecidedBy { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
