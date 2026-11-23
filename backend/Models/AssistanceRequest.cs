using System.ComponentModel.DataAnnotations;
using HumanitarianPlatform.API.Enums;

namespace HumanitarianPlatform.API.Models;

public enum RequestStatus
{
    Pending,
    Verified,
    Assigned,
    Resolved,
    Closed,
    Acknowledged,
    EnRoute
}

public enum CrisisSeverity
{
    Low,
    Medium,
    High,
    Critical
}

public class AssistanceRequest
{
    public Guid Id { get; set; } = Guid.NewGuid();

    [Required]
    public string Title { get; set; } = string.Empty;

    [Required]
    public string Description { get; set; } = string.Empty;

    [Required]
    public string CrisisType { get; set; } = string.Empty;

    public CrisisSeverity Severity { get; set; }
    public bool IsEscalated { get; set; } = false;
    public string? EscalationReason { get; set; }
    public DateTime? EscalatedAt { get; set; }
    public Guid? MergedIntoRequestId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string? PredictedCategory { get; set; }
    public int PriorityScore { get; set; }
    public bool IsSuspicious { get; set; } = false;
    public string? AnomalyReason { get; set; }
    public double Confidence { get; set; }
    public string? Rationale { get; set; }

    public double Latitude { get; set; }
    public double Longitude { get; set; }

    public RequestStatus Status { get; set; } = RequestStatus.Pending;

    public string? AssignmentStatus { get; set; }

    public DateTime? AcceptedAt { get; set; }

    public DateTime? CompletedAt { get; set; }

    public string? CompletionNotes { get; set; }

    public decimal? HoursLogged { get; set; }

    public int? FeedbackRating { get; set; }
    public string? FeedbackComment { get; set; }
    public DateTime? FeedbackSubmittedAt { get; set; }



    public Guid? RequesterId { get; set; }
    public User? Requester { get; set; }

    public Guid? VolunteerId { get; set; }
    public User? Volunteer { get; set; }

    public Guid? AssignedPartnerId { get; set; }

    public string? ContactNumber { get; set; }
    public string PreferredLanguage { get; set; } = "en";

    public string? EvidenceFileUrl { get; set; }
    public string? EvidenceFileName { get; set; }
    public string? EvidenceContentType { get; set; }

    [Timestamp]
    public byte[]? RowVersion { get; set; }
}