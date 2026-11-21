using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class ResourceMatchingServiceTests
{
    [Fact]
    public async Task GetRecommendedResourcesAsync_RanksByRelevanceAndReportsDistance()
    {
        await using var context = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>()
                .UseInMemoryDatabase($"ResourceMatching-{Guid.NewGuid():N}")
                .Options);
        var request = new AssistanceRequest
        {
            Id = Guid.NewGuid(),
            Title = "Flood support",
            Description = "Trapped people need clean water and medical kits",
            CrisisType = "Flood",
            Latitude = 0,
            Longitude = 0,
            Severity = CrisisSeverity.High
        };
        context.AssistanceRequests.Add(request);
        context.Volunteers.AddRange(
            new Volunteer
            {
                FullName = "Nearby medical responder",
                Skills = "medical, water",
                Latitude = 0,
                Longitude = 0,
                IsAvailable = true
            },
            new Volunteer
            {
                FullName = "Distant responder",
                Skills = "medical",
                Latitude = 1,
                Longitude = 0,
                IsAvailable = true
            },
            new Volunteer
            {
                FullName = "Unavailable specialist",
                Skills = "medical, water",
                Latitude = 0,
                Longitude = 0,
                IsAvailable = false
            });
        context.InventoryItems.AddRange(
            new InventoryItem
            {
                Id = "WATER-01",
                Name = "Water Bottles",
                Category = "Medical",
                Quantity = 100,
                Location = "Warehouse A"
            },
            new InventoryItem
            {
                Id = "BLANKET-01",
                Name = "Blankets",
                Category = "Relief",
                Quantity = 100,
                Location = "Warehouse B"
            },
            new InventoryItem
            {
                Id = "WATER-EMPTY",
                Name = "Water",
                Category = "Medical",
                Quantity = 0,
                Location = "Warehouse C"
            });
        await context.SaveChangesAsync();

        var service = new ResourceMatchingService(context);
        var result = await service.GetRecommendedResourcesAsync(request.Id);

        Assert.NotNull(result);
        Assert.Equal("Nearby medical responder", result.RecommendedVolunteers[0].FullName);
        Assert.Equal(0, result.RecommendedVolunteers[0].DistanceKm);
        Assert.Equal(140, result.RecommendedVolunteers[0].MatchScore);
        Assert.Equal("Distant responder", result.RecommendedVolunteers[1].FullName);
        Assert.InRange(result.RecommendedVolunteers[1].DistanceKm, 111.0, 111.3);
        Assert.Equal("WATER-01", result.RecommendedInventoryItems[0].Id);
        Assert.Equal(35, result.RecommendedInventoryItems[0].MatchScore);
        Assert.DoesNotContain(result.RecommendedVolunteers, volunteer => volunteer.FullName == "Unavailable specialist");
        Assert.DoesNotContain(result.RecommendedInventoryItems, item => item.Id == "WATER-EMPTY");
    }
}
