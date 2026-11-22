using System.ComponentModel.DataAnnotations;

namespace HumanitarianPlatform.API.DTOs;

public sealed record CampaignResponse(
    int Id,
    string Title,
    string Description,
    Guid? CrisisEventId,
    decimal TargetAmount,
    decimal RaisedAmount,
    decimal TotalExpenditures,
    decimal AvailableFunds,
    DateTimeOffset StartDate,
    DateTimeOffset EndDate,
    string Status,
    string CreatedBy,
    DateTimeOffset CreatedAt);

public sealed class CreateCampaignRequest
{
    [Required, MaxLength(200)]
    public string Title { get; set; } = string.Empty;
    [Required, MaxLength(2000)]
    public string Description { get; set; } = string.Empty;
    public Guid? CrisisEventId { get; set; }
    [Range(typeof(decimal), "0.01", "999999999")]
    public decimal TargetAmount { get; set; }
    [Range(typeof(decimal), "0", "999999999")]
    public decimal RaisedAmount { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime EndDate { get; set; }
    [Required]
    public string Status { get; set; } = "Active";
}

public sealed class RecordExpenditureRequest
{
    [Required]
    public string Category { get; set; } = string.Empty;
    [Range(typeof(decimal), "0.01", "999999999")]
    public decimal Amount { get; set; }
    [Required, MaxLength(2000)]
    public string Description { get; set; } = string.Empty;
    [Required, MaxLength(300)]
    public string RecipientOrVendor { get; set; } = string.Empty;
}

public sealed class AllocateDonationRequest
{
    [Required]
    public string AllocatedTargetType { get; set; } = string.Empty;
    [Required, MaxLength(300)]
    public string AllocatedTargetName { get; set; } = string.Empty;
    [Range(typeof(decimal), "0.01", "999999999")]
    public decimal? AllocatedAmount { get; set; }
}
