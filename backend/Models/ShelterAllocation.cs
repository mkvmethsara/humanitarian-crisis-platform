namespace HumanitarianPlatform.API.Models;

public class ShelterAllocation
{
    public int Id { get; set; }
    public int ShelterId { get; set; }
    public Shelter? Shelter { get; set; }
    public Guid? AssistanceRequestId { get; set; }
    public AssistanceRequest? AssistanceRequest { get; set; }
    public string HouseholdName { get; set; } = string.Empty;
    public int PeopleCount { get; set; }
    public string SpecialNeeds { get; set; } = string.Empty;
    public string AllocatedBy { get; set; } = string.Empty;
    public DateTime AllocatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? CheckedOutAt { get; set; }
}
