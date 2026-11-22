using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class ShelterApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task CreateAndUpdateShelter_RejectInvalidCapacity()
    {
        using var factory = new TestApiFactory();
        using var client = CreateAuthenticatedClient(factory, "Coordinator");

        var invalidCreate = await client.PostAsJsonAsync("/api/shelters", new
        {
            name = "Invalid Shelter",
            latitude = 6.9,
            longitude = 79.8,
            totalCapacity = 10,
            currentOccupancy = 11,
            contactNumber = "555-0100"
        });
        Assert.Equal(HttpStatusCode.Conflict, invalidCreate.StatusCode);

        var zeroCapacity = await client.PostAsJsonAsync("/api/shelters", new
        {
            name = "Zero Shelter",
            latitude = 6.9,
            longitude = 79.8,
            totalCapacity = 0,
            currentOccupancy = 0,
            contactNumber = "555-0100"
        });
        Assert.Equal(HttpStatusCode.BadRequest, zeroCapacity.StatusCode);

        var create = await client.PostAsJsonAsync("/api/shelters", new
        {
            name = "Central Shelter",
            latitude = 6.9,
            longitude = 79.8,
            totalCapacity = 20,
            currentOccupancy = 5,
            contactNumber = "555-0101",
            isWheelchairAccessible = true,
            hasMedicalSupport = true,
            isFamilyFriendly = true,
            serviceAvailability = "Open 24/7"
        });
        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
        var shelter = await create.Content.ReadFromJsonAsync<ShelterTestResponse>();
        Assert.NotNull(shelter);

        var invalidUpdate = await client.PutAsJsonAsync($"/api/shelters/{shelter!.Id}", new
        {
            id = shelter.Id,
            name = shelter.Name,
            latitude = shelter.Latitude,
            longitude = shelter.Longitude,
            totalCapacity = 10,
            currentOccupancy = 11,
            contactNumber = shelter.ContactNumber,
            facilities = shelter.Facilities,
            isWheelchairAccessible = true,
            hasMedicalSupport = true,
            isFamilyFriendly = true,
            serviceAvailability = "Open 24/7",
            isActive = true,
            managerId = shelter.ManagerId
        });
        Assert.Equal(HttpStatusCode.Conflict, invalidUpdate.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task AllocateHousehold_BlocksOverAllocationAndIncrementsOccupancy()
    {
        using var factory = new TestApiFactory();
        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");

        var create = await coordinatorClient.PostAsJsonAsync("/api/shelters", new
        {
            name = "Allocation Shelter",
            latitude = 6.9,
            longitude = 79.8,
            totalCapacity = 8,
            currentOccupancy = 6,
            contactNumber = "555-0111",
            isWheelchairAccessible = true,
            hasMedicalSupport = true
        });
        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
        var shelter = await create.Content.ReadFromJsonAsync<ShelterTestResponse>();
        Assert.NotNull(shelter);

        var overAllocation = await coordinatorClient.PostAsJsonAsync(
            $"/api/shelters/{shelter!.Id}/allocate",
            new
            {
                householdName = "Large Household",
                peopleCount = 3,
                requiresWheelchair = false,
                requiresMedical = false
            });
        Assert.Equal(HttpStatusCode.Conflict, overAllocation.StatusCode);

        var validAllocation = await coordinatorClient.PostAsJsonAsync(
            $"/api/shelters/{shelter.Id}/allocate",
            new
            {
                householdName = "Patel Household",
                peopleCount = 2,
                requiresWheelchair = true,
                requiresMedical = true
            });
        Assert.Equal(HttpStatusCode.OK, validAllocation.StatusCode);

        var allocations = await coordinatorClient.GetFromJsonAsync<List<ShelterAllocationTestResponse>>(
            $"/api/shelters/{shelter.Id}/allocations");
        Assert.NotNull(allocations);
        Assert.Contains(allocations!, allocation =>
            allocation.HouseholdName == "Patel Household" && allocation.PeopleCount == 2);

        var updatedShelter = await coordinatorClient.GetFromJsonAsync<ShelterTestResponse>(
            $"/api/shelters/{shelter.Id}");
        Assert.Equal(8, updatedShelter!.CurrentOccupancy);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ShelterManagerSupplyRequest_AndCoordinatorApproval_WorkWithRbac()
    {
        using var factory = new TestApiFactory();
        using var managerClient = CreateAuthenticatedClient(factory, "ShelterManager");

        var managerCreate = await managerClient.PostAsJsonAsync("/api/shelters", new
        {
            name = "Manager Shelter",
            latitude = 6.9,
            longitude = 79.8,
            totalCapacity = 30,
            currentOccupancy = 0,
            contactNumber = "555-0121"
        });
        Assert.Equal(HttpStatusCode.Created, managerCreate.StatusCode);
        var shelter = await managerCreate.Content.ReadFromJsonAsync<ShelterTestResponse>();
        Assert.NotNull(shelter);

        var supplyResponse = await managerClient.PostAsJsonAsync(
            $"/api/shelters/{shelter!.Id}/supply-requests",
            new
            {
                resourceCategory = "Clean Water",
                quantityNeeded = 50,
                urgency = "High",
                notes = "For 50 residents"
            });
        Assert.Equal(HttpStatusCode.Created, supplyResponse.StatusCode);
        var supplyRequest = await supplyResponse.Content.ReadFromJsonAsync<ShelterSupplyRequestTestResponse>();
        Assert.NotNull(supplyRequest);

        using var citizenClient = CreateAuthenticatedClient(factory, "Citizen");
        Assert.Equal(HttpStatusCode.Forbidden,
            (await citizenClient.PostAsJsonAsync(
                $"/api/shelters/{shelter.Id}/supply-requests",
                new { resourceCategory = "Blankets", quantityNeeded = 10 })).StatusCode);

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var approval = await coordinatorClient.PutAsJsonAsync(
            $"/api/shelters/supply-requests/{supplyRequest!.Id}/status",
            new { status = "Approved" });
        Assert.Equal(HttpStatusCode.OK, approval.StatusCode);

        var fulfillment = await coordinatorClient.PutAsJsonAsync(
            $"/api/shelters/supply-requests/{supplyRequest.Id}/status",
            new { status = "Fulfilled" });
        Assert.Equal(HttpStatusCode.OK, fulfillment.StatusCode);
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role));
        return client;
    }

    private sealed class ShelterTestResponse
    {
        public int Id { get; set; }
        public string Name { get; set; } = string.Empty;
        public double Latitude { get; set; }
        public double Longitude { get; set; }
        public int TotalCapacity { get; set; }
        public int CurrentOccupancy { get; set; }
        public string ContactNumber { get; set; } = string.Empty;
        public string? Facilities { get; set; }
        public string? ManagerId { get; set; }
    }

    private sealed class ShelterAllocationTestResponse
    {
        public int Id { get; set; }
        public string HouseholdName { get; set; } = string.Empty;
        public int PeopleCount { get; set; }
    }

    private sealed class ShelterSupplyRequestTestResponse
    {
        public int Id { get; set; }
        public string Status { get; set; } = string.Empty;
    }
}
