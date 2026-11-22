using System.ComponentModel.DataAnnotations;

namespace HumanitarianPlatform.API.DTOs;

public class UpdateVolunteerStatusDto
{
    [Required]
    public bool IsAvailable { get; set; }
}

public class DutyStatusUpdateDto
{
    public bool IsAvailable { get; set; }
}

public sealed record VolunteerProfileResponse(
    int Id,
    Guid? UserId,
    string FullName,
    string ContactNumber,
    string Skills,
    string? Certifications,
    bool IsVerified,
    string? VerifiedBy,
    DateTime? VerifiedAt,
    string? AvailableDays,
    string? AvailableShift,
    bool IsAvailable,
    double Latitude,
    double Longitude);

public sealed record UpdateVolunteerProfileRequest
{
    public string? Skills { get; init; }
    public string? Certifications { get; init; }
    public double Latitude { get; init; }
    public double Longitude { get; init; }
    public bool IsAvailable { get; init; }
    public string? AvailableDays { get; init; }
    public string? AvailableShift { get; init; }
}

public sealed record VolunteerVerificationRequest
{
    public bool IsVerified { get; init; }
}