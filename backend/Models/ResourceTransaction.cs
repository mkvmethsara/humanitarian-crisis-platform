namespace HumanitarianPlatform.API.Models;

public enum ResourceTransactionType
{
    Allocated,
    Dispatched,
    Utilised,
    Replenished,
    Released,
    PartnerAssistance
}

public class ResourceTransaction
{
    public int Id { get; set; }

    public string InventoryItemId { get; set; } = string.Empty;

    public InventoryItem? InventoryItem { get; set; }

    public Guid? AssistanceRequestId { get; set; }

    public ResourceTransactionType TransactionType { get; set; }

    public int QuantityChanged { get; set; }

    public string PerformedBy { get; set; } = string.Empty;

    public string? Notes { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
