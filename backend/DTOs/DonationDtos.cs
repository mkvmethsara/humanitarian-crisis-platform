using System.ComponentModel.DataAnnotations;

namespace HumanitarianPlatform.API.DTOs;

/// <summary>Details submitted by a donor to record a monetary or supply donation.</summary>
public sealed record CreateDonationRequest
{
    [Required, MaxLength(200)]
    public required string DonorName { get; init; }

    [EmailAddress, MaxLength(320)]
    public string? DonorEmail { get; init; }

    [Required, MaxLength(50)]
    public required string DonationType { get; init; }

    [Range(typeof(decimal), "0.01", "999999999")]
    public decimal? Amount { get; init; }

    [MaxLength(500)]
    public string? ItemDescription { get; init; }

    [Range(1, int.MaxValue)]
    public int? Quantity { get; init; }

    public int? CampaignId { get; init; }

    [MaxLength(50)]
    public string Category { get; init; } = "General Relief";
}

/// <summary>Request to advance a donation to its next fulfillment status.</summary>
public sealed record UpdateDonationStatusRequest
{
    [Required]
    public required string Status { get; init; }
}

/// <summary>Represents a donation returned to API consumers.</summary>
public sealed record DonationResponse(
    Guid Id,
    string DonorName,
    string? DonorEmail,
    string DonationType,
    decimal? Amount,
    string? ItemDescription,
    int? Quantity,
    Guid? DonorUserId,
    int? CampaignId,
    string Category,
    string? AllocatedTargetType,
    string? AllocatedTargetName,
    decimal? AllocatedAmount,
    bool IsFlagged,
    string? FlagReason,
    string ReviewStatus,
    string? ReviewedBy,
    DateTimeOffset? ReviewedAt,
    string? ReviewNotes,
    string Status,
    DateTimeOffset CreatedAt);

/// <summary>Summary amounts and status counts for recorded donations.</summary>
public sealed record DonationSummaryResponse(
    decimal TotalMonetaryAmount,
    int TotalSupplyItems,
    IReadOnlyDictionary<string, int> CountByStatus);

/// <summary>Donations and their aggregate totals.</summary>
public sealed record DonationListResponse(
    IReadOnlyList<DonationResponse> Donations,
    DonationSummaryResponse Summary);

public sealed record DonationFlagRequest
{
    public string? Reason { get; init; }
}

public sealed record DonationReviewRequest
{
    [Required]
    public string ReviewStatus { get; init; } = string.Empty;
    public string? ReviewNotes { get; init; }
}

public sealed record TransparencyCategorySummary(string Category, decimal Amount);

public sealed record CampaignTransparencySummary(
    int CampaignId,
    string Title,
    decimal TargetAmount,
    decimal RaisedAmount,
    decimal AllocatedAmount,
    decimal TotalExpenditure,
    decimal AvailableBalance,
    decimal UtilizationPercentage);

public sealed record TransparencyReportResponse(
    decimal TotalMonetaryReceived,
    int TotalMaterialItemsReceived,
    decimal TotalAllocated,
    decimal UnallocatedBalance,
    IReadOnlyList<TransparencyCategorySummary> ExpenditureByCategory,
    IReadOnlyList<CampaignTransparencySummary> Campaigns);
