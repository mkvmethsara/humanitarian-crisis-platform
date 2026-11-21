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

    public string Status { get; set; } = "Pledged";

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
