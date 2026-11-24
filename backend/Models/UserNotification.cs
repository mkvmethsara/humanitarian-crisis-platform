using System.ComponentModel.DataAnnotations;

namespace HumanitarianPlatform.API.Models;

public class UserNotification
{
    public int Id { get; set; }

    public Guid? UserId { get; set; }

    public string? TargetRole { get; set; }

    [Required]
    public string Title { get; set; } = string.Empty;

    [Required]
    public string Message { get; set; } = string.Empty;

    [Required]
    public string Category { get; set; } = "StatusUpdate";

    public int? RelatedEntityId { get; set; }

    public bool IsRead { get; set; } = false;

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
