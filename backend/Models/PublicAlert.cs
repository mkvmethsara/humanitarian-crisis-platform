namespace HumanitarianPlatform.API.Models;

public enum PublicAlertSeverity
{
    Info,
    Warning,
    Critical
}

public class PublicAlert
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Title { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public PublicAlertSeverity Severity { get; set; } = PublicAlertSeverity.Info;
    public string Region { get; set; } = string.Empty;
    public string SafetyGuidance { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public string CreatedBy { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ExpiresAt { get; set; }
}
