namespace HumanitarianPlatform.API.Models;

public class InventoryItem
{
    public string Id { get; set; } = string.Empty;

    public string Name { get; set; } = string.Empty;

    public string Category { get; set; } = string.Empty;

    public int Quantity { get; set; }

    public int MinimumThreshold { get; set; }

    public int AllocatedQuantity { get; set; } = 0;

    public string Unit { get; set; } = "units";

    public string Status { get; set; } = string.Empty;

    public string Location { get; set; } = string.Empty;

    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public int Available => Quantity - AllocatedQuantity;
}
