using System.ComponentModel.DataAnnotations;
using HumanitarianPlatform.API.Models;

namespace HumanitarianPlatform.API.DTOs;

/// <summary>Information required to register a partner organization.</summary>
public sealed record CreatePartnerOrganizationRequest
{
    [Required, MaxLength(200)]
    public required string Name { get; init; }

    [EnumDataType(typeof(OrganizationType))]
    public OrganizationType OrganizationType { get; init; }

    [Required, MaxLength(200)]
    public required string ContactPerson { get; init; }

    [Required, EmailAddress, MaxLength(320)]
    public required string ContactEmail { get; init; }

    [Required, MaxLength(50)]
    public required string ContactPhone { get; init; }

    [Required, MaxLength(300)]
    public required string OperationalArea { get; init; }

    [Required, MaxLength(2000)]
    public required string Capabilities { get; init; }

    public bool IsActive { get; init; } = true;
}

/// <summary>Updated information for a registered partner organization.</summary>
public sealed record UpdatePartnerOrganizationRequest
{
    [Required, MaxLength(200)]
    public required string Name { get; init; }

    [EnumDataType(typeof(OrganizationType))]
    public OrganizationType OrganizationType { get; init; }

    [Required, MaxLength(200)]
    public required string ContactPerson { get; init; }

    [Required, EmailAddress, MaxLength(320)]
    public required string ContactEmail { get; init; }

    [Required, MaxLength(50)]
    public required string ContactPhone { get; init; }

    [Required, MaxLength(300)]
    public required string OperationalArea { get; init; }

    [Required, MaxLength(2000)]
    public required string Capabilities { get; init; }

    public bool IsActive { get; init; }
}

/// <summary>Partner organization details returned by the API.</summary>
public sealed record PartnerOrganizationResponse(
    Guid Id,
    string Name,
    OrganizationType OrganizationType,
    string ContactPerson,
    string ContactEmail,
    string ContactPhone,
    string OperationalArea,
    string Capabilities,
    bool IsActive,
    DateTimeOffset CreatedAt);

/// <summary>Partner organization to assign to an active assistance request.</summary>
public sealed record AssignPartnerOrganizationRequest(Guid PartnerId);

/// <summary>Partner assignment confirmation for an assistance request.</summary>
public sealed record PartnerAssignmentResponse(Guid RequestId, Guid AssignedPartnerId, string PartnerName);

/// <summary>Overall operational request totals for coordinator reporting.</summary>
public sealed record OperationalTotalsResponse(
    int OpenRequests,
    int OverdueRequests,
    int EscalatedRequests,
    int ResolvedRequests);

/// <summary>Assignment counts and availability for a volunteer.</summary>
public sealed record VolunteerWorkloadResponse(
    int VolunteerId,
    Guid? UserId,
    string FullName,
    int ActiveAssignmentCount,
    int CompletedAssignmentCount,
    bool IsAvailable);

/// <summary>Inventory at or below its available-stock threshold.</summary>
public sealed record ResourceShortageResponse(
    string Id,
    string Name,
    string Category,
    int AvailableQuantity,
    int MinimumThreshold,
    string Unit,
    string Location);

/// <summary>Current request, volunteer, and resource state for coordinators.</summary>
public sealed record CoordinatorOperationalSummaryResponse(
    OperationalTotalsResponse Totals,
    IReadOnlyList<VolunteerWorkloadResponse> VolunteerWorkloads,
    IReadOnlyList<ResourceShortageResponse> ResourceShortages);
