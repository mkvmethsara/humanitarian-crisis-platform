using System.ComponentModel.DataAnnotations;

namespace HumanitarianPlatform.API.DTOs;

public class UpdateVolunteerStatusDto
{
    [Required]
    public bool IsAvailable { get; set; }
}

public class DutyStatusUpdateDto
{
    public bool IsAvailable { get; set; }
}