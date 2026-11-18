namespace HumanitarianPlatform.API.Models;

public class AiDecisionAuditLog
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public Guid AssistanceRequestId { get; set; }

    public string AiRecommendation { get; set; } = string.Empty;

    public double ConfidenceScore { get; set; }

    public bool HumanOverrideApplied { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
