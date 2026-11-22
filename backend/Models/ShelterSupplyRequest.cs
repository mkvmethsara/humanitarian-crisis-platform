namespace HumanitarianPlatform.API.Models;

public class ShelterSupplyRequest
{
    public int Id { get; set; }
    public int ShelterId { get; set; }
    public Shelter? Shelter { get; set; }
    public string ResourceCategory { get; set; } = string.Empty;
    public int QuantityNeeded { get; set; }
    public string Urgency { get; set; } = "Normal";
    public string Notes { get; set; } = string.Empty;
    public string Status { get; set; } = "Pending";
    public string RequestedBy { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
