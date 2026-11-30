using System.ComponentModel.DataAnnotations;
using HumanitarianPlatform.API.Enums;

namespace HumanitarianPlatform.API.DTOs;

/// <summary>Represents a user record returned by administration endpoints.</summary>
public sealed record AdminUserResponse(
    Guid Id,
    string? Email,
    string? UserName,
    string Role,
    bool IsActive,
    bool IsPrimaryCoordinator);

/// <summary>Request to onboard a Coordinator or Shelter Manager account.</summary>
public sealed record CreateAdminUserRequest
{
    private string _email = string.Empty;

    [Required, MaxLength(200)]
    public required string FullName { get; init; }

    [Required, EmailAddress, MaxLength(256)]
    public required string Email
    {
        get => _email;
        init => _email = value?.Trim() ?? string.Empty;
    }

    public string Role { get; init; } = nameof(UserRole.Coordinator);
}

/// <summary>New account and invitation delivery outcome returned by onboarding.</summary>
public sealed record AdminUserOnboardingResponse(
    AdminUserResponse User,
    bool EmailSent,
    string? Notice);

/// <summary>Request to change a user's application role.</summary>
public sealed record UpdateUserRoleRequest
{
    [Required]
    public required string Role { get; init; }
}

/// <summary>Request to create a crisis event.</summary>
public sealed record CreateCrisisEventRequest
{
    [Required, MaxLength(200)]
    public required string Name { get; init; }

    [Required, MaxLength(200)]
    public required string OperationalArea { get; init; }

    [Range(-90, 90)]
    public double? CenterLatitude { get; init; }

    [Range(-180, 180)]
    public double? CenterLongitude { get; init; }

    [Range(0.1, 1000)]
    public double? RadiusKm { get; init; } = 10;

    public bool IsActive { get; init; } = true;
}

/// <summary>Request to activate or deactivate a crisis event.</summary>
public sealed record SetCrisisEventActiveRequest
{
    public required bool IsActive { get; init; }
}

/// <summary>Represents a crisis event returned by administration endpoints.</summary>
public sealed record CrisisEventResponse(
    Guid Id,
    string Name,
    string OperationalArea,
    bool IsActive,
    double? CenterLatitude,
    double? CenterLongitude,
    double? RadiusKm,
    DateTimeOffset CreatedAt);

/// <summary>Represents an audit record returned by administration endpoints.</summary>
public sealed record AdminAuditLogResponse(
    int Id,
    Guid AssistanceRequestId,
    string Action,
    string OldValue,
    string NewValue,
    string UserEmail,
    DateTimeOffset Timestamp);
