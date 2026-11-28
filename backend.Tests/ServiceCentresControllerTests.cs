using HumanitarianPlatform.API.Controllers;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class ServiceCentresControllerTests
{
    public static TheoryData<double, double, string> InvalidCoordinates => new()
    {
        { 90.01, 80, "Latitude" },
        { -90.01, 80, "Latitude" },
        { 7, 180.01, "Longitude" },
        { 7, -180.01, "Longitude" },
        { double.NaN, 80, "Latitude" },
        { double.PositiveInfinity, 80, "Latitude" },
        { 7, double.NegativeInfinity, "Longitude" }
    };

    [Theory]
    [MemberData(nameof(InvalidCoordinates))]
    public async Task Create_RejectsInvalidCoordinates(double latitude, double longitude, string coordinateName)
    {
        await using var context = CreateContext();
        var controller = CreateController(context);

        var result = await controller.Create(CreateRequest(latitude, longitude), CancellationToken.None);

        var badRequest = Assert.IsType<BadRequestObjectResult>(result.Result);
        Assert.Equal(
            coordinateName == "Latitude"
                ? "Latitude must be a finite number between -90 and 90."
                : "Longitude must be a finite number between -180 and 180.",
            badRequest.Value);
        Assert.Empty(await context.ServiceCentres.ToListAsync());
    }

    [Theory]
    [MemberData(nameof(InvalidCoordinates))]
    public async Task Update_RejectsInvalidCoordinates(double latitude, double longitude, string coordinateName)
    {
        await using var context = CreateContext();
        var centre = new ServiceCentre
        {
            Name = "Existing centre",
            Address = "Main Street",
            Latitude = 7,
            Longitude = 80
        };
        context.ServiceCentres.Add(centre);
        await context.SaveChangesAsync();
        var controller = CreateController(context);

        var result = await controller.Update(
            centre.Id,
            CreateRequest(latitude, longitude),
            CancellationToken.None);

        var badRequest = Assert.IsType<BadRequestObjectResult>(result.Result);
        Assert.Equal(
            coordinateName == "Latitude"
                ? "Latitude must be a finite number between -90 and 90."
                : "Longitude must be a finite number between -180 and 180.",
            badRequest.Value);
        var unchangedCentre = await context.ServiceCentres.SingleAsync();
        Assert.Equal(7, unchangedCentre.Latitude);
        Assert.Equal(80, unchangedCentre.Longitude);
    }

    [Fact]
    public async Task CreateAndUpdate_AcceptCoordinatesAtGeographicBounds()
    {
        await using var context = CreateContext();
        var controller = CreateController(context);

        var createResult = await controller.Create(
            CreateRequest(-90, 180),
            CancellationToken.None);

        var created = Assert.IsType<CreatedResult>(createResult.Result);
        var centre = Assert.IsType<ServiceCentre>(created.Value);
        Assert.Equal(-90, centre.Latitude);
        Assert.Equal(180, centre.Longitude);

        var updateResult = await controller.Update(
            centre.Id,
            CreateRequest(90, -180),
            CancellationToken.None);

        var updated = Assert.IsType<OkObjectResult>(updateResult.Result);
        var updatedCentre = Assert.IsType<ServiceCentre>(updated.Value);
        Assert.Equal(90, updatedCentre.Latitude);
        Assert.Equal(-180, updatedCentre.Longitude);
    }

    private static ApplicationDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"ServiceCentres-{Guid.NewGuid():N}")
            .Options);

    private static ServiceCentresController CreateController(ApplicationDbContext context) =>
        new(context)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext()
            }
        };

    private static ServiceCentreRequest CreateRequest(double latitude, double longitude) =>
        new(
            "Test centre",
            ServiceCentreType.MedicalClinic,
            "Main Street",
            latitude,
            longitude,
            null,
            null,
            true);
}
