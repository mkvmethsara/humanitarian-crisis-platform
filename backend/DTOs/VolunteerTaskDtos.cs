using System.ComponentModel.DataAnnotations;

namespace HumanitarianPlatform.API.DTOs;

public sealed record DeclineVolunteerTaskRequest
{
    [Required, StringLength(500)]
    public string Reason { get; init; } = string.Empty;
}

public sealed record CompletedMissionResponse(
    Guid Id,
    string Title,
    string? CompletionNotes,
    DateTime CompletedAt,
    decimal? HoursLogged);

public sealed record VolunteerActivityResponse(
    int VolunteerId,
    string VolunteerName,
    int TotalMissionsCompleted,
    decimal TotalHoursLogged,
    IReadOnlyList<CompletedMissionResponse> CompletedMissions);
