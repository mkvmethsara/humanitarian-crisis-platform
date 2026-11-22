namespace HumanitarianPlatform.API.Models;

public enum OrganizationType
{
    NGO,
    Government,
    Medical,
    Logistics,
    Community
}

public class PartnerOrganization
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public string Name { get; set; } = string.Empty;

    public OrganizationType OrganizationType { get; set; }

    public string ContactPerson { get; set; } = string.Empty;

    public string ContactEmail { get; set; } = string.Empty;

    public string ContactPhone { get; set; } = string.Empty;

    public string OperationalArea { get; set; } = string.Empty;

    public string Capabilities { get; set; } = string.Empty;

    public bool IsActive { get; set; } = true;

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
