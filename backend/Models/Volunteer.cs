namespace HumanitarianPlatform.API.Models;

public class Volunteer
{
    public int Id { get; set; }

    public Guid? UserId { get; set; }

    public User? User { get; set; }

    public string FullName { get; set; } = string.Empty;

    public string ContactNumber { get; set; } = string.Empty;

    public string Skills { get; set; } = string.Empty;

    public string? Certifications { get; set; }

    public bool IsVerified { get; set; } = false;

    public string? VerifiedBy { get; set; }

    public DateTime? VerifiedAt { get; set; }

    public string? AvailableDays { get; set; }

    public string? AvailableShift { get; set; }

    public string? ProfilePhotoUrl { get; set; }

    public bool IsAvailable { get; set; } = true;

    public double Latitude { get; set; }

    public double Longitude { get; set; }
}