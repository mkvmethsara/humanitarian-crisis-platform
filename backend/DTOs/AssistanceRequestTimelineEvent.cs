namespace HumanitarianPlatform.API.DTOs;

/// <summary>Represents one event in an assistance request's decision timeline.</summary>
public sealed record AssistanceRequestTimelineEvent(
    DateTime Timestamp,
    string EventType,
    string Summary,
    string? Details,
    string? ActorEmail,
    double? Confidence,
    string? Rationale);
