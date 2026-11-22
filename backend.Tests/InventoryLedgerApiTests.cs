using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class InventoryLedgerApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task NegativeCreateAndUpdateQuantities_ReturnBadRequest()
    {
        using var factory = new TestApiFactory();
        using var client = CreateAuthenticatedClient(factory, "Coordinator");

        var createResponse = await client.PostAsJsonAsync("/api/Inventory", new
        {
            name = "Negative stock",
            category = "Food",
            quantity = -1,
            minimumThreshold = 0,
            status = "Depleted",
            location = "Colombo",
            unit = "packs"
        });
        Assert.Equal(HttpStatusCode.BadRequest, createResponse.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        context.InventoryItems.Add(new InventoryItem
        {
            Id = "INV-NEG",
            Name = "Existing",
            Category = "Water",
            Quantity = 10,
            MinimumThreshold = 2,
            Unit = "litres",
            Location = "Galle",
            Status = "In Stock"
        });
        await context.SaveChangesAsync();

        var updateResponse = await client.PutAsJsonAsync("/api/Inventory/INV-NEG", new
        {
            name = "Existing",
            category = "Water",
            quantity = 5,
            allocatedQuantity = 0,
            minimumThreshold = -1,
            status = "In Stock",
            location = "Galle",
            unit = "litres"
        });
        Assert.Equal(HttpStatusCode.BadRequest, updateResponse.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task OverAllocationAndDoubleVehicleDispatch_ReturnConflict()
    {
        using var factory = new TestApiFactory();
        using var client = CreateAuthenticatedClient(factory, "Coordinator");

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.InventoryItems.AddRange(
                new InventoryItem
                {
                    Id = "INV-STOCK",
                    Name = "Blankets",
                    Category = "Shelter Supplies",
                    Quantity = 5,
                    MinimumThreshold = 1,
                    Unit = "packs",
                    Location = "Kandy",
                    Status = "In Stock"
                },
                new InventoryItem
                {
                    Id = "INV-VEHICLE",
                    Name = "Ambulance",
                    Category = "Vehicles",
                    Quantity = 1,
                    MinimumThreshold = 0,
                    Unit = "vehicles",
                    Location = "Galle",
                    Status = "In Stock"
                });
            await context.SaveChangesAsync();
        }

        var overAllocate = await client.PostAsJsonAsync("/api/Inventory/INV-STOCK/allocate", new { quantity = 6 });
        Assert.Equal(HttpStatusCode.Conflict, overAllocate.StatusCode);

        Assert.Equal(HttpStatusCode.OK,
            (await client.PostAsJsonAsync("/api/Inventory/INV-VEHICLE/allocate", new { quantity = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await client.PostAsJsonAsync("/api/Inventory/INV-VEHICLE/dispatch", new { quantity = 1 })).StatusCode);
        var secondDispatch = await client.PostAsJsonAsync("/api/Inventory/INV-VEHICLE/dispatch", new { quantity = 1 });
        Assert.Equal(HttpStatusCode.Conflict, secondDispatch.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task AllocationAndReplenishment_PersistResourceTransactions()
    {
        using var factory = new TestApiFactory();
        using var client = CreateAuthenticatedClient(factory, "ShelterManager");

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.InventoryItems.Add(new InventoryItem
            {
                Id = "INV-FOOD",
                Name = "Rice",
                Category = "Food",
                Quantity = 20,
                MinimumThreshold = 5,
                Unit = "packs",
                Location = "Colombo",
                Status = "In Stock"
            });
            await context.SaveChangesAsync();
        }

        Assert.Equal(HttpStatusCode.OK,
            (await client.PostAsJsonAsync("/api/Inventory/INV-FOOD/allocate", new { quantity = 4 })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await client.PostAsJsonAsync("/api/Inventory/INV-FOOD/replenish", new { quantity = 10 })).StatusCode);

        await using var verifyScope = factory.Services.CreateAsyncScope();
        var verifyContext = verifyScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var item = await verifyContext.InventoryItems.FindAsync("INV-FOOD");
        Assert.NotNull(item);
        Assert.Equal(30, item!.Quantity);
        Assert.Equal(26, item.Available);

        var transactions = verifyContext.ResourceTransactions
            .Where(transaction => transaction.InventoryItemId == "INV-FOOD")
            .ToList();
        Assert.Contains(transactions, transaction =>
            transaction.TransactionType == ResourceTransactionType.Allocated &&
            transaction.QuantityChanged == 4);
        Assert.Contains(transactions, transaction =>
            transaction.TransactionType == ResourceTransactionType.Replenished &&
            transaction.QuantityChanged == 10);
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role));
        return client;
    }
}
