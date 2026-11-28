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
                IsVerified = true,
                Latitude = 0,
                Longitude = 0,
                IsAvailable = true
            },
            new Volunteer
            {
                FullName = "Distant responder",
                Skills = "medical",
                IsVerified = true,
                Latitude = 1,
                Longitude = 0,
                IsAvailable = true
            },
            new Volunteer
            {
                FullName = "Unavailable specialist",
                Skills = "medical, water",
                IsVerified = true,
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
        Assert.Equal("Distant responder", result.RecommendedVolunteers[1].FullName);
        Assert.InRange(result.RecommendedVolunteers[1].DistanceKm, 111.0, 111.3);
        Assert.Equal("WATER-01", result.RecommendedInventoryItems[0].Id);
        Assert.True(result.RecommendedInventoryItems[0].ConstraintBreakdown.StockAvailable);
        Assert.True(result.RecommendedInventoryItems[0].ConstraintBreakdown.ThresholdSafe);
        Assert.DoesNotContain(result.RecommendedVolunteers, volunteer => volunteer.FullName == "Unavailable specialist");
        Assert.DoesNotContain(result.RecommendedInventoryItems, item => item.Id == "WATER-EMPTY");
    }

    [Fact]
    public async Task GetRecommendedResourcesAsync_PrioritizesThresholdSafeFulfillment()
    {
        await using var context = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>()
                .UseInMemoryDatabase($"ResourceMatchingThreshold-{Guid.NewGuid():N}")
                .Options);
        var request = new AssistanceRequest
        {
            Id = Guid.NewGuid(),
            Title = "Water response",
            Description = "Flood response requires 20 litres of clean water",
            CrisisType = "Flood",
            Latitude = 7,
            Longitude = 80,
            Severity = CrisisSeverity.Critical
        };
        context.AssistanceRequests.Add(request);
        context.InventoryItems.AddRange(
            new InventoryItem
            {
                Id = "WATER-SAFE",
                Name = "Clean Water",
                Category = "Water",
                Quantity = 40,
                AllocatedQuantity = 5,
                MinimumThreshold = 10,
                Location = "Colombo",
                Unit = "litres"
            },
            new InventoryItem
            {
                Id = "WATER-BREACH",
                Name = "Clean Water",
                Category = "Water",
                Quantity = 28,
                AllocatedQuantity = 3,
                MinimumThreshold = 10,
                Location = "Galle",
                Unit = "litres"
            });
        await context.SaveChangesAsync();

        var result = await new ResourceMatchingService(context)
            .GetRecommendedResourcesAsync(request.Id);

        Assert.NotNull(result);
        Assert.Equal("WATER-SAFE", result.RecommendedInventoryItems[0].Id);
        Assert.True(result.RecommendedInventoryItems[0].ConstraintBreakdown.StockAvailable);
        Assert.True(result.RecommendedInventoryItems[0].ConstraintBreakdown.ThresholdSafe);
        Assert.Equal(20, result.RequestedQuantity);
    }

    [Fact]
    public async Task GetRecommendedResourcesAsync_ExcludesUnrelatedInventoryFromSplitAndSubstituteAlternatives()
    {
        await using var context = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>()
                .UseInMemoryDatabase($"ResourceMatchingRelevantAlternatives-{Guid.NewGuid():N}")
                .Options);
        var request = new AssistanceRequest
        {
            Id = Guid.NewGuid(),
            Title = "Medical response",
            Description = "Need 10 medical kits",
            CrisisType = "Medical",
            Latitude = 7,
            Longitude = 80,
            Severity = CrisisSeverity.High
        };
        context.AssistanceRequests.Add(request);
        context.InventoryItems.AddRange(
            new InventoryItem
            {
                Id = "MEDICAL-KITS",
                Name = "Medical Kits",
                Category = "Medical",
                Quantity = 4,
                Location = "Warehouse A"
            },
            new InventoryItem
            {
                Id = "EMERGENCY-MEDICAL-KITS",
                Name = "Medical Kits",
                Category = "Emergency",
                Quantity = 3,
                Location = "Warehouse B"
            },
            new InventoryItem
            {
                Id = "FAMILY-TENTS",
                Name = "Family Tents",
                Category = "Shelter",
                Quantity = 100,
                Location = "Warehouse C"
            });
        await context.SaveChangesAsync();

        var result = await new ResourceMatchingService(context)
            .GetRecommendedResourcesAsync(request.Id);

        Assert.NotNull(result);
        var split = Assert.Single(result.Alternatives, alternative =>
            alternative.Type == "PartialSplitFulfillment");
        Assert.Equal(7, split.Quantity);
        Assert.Equal(
            ["EMERGENCY-MEDICAL-KITS", "MEDICAL-KITS"],
            split.Items.Select(item => item.InventoryItemId).OrderBy(id => id));

        var substitute = Assert.Single(result.Alternatives, alternative =>
            alternative.Type == "SubstituteResource");
        Assert.Equal("EMERGENCY-MEDICAL-KITS", substitute.InventoryItemId);
        Assert.DoesNotContain(result.Alternatives.SelectMany(alternative => alternative.Items),
            item => item.InventoryItemId == "FAMILY-TENTS");
    }

    [Fact]
    public async Task GetRecommendedResourcesAsync_ReturnsStructuredFallbacksForZeroStockAndBusyVolunteers()
    {
        await using var context = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>()
                .UseInMemoryDatabase($"ResourceMatchingFallback-{Guid.NewGuid():N}")
                .Options);
        var request = new AssistanceRequest
        {
            Id = Guid.NewGuid(),
            Title = "Medical emergency",
            Description = "Need 12 medical kits",
            CrisisType = "Medical",
            Latitude = 6.9,
            Longitude = 79.8,
            Severity = CrisisSeverity.High
        };
        context.AssistanceRequests.Add(request);
        context.InventoryItems.Add(
            new InventoryItem
            {
                Id = "MED-EMPTY",
                Name = "Medical Kits",
                Category = "Medical",
                Quantity = 0,
                MinimumThreshold = 5,
                Location = "Galle",
                Unit = "kits"
            });
        context.Volunteers.Add(
            new Volunteer
            {
                FullName = "Busy specialist",
                Skills = "medical",
                IsVerified = true,
                IsAvailable = false,
                Latitude = 6.9,
                Longitude = 79.8
            });
        await context.SaveChangesAsync();

        var result = await new ResourceMatchingService(context)
            .GetRecommendedResourcesAsync(request.Id);

        Assert.NotNull(result);
        Assert.Contains(result.Alternatives, alternative =>
            alternative.Type == "CrossSkilledVolunteer");
        Assert.Contains(result.Alternatives, alternative =>
            alternative.Type == "PartnerEscalation" &&
            alternative.InventoryItemId == "MED-EMPTY");
        Assert.DoesNotContain(result.RecommendedVolunteers,
            volunteer => volunteer.FullName == "Busy specialist");
    }

    [Fact]
    public async Task GetRecommendedResourcesAsync_DoesNotRecommendUnverifiedVolunteers()
    {
        await using var context = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>()
                .UseInMemoryDatabase($"ResourceMatchingUnverified-{Guid.NewGuid():N}")
                .Options);
        var request = new AssistanceRequest
        {
            Id = Guid.NewGuid(),
            Title = "Flood rescue",
            Description = "People need medical support",
            CrisisType = "Flood",
            Latitude = 6.9,
            Longitude = 79.8,
            Severity = CrisisSeverity.High
        };
        context.AssistanceRequests.Add(request);
        context.Volunteers.Add(new Volunteer
        {
            FullName = "Pending responder",
            Skills = "medical",
            IsAvailable = true,
            IsVerified = false,
            Latitude = 6.9,
            Longitude = 79.8
        });
        await context.SaveChangesAsync();

        var result = await new ResourceMatchingService(context)
            .GetRecommendedResourcesAsync(request.Id);

        Assert.NotNull(result);
        Assert.Empty(result.RecommendedVolunteers);
    }

    [Fact]
    public async Task GetRecommendedResourcesAsync_ExcludesFullSheltersAndRanksSuitabilityThenDistance()
    {
        await using var context = new ApplicationDbContext(
            new DbContextOptionsBuilder<ApplicationDbContext>()
                .UseInMemoryDatabase($"ResourceMatchingShelters-{Guid.NewGuid():N}")
                .Options);
        var request = new AssistanceRequest
        {
            Id = Guid.NewGuid(),
            Title = "Family shelter support",
            Description = "Families with children need wheelchair accessible medical shelter",
            CrisisType = "Flood",
            Latitude = 0,
            Longitude = 0,
            Severity = CrisisSeverity.High
        };
        var nearbyFamilyShelter = new Shelter
        {
            Name = "Nearby family shelter",
            Latitude = 0.001,
            Longitude = 0,
            TotalCapacity = 50,
            CurrentOccupancy = 5,
            IsFamilyFriendly = true
        };
        var nearbySuitableShelter = new Shelter
        {
            Name = "Nearby suitable shelter",
            Latitude = 0.02,
            Longitude = 0,
            TotalCapacity = 40,
            CurrentOccupancy = 10,
            IsWheelchairAccessible = true,
            HasMedicalSupport = true,
            IsFamilyFriendly = true
        };
        var distantSuitableShelter = new Shelter
        {
            Name = "Distant suitable shelter",
            Latitude = 0.2,
            Longitude = 0,
            TotalCapacity = 80,
            CurrentOccupancy = 20,
            IsWheelchairAccessible = true,
            HasMedicalSupport = true,
            IsFamilyFriendly = true
        };
        context.AssistanceRequests.Add(request);
        context.Shelters.AddRange(
            nearbyFamilyShelter,
            nearbySuitableShelter,
            distantSuitableShelter,
            new Shelter
            {
                Name = "Full shelter",
                Latitude = 0,
                Longitude = 0,
                TotalCapacity = 10,
                CurrentOccupancy = 10,
                IsWheelchairAccessible = true,
                HasMedicalSupport = true,
                IsFamilyFriendly = true
            },
            new Shelter
            {
                Name = "Inactive shelter",
                Latitude = 0,
                Longitude = 0,
                TotalCapacity = 10,
                CurrentOccupancy = 0,
                IsActive = false
            });
        await context.SaveChangesAsync();

        var result = await new ResourceMatchingService(context)
            .GetRecommendedResourcesAsync(request.Id);

        Assert.NotNull(result);
        Assert.Equal(
            ["Nearby suitable shelter", "Distant suitable shelter", "Nearby family shelter"],
            result.RecommendedShelters.Select(shelter => shelter.Name));
        Assert.Equal(100, result.RecommendedShelters[0].SuitabilityMatchScore);
        Assert.True(result.RecommendedShelters[0].DistanceKm < result.RecommendedShelters[1].DistanceKm);
        Assert.True(result.RecommendedShelters[0].SuitabilityMatchScore >
            result.RecommendedShelters[2].SuitabilityMatchScore);
        Assert.DoesNotContain(result.RecommendedShelters, shelter =>
            shelter.Name is "Full shelter" or "Inactive shelter");
    }
}
