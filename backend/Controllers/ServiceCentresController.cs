using System.Security.Claims;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/servicecentres")]
public class ServiceCentresController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public ServiceCentresController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpGet]
    [AllowAnonymous]
    public async Task<ActionResult<IReadOnlyList<ServiceCentre>>> Get(
        [FromQuery] ServiceCentreType? centreType,
        [FromQuery] bool? isOpen,
        CancellationToken cancellationToken)
    {
        var query = _context.ServiceCentres.AsNoTracking().AsQueryable();
        if (centreType.HasValue)
        {
            query = query.Where(centre => centre.CentreType == centreType.Value);
        }
        if (isOpen.HasValue)
        {
            query = query.Where(centre => centre.IsOpen == isOpen.Value);
        }

        var centres = await query.OrderBy(centre => centre.Name).ToListAsync(cancellationToken);
        return Ok(centres);
    }

    [HttpPost]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<ServiceCentre>> Create(
        [FromBody] ServiceCentreRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Name) || string.IsNullOrWhiteSpace(request.Address))
        {
            return BadRequest("Name and address are required.");
        }
        var coordinateError = ValidateCoordinates(request.Latitude, request.Longitude);
        if (coordinateError is not null)
        {
            return BadRequest(coordinateError);
        }

        var centre = new ServiceCentre
        {
            Name = request.Name.Trim(),
            CentreType = request.CentreType,
            Address = request.Address.Trim(),
            Latitude = request.Latitude,
            Longitude = request.Longitude,
            OperatingHours = request.OperatingHours?.Trim() ?? string.Empty,
            ContactNumber = request.ContactNumber?.Trim() ?? string.Empty,
            IsOpen = request.IsOpen
        };

        _context.ServiceCentres.Add(centre);
        _context.AuditLogs.Add(CreateAuditLog(
            $"Service centre created: {centre.Name}",
            string.Empty,
            $"{centre.Id}; {centre.CentreType}; open: {centre.IsOpen}"));
        await _context.SaveChangesAsync(cancellationToken);

        return Created($"/api/servicecentres/{centre.Id}", centre);
    }

    [HttpPut("{id:guid}")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<ServiceCentre>> Update(
        Guid id,
        [FromBody] ServiceCentreRequest request,
        CancellationToken cancellationToken)
    {
        var centre = await _context.ServiceCentres.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (centre is null)
        {
            return NotFound();
        }
        if (string.IsNullOrWhiteSpace(request.Name) || string.IsNullOrWhiteSpace(request.Address))
        {
            return BadRequest("Name and address are required.");
        }
        var coordinateError = ValidateCoordinates(request.Latitude, request.Longitude);
        if (coordinateError is not null)
        {
            return BadRequest(coordinateError);
        }

        var oldValue = $"{centre.Name}; {centre.CentreType}; open: {centre.IsOpen}";
        centre.Name = request.Name.Trim();
        centre.CentreType = request.CentreType;
        centre.Address = request.Address.Trim();
        centre.Latitude = request.Latitude;
        centre.Longitude = request.Longitude;
        centre.OperatingHours = request.OperatingHours?.Trim() ?? string.Empty;
        centre.ContactNumber = request.ContactNumber?.Trim() ?? string.Empty;
        centre.IsOpen = request.IsOpen;

        _context.AuditLogs.Add(CreateAuditLog(
            $"Service centre updated: {centre.Name}",
            oldValue,
            $"{centre.Name}; {centre.CentreType}; open: {centre.IsOpen}"));
        await _context.SaveChangesAsync(cancellationToken);

        return Ok(centre);
    }

    private static string? ValidateCoordinates(double latitude, double longitude)
    {
        if (!double.IsFinite(latitude) || latitude < -90 || latitude > 90)
        {
            return "Latitude must be a finite number between -90 and 90.";
        }

        if (!double.IsFinite(longitude) || longitude < -180 || longitude > 180)
        {
            return "Longitude must be a finite number between -180 and 180.";
        }

        return null;
    }

    private AuditLog CreateAuditLog(string action, string oldValue, string newValue) =>
        new()
        {
            AssistanceRequestId = Guid.Empty,
            Action = action,
            OldValue = oldValue,
            NewValue = newValue,
            UserEmail = User.FindFirstValue(ClaimTypes.Email)
                ?? User.FindFirstValue("email")
                ?? User.Identity?.Name
                ?? string.Empty,
            Timestamp = DateTime.UtcNow
        };
}

public record ServiceCentreRequest(
    string Name,
    ServiceCentreType CentreType,
    string Address,
    double Latitude,
    double Longitude,
    string? OperatingHours,
    string? ContactNumber,
    bool IsOpen);
