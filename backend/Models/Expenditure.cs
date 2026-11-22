namespace HumanitarianPlatform.API.Models;

public class Expenditure
{
    public int Id { get; set; }
    public int CampaignId { get; set; }
    public Campaign? Campaign { get; set; }
    public string Category { get; set; } = string.Empty;
    public decimal Amount { get; set; }
    public string Description { get; set; } = string.Empty;
    public string RecipientOrVendor { get; set; } = string.Empty;
    public string RecordedBy { get; set; } = string.Empty;
    public DateTime SpentAt { get; set; } = DateTime.UtcNow;
}
