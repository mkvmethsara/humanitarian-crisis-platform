namespace HumanitarianPlatform.API.Models;

public class Volunteer
{
    public int Id { get; set; }

    public Guid? UserId { get; set; }

    public User? User { get; set; }

    public string FullName { get; set; } = string.Empty;

    public string ContactNumber { get; set; } = string.Empty;

    public string Skills { get; set; } = string.Empty;

    public bool IsAvailable { get; set; } = true;

    public double Latitude { get; set; }

    public double Longitude { get; set; }
}