namespace HumanitarianPlatform.API.Models;

public enum ServiceCentreType
{
    MedicalClinic,
    FoodDistribution,
    WaterPoint,
    AccessibilityHub
}

public class ServiceCentre
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = string.Empty;
    public ServiceCentreType CentreType { get; set; }
    public string Address { get; set; } = string.Empty;
    public double Latitude { get; set; }
    public double Longitude { get; set; }
    public string OperatingHours { get; set; } = string.Empty;
    public string ContactNumber { get; set; } = string.Empty;
    public bool IsOpen { get; set; } = true;
}
