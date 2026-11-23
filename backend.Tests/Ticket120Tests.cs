using System.Net;
using System.Net.Http.Json;
using HumanitarianPlatform.API.Controllers;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class Ticket120Tests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task ProtectedEndpoints_Return429AfterFixedWindowLimit()
    {
        await using var factory = new TestApiFactory();
        factory.WithWebHostBuilder(builder => builder.ConfigureAppConfiguration(
            (context, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["RateLimiting:PermitLimit"] = "2",
                    ["RateLimiting:WindowSeconds"] = "60"
                })));
        using var client = factory.CreateClient();

        for (var i = 0; i < 10; i++)
        {
            Assert.Equal(HttpStatusCode.BadRequest,
                (await client.PostAsJsonAsync("/api/ai/support", new { message = "", language = "en" })).StatusCode);
        }
        Assert.Equal(HttpStatusCode.TooManyRequests,
            (await client.PostAsJsonAsync("/api/ai/support", new { message = "", language = "en" })).StatusCode);
    }

    [Fact]
    [Trait("Category", "Unit")]
    public async Task InventoryAllocation_SaveFailure_RollsBackAllocationAndLedger()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var seedOptions = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseSqlite(connection)
            .Options;
        await using (var seedContext = new ApplicationDbContext(seedOptions))
        {
            await seedContext.Database.EnsureCreatedAsync();
            seedContext.InventoryItems.Add(new InventoryItem
            {
                Id = "INV-ROLLBACK",
                Name = "Water",
                Category = "Supplies",
                Quantity = 20,
                AllocatedQuantity = 0,
                MinimumThreshold = 5,
                Status = "In Stock",
                Unit = "kits",
                Location = "Central"
            });
            await seedContext.SaveChangesAsync();
        }

        var failingOptions = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseSqlite(connection)
            .AddInterceptors(new ThrowingSaveChangesInterceptor())
            .Options;
        await using var context = new ApplicationDbContext(failingOptions);

        var controller = new InventoryController(context);
        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext()
        };

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            controller.Allocate(
                "INV-ROLLBACK",
                new QuantityRequest { Quantity = 3 },
                CancellationToken.None));

        context.ChangeTracker.Clear();
        var item = await context.InventoryItems.SingleAsync();
        Assert.Equal(0, item.AllocatedQuantity);
        Assert.Empty(await context.ResourceTransactions.ToListAsync());
        Assert.Empty(await context.AuditLogs.ToListAsync());
    }

    private sealed class ThrowingSaveChangesInterceptor : SaveChangesInterceptor
    {
        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("Forced save failure.");
    }
}
