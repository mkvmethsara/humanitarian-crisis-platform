namespace HumanitarianPlatform.API.Models;

public class AuditLog
{
    public int Id { get; set; }

    public Guid AssistanceRequestId { get; set; }

    public string Action { get; set; } = string.Empty;

    public string OldValue { get; set; } = string.Empty;

    public string NewValue { get; set; } = string.Empty;

    public string UserEmail { get; set; } = string.Empty;

    public DateTime Timestamp { get; set; } = DateTime.UtcNow;
}