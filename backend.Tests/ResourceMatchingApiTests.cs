using System.Net;
using System.Net.Http.Headers;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class ResourceMatchingApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task RecommendShelter_RecordsCoordinatorRecommendationWithoutReservingCapacity()
    {
        using var factory = new TestApiFactory();
        var requestId = Guid.NewGuid();
        var shelter = new Shelter
        {
            Name = "Open shelter",
            TotalCapacity = 25,
            CurrentOccupancy = 5
        };
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.AssistanceRequests.Add(new AssistanceRequest
            {
                Id = requestId,
                Title = "Shelter needed",
                Description = "Family needs shelter",
                CrisisType = "Flood"
            });
            context.Shelters.Add(shelter);
            await context.SaveChangesAsync();
        }

        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken("Coordinator"));
        var response = await client.PostAsync(
            $"/api/ResourceMatching/{requestId}/shelters/{shelter.Id}/recommend",
            content: null);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using var verifyScope = factory.Services.CreateAsyncScope();
        var verifyContext = verifyScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var savedShelter = await verifyContext.Shelters.SingleAsync();
        var auditLog = await verifyContext.AuditLogs.SingleAsync();
        Assert.Equal(5, savedShelter.CurrentOccupancy);
        Assert.Equal(requestId, auditLog.AssistanceRequestId);
        Assert.Equal("ShelterRecommended", auditLog.Action);
        Assert.Contains("Open shelter", auditLog.NewValue);
    }
}
