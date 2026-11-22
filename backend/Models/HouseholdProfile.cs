namespace HumanitarianPlatform.API.Models;

public class HouseholdProfile
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public User? User { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public int HouseholdSize { get; set; } = 1;
    public bool HasElderlyOrChildren { get; set; }
    public string AccessibilityNeeds { get; set; } = string.Empty;
    public string MedicalNotes { get; set; } = string.Empty;
    public string EmergencyContactName { get; set; } = string.Empty;
    public string EmergencyContactPhone { get; set; } = string.Empty;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
