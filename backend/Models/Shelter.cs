namespace HumanitarianPlatform.API.Models;

public class Shelter
{
    public int Id { get; set; }

    public string Name { get; set; } = string.Empty;

    public double Latitude { get; set; }

    public double Longitude { get; set; }

    public int TotalCapacity { get; set; }

    public int CurrentOccupancy { get; set; }

    public string ContactNumber { get; set; } = string.Empty;

    public string? ManagerId { get; set; }

    public bool IsFull => CurrentOccupancy >= TotalCapacity;
}