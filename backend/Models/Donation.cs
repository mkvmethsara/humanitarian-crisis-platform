namespace HumanitarianPlatform.API.Models;

public class Donation
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public string DonorName { get; set; } = string.Empty;

    public string? DonorEmail { get; set; }

    public string DonationType { get; set; } = string.Empty;

    public decimal? Amount { get; set; }

    public string? ItemDescription { get; set; }

    public int? Quantity { get; set; }

    public Guid? DonorUserId { get; set; }

    public User? DonorUser { get; set; }

    public int? CampaignId { get; set; }

    public Campaign? Campaign { get; set; }

    public string Category { get; set; } = "General Relief";

    public string? AllocatedTargetType { get; set; }

    public string? AllocatedTargetName { get; set; }

    public decimal? AllocatedAmount { get; set; }

    public bool IsFlagged { get; set; }

    public string? FlagReason { get; set; }

    public string ReviewStatus { get; set; } = "None";

    public string? ReviewedBy { get; set; }

    public DateTime? ReviewedAt { get; set; }

    public string? ReviewNotes { get; set; }

    public string Status { get; set; } = "Pledged";

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
