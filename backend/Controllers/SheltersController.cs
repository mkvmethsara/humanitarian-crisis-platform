using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Hubs;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize]
public class SheltersController : ControllerBase
{
    private readonly ApplicationDbContext _context;
    private readonly UserManager<User> _userManager;
    private readonly IHubContext<CrisisHub> _hubContext;
    private readonly INotificationDispatcher _notificationDispatcher;

    public SheltersController(
        ApplicationDbContext context,
        UserManager<User> userManager,
        IHubContext<CrisisHub> hubContext,
        INotificationDispatcher notificationDispatcher)
    {
        _context = context;
        _userManager = userManager;
        _hubContext = hubContext;
        _notificationDispatcher = notificationDispatcher;
    }

    [HttpGet("my-shelter")]
    [Authorize]
    public async Task<ActionResult<Shelter>> GetMyShelter()
    {
        var userId =
            User.FindFirstValue(ClaimTypes.NameIdentifier) ??
            User.FindFirstValue(JwtRegisteredClaimNames.Sub);

        if (string.IsNullOrWhiteSpace(userId))
        {
            return Unauthorized("The authenticated user ID is missing from the token.");
        }

        var shelter = await _context.Shelters
            .AsNoTracking()
            .FirstOrDefaultAsync(candidate => candidate.ManagerId == userId);

        if (shelter == null)
        {
            return NotFound();
        }

        return shelter;
    }

    [HttpGet]
    [AllowAnonymous]
    public async Task<ActionResult<IEnumerable<Shelter>>> GetShelters()
    {
        return await _context.Shelters
            .AsNoTracking()
            .ToListAsync();
    }

    [HttpGet("{id:int}")]
    public async Task<ActionResult<Shelter>> GetShelterById(int id)
    {
        var shelter = await _context.Shelters
            .AsNoTracking()
            .FirstOrDefaultAsync(shelter => shelter.Id == id);

        if (shelter == null)
        {
            return NotFound();
        }

        return shelter;
    }

    [HttpPost]
    [Authorize(Roles = "Coordinator, ShelterManager")]
    public async Task<ActionResult<Shelter>> CreateShelter(CreateShelterRequest request)
    {
        if (request.TotalCapacity <= 0)
        {
            return BadRequest("Total capacity must be greater than zero.");
        }
        if (request.CurrentOccupancy < 0)
        {
            return BadRequest("Current occupancy cannot be negative.");
        }
        if (request.CurrentOccupancy > request.TotalCapacity)
        {
            return Conflict("Current occupancy cannot exceed total capacity.");
        }

        string? managerId = null;
        if (!string.IsNullOrWhiteSpace(request.ManagerEmail))
        {
            var manager = await _userManager.FindByEmailAsync(request.ManagerEmail.Trim());
            if (manager == null || manager.Role != UserRole.ShelterManager)
            {
                return BadRequest("Manager email must belong to an existing ShelterManager.");
            }

            managerId = manager.Id.ToString();
        }

        var shelter = new Shelter
        {
            Name = request.Name,
            Latitude = request.Latitude,
            Longitude = request.Longitude,
            TotalCapacity = request.TotalCapacity,
            CurrentOccupancy = request.CurrentOccupancy,
            ContactNumber = request.ContactNumber,
            ManagerId = managerId,
            Facilities = request.Facilities?.Trim(),
            IsWheelchairAccessible = request.IsWheelchairAccessible,
            HasMedicalSupport = request.HasMedicalSupport,
            IsFamilyFriendly = request.IsFamilyFriendly,
            ServiceAvailability = NormalizeServiceAvailability(request.ServiceAvailability),
            IsActive = true
        };

        _context.Shelters.Add(shelter);
        await _context.SaveChangesAsync();

        return CreatedAtAction(nameof(GetShelterById), new { id = shelter.Id }, shelter);
    }

    [HttpPut("{id:int}")]
    [Authorize(Roles = "Coordinator, ShelterManager")]
    public async Task<IActionResult> UpdateShelter(int id, Shelter shelter)
    {
        if (id != shelter.Id)
        {
            return BadRequest("The route id must match the shelter id.");
        }

        var existingShelter = await _context.Shelters.FindAsync(id);
        if (existingShelter == null)
        {
            return NotFound();
        }
        if (shelter.TotalCapacity <= 0)
        {
            return BadRequest("Total capacity must be greater than zero.");
        }
        if (shelter.CurrentOccupancy < 0)
        {
            return BadRequest("Current occupancy cannot be negative.");
        }
        if (shelter.CurrentOccupancy > shelter.TotalCapacity)
        {
            return Conflict("Current occupancy cannot exceed total capacity.");
        }

        existingShelter.Name = shelter.Name;
        existingShelter.Latitude = shelter.Latitude;
        existingShelter.Longitude = shelter.Longitude;
        existingShelter.TotalCapacity = shelter.TotalCapacity;
        existingShelter.CurrentOccupancy = shelter.CurrentOccupancy;
        existingShelter.ContactNumber = shelter.ContactNumber;
        existingShelter.ManagerId = shelter.ManagerId;
        existingShelter.Facilities = shelter.Facilities?.Trim();
        existingShelter.IsWheelchairAccessible = shelter.IsWheelchairAccessible;
        existingShelter.HasMedicalSupport = shelter.HasMedicalSupport;
        existingShelter.IsFamilyFriendly = shelter.IsFamilyFriendly;
        existingShelter.ServiceAvailability = NormalizeServiceAvailability(shelter.ServiceAvailability);
        existingShelter.IsActive = shelter.IsActive;

        await _context.SaveChangesAsync();
        await _hubContext.Clients.All.SendAsync("ReceiveEmergencyUpdate", "ShelterUpdated");
        await NotifyShelterUsersAsync(
            existingShelter,
            "ShelterUpdate",
            $"Capacity: {existingShelter.CurrentOccupancy}/{existingShelter.TotalCapacity}. " +
            $"Status: {(existingShelter.IsActive ? "Active" : "Inactive")}.",
            includeAllAllocatedHouseholds: true);

        return NoContent();
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = "Coordinator, ShelterManager")]
    public async Task<IActionResult> DeleteShelter(int id)
    {
        var shelter = await _context.Shelters.FindAsync(id);
        if (shelter == null)
        {
            return NotFound();
        }

        _context.Shelters.Remove(shelter);
        await _context.SaveChangesAsync();

        return NoContent();
    }

    [HttpPut("{id:int}/deactivate")]
    [Authorize(Roles = "Coordinator, ShelterManager")]
    public async Task<ActionResult<Shelter>> ToggleShelterActive(int id)
    {
        var shelter = await _context.Shelters.FindAsync(id);
        if (shelter == null)
        {
            return NotFound();
        }

        shelter.IsActive = !shelter.IsActive;
        await _context.SaveChangesAsync();
        await _hubContext.Clients.All.SendAsync("ReceiveEmergencyUpdate", "ShelterStatusUpdated");
        await NotifyShelterUsersAsync(
            shelter,
            "ShelterUpdate",
            $"Shelter is now {(shelter.IsActive ? "active" : "inactive")}.",
            includeAllAllocatedHouseholds: true);
        return Ok(shelter);
    }

    [HttpPost("{id:int}/allocate")]
    [Authorize(Roles = "Coordinator,ShelterManager")]
    public async Task<ActionResult<ShelterAllocation>> AllocateHousehold(
        int id,
        AllocateShelterHouseholdRequest request,
        CancellationToken cancellationToken)
    {
        if (request.PeopleCount <= 0)
        {
            return BadRequest("People count must be greater than zero.");
        }
        if (string.IsNullOrWhiteSpace(request.HouseholdName))
        {
            return BadRequest("Household name is required.");
        }

        if (_context.Database.IsRelational())
        {
            var strategy = _context.Database.CreateExecutionStrategy();
            return await strategy.ExecuteAsync<ActionResult<ShelterAllocation>>(async () =>
            {
                await using var relationalTransaction =
                    await _context.Database.BeginTransactionAsync(cancellationToken);
                try
                {
                    var result = await AllocateHouseholdInTransactionAsync(
                        id, request, cancellationToken, relationalTransaction);
                    if (result.Result is not OkObjectResult)
                    {
                        await relationalTransaction.RollbackAsync(cancellationToken);
                    }
                    return result;
                }
                catch
                {
                    await relationalTransaction.RollbackAsync(cancellationToken);
                    throw;
                }
            });
        }

        return await AllocateHouseholdInTransactionAsync(id, request, cancellationToken, null);
    }

    private async Task<ActionResult<ShelterAllocation>> AllocateHouseholdInTransactionAsync(
        int id,
        AllocateShelterHouseholdRequest request,
        CancellationToken cancellationToken,
        Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction? transaction)
    {
        var shelter = await _context.Shelters.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
            if (shelter == null)
            {
                return NotFound();
            }
            if (!shelter.IsActive)
            {
                return Conflict("The shelter is inactive and cannot accept allocations.");
            }
            if (request.RequiresWheelchair && !shelter.IsWheelchairAccessible)
            {
                return Conflict("This shelter is not wheelchair accessible.");
            }
            if (request.RequiresMedical && !shelter.HasMedicalSupport)
            {
                return Conflict("This shelter does not provide medical support.");
            }
            if (shelter.CurrentOccupancy + request.PeopleCount > shelter.TotalCapacity)
            {
                return Conflict("Household allocation would exceed the shelter's total capacity.");
            }

            if (request.AssistanceRequestId.HasValue)
            {
                var assistanceRequestExists = await _context.AssistanceRequests
                    .AnyAsync(item => item.Id == request.AssistanceRequestId.Value, cancellationToken);
                if (!assistanceRequestExists)
                {
                    return BadRequest("The linked assistance request was not found.");
                }
            }

            var allocatedBy = User.FindFirstValue(ClaimTypes.Email)
                ?? User.FindFirstValue(JwtRegisteredClaimNames.Email)
                ?? User.Identity?.Name
                ?? string.Empty;

            var allocation = new ShelterAllocation
            {
                ShelterId = shelter.Id,
                AssistanceRequestId = request.AssistanceRequestId,
                HouseholdName = request.HouseholdName.Trim(),
                PeopleCount = request.PeopleCount,
                SpecialNeeds = string.Join(", ",
                    new[]
                    {
                        request.RequiresWheelchair ? "Wheelchair" : null,
                        request.RequiresMedical ? "Medical" : null
                    }.Where(value => value is not null)),
                AllocatedBy = allocatedBy
            };

            shelter.CurrentOccupancy += request.PeopleCount;
            _context.ShelterAllocations.Add(allocation);
            _context.AuditLogs.Add(new AuditLog
            {
                AssistanceRequestId = request.AssistanceRequestId ?? Guid.Empty,
                Action = "ShelterHouseholdAllocated",
                OldValue = (shelter.CurrentOccupancy - request.PeopleCount).ToString(),
                NewValue = shelter.CurrentOccupancy.ToString(),
                UserEmail = allocatedBy,
                Timestamp = DateTime.UtcNow
            });

            await _context.SaveChangesAsync(cancellationToken);
            if (transaction is not null)
            {
                await transaction.CommitAsync(cancellationToken);
            }
            Guid? householdUserId = null;
            Guid? assistanceRequestId = request.AssistanceRequestId;
            if (request.AssistanceRequestId.HasValue)
            {
                householdUserId = await _context.AssistanceRequests
                    .Where(item => item.Id == request.AssistanceRequestId.Value)
                    .Select(item => item.RequesterId)
                    .FirstOrDefaultAsync(cancellationToken);
            }
            await NotifyShelterUsersAsync(
                shelter,
                "ShelterAllocation",
                $"{allocation.HouseholdName} ({allocation.PeopleCount} people) has been allocated shelter.",
                householdUserId,
                cancellationToken,
                assistanceRequestId: assistanceRequestId);
            await _hubContext.Clients.All.SendAsync("ReceiveEmergencyUpdate", "ShelterAllocationUpdated");
            return Ok(allocation);
    }

    [HttpPost("{id:int}/checkout/{allocationId:int}")]
    [Authorize(Roles = "Coordinator,ShelterManager")]
    public async Task<ActionResult<ShelterAllocation>> CheckoutAllocation(
        int id,
        int allocationId,
        CancellationToken cancellationToken)
    {
        var strategy = _context.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync<ActionResult<ShelterAllocation>>(async () =>
        {
            await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
            try
            {
            var shelter = await _context.Shelters.FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
            var allocation = await _context.ShelterAllocations
                .FirstOrDefaultAsync(item => item.Id == allocationId && item.ShelterId == id && item.CheckedOutAt == null,
                    cancellationToken);

            if (shelter == null)
            {
                return NotFound();
            }
            if (allocation == null)
            {
                return NotFound("Active allocation was not found.");
            }

            shelter.CurrentOccupancy = Math.Max(0, shelter.CurrentOccupancy - allocation.PeopleCount);
            allocation.CheckedOutAt = DateTime.UtcNow;

            var allocatedBy = User.FindFirstValue(ClaimTypes.Email)
                ?? User.FindFirstValue(JwtRegisteredClaimNames.Email)
                ?? User.Identity?.Name
                ?? string.Empty;
            _context.AuditLogs.Add(new AuditLog
            {
                AssistanceRequestId = allocation.AssistanceRequestId ?? Guid.Empty,
                Action = "ShelterHouseholdCheckedOut",
                OldValue = (shelter.CurrentOccupancy + allocation.PeopleCount).ToString(),
                NewValue = shelter.CurrentOccupancy.ToString(),
                UserEmail = allocatedBy,
                Timestamp = DateTime.UtcNow
            });

            await _context.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            await NotifyShelterUsersAsync(
                shelter,
                "ShelterUpdate",
                $"{allocation.HouseholdName} has checked out. Capacity: " +
                $"{shelter.CurrentOccupancy}/{shelter.TotalCapacity}.",
                cancellationToken: cancellationToken);
            await _hubContext.Clients.All.SendAsync("ReceiveEmergencyUpdate", "ShelterAllocationUpdated");
            return Ok(allocation);
            }
            catch
            {
                await transaction.RollbackAsync(cancellationToken);
                throw;
            }
        });
    }

    [HttpGet("{id:int}/allocations")]
    [Authorize(Roles = "Coordinator,ShelterManager")]
    public async Task<ActionResult<IEnumerable<ShelterAllocation>>> GetAllocations(int id)
    {
        var shelter = await _context.Shelters.AsNoTracking().FirstOrDefaultAsync(item => item.Id == id);
        if (shelter == null)
        {
            return NotFound();
        }

        var allocations = await _context.ShelterAllocations
            .AsNoTracking()
            .Where(item => item.ShelterId == id)
            .OrderByDescending(item => item.AllocatedAt)
            .ToListAsync();
        return Ok(allocations);
    }

    [HttpPost("{id:int}/supply-requests")]
    [Authorize(Roles = "ShelterManager,Coordinator")]
    public async Task<ActionResult<ShelterSupplyRequest>> CreateSupplyRequest(
        int id,
        CreateShelterSupplyRequestDto request,
        CancellationToken cancellationToken)
    {
        if (request.QuantityNeeded <= 0)
        {
            return BadRequest("Quantity needed must be greater than zero.");
        }
        if (string.IsNullOrWhiteSpace(request.ResourceCategory))
        {
            return BadRequest("Resource category is required.");
        }

        var shelter = await _context.Shelters.AsNoTracking().FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (shelter == null)
        {
            return NotFound();
        }

        var requestedBy = User.FindFirstValue(ClaimTypes.Email)
            ?? User.FindFirstValue(JwtRegisteredClaimNames.Email)
            ?? User.Identity?.Name
            ?? string.Empty;
        var supplyRequest = new ShelterSupplyRequest
        {
            ShelterId = id,
            ResourceCategory = request.ResourceCategory.Trim(),
            QuantityNeeded = request.QuantityNeeded,
            Urgency = NormalizeUrgency(request.Urgency),
            Notes = request.Notes?.Trim() ?? string.Empty,
            Status = "Pending",
            RequestedBy = requestedBy
        };
        _context.ShelterSupplyRequests.Add(supplyRequest);
        await _context.SaveChangesAsync(cancellationToken);
        return CreatedAtAction(nameof(GetSupplyRequests), new { }, supplyRequest);
    }

    [HttpGet("supply-requests")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<IEnumerable<ShelterSupplyRequest>>> GetSupplyRequests(
        CancellationToken cancellationToken)
    {
        return Ok(await _context.ShelterSupplyRequests
            .AsNoTracking()
            .OrderByDescending(request => request.CreatedAt)
            .ToListAsync(cancellationToken));
    }

    [HttpGet("{id:int}/supply-requests")]
    [Authorize(Roles = "ShelterManager,Coordinator")]
    public async Task<ActionResult<IEnumerable<ShelterSupplyRequest>>> GetShelterSupplyRequests(
        int id,
        CancellationToken cancellationToken)
    {
        return Ok(await _context.ShelterSupplyRequests
            .AsNoTracking()
            .Where(request => request.ShelterId == id)
            .OrderByDescending(request => request.CreatedAt)
            .ToListAsync(cancellationToken));
    }

    [HttpPut("supply-requests/{requestId:int}/status")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<ShelterSupplyRequest>> UpdateSupplyRequestStatus(
        int requestId,
        UpdateShelterSupplyRequestStatusDto request,
        CancellationToken cancellationToken)
    {
        var validStatuses = new[] { "Pending", "Approved", "Fulfilled" };
        if (!validStatuses.Contains(request.Status, StringComparer.OrdinalIgnoreCase))
        {
            return BadRequest("Status must be Pending, Approved, or Fulfilled.");
        }

        var supplyRequest = await _context.ShelterSupplyRequests.FindAsync(
            new object[] { requestId }, cancellationToken);
        if (supplyRequest == null)
        {
            return NotFound();
        }

        supplyRequest.Status = NormalizeStatus(request.Status);
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(supplyRequest);
    }

    private async Task NotifyShelterUsersAsync(
        Shelter shelter,
        string eventType,
        string details,
        Guid? householdUserId = null,
        CancellationToken cancellationToken = default,
        bool includeAllAllocatedHouseholds = false,
        Guid? assistanceRequestId = null)
    {
        var userIds = new HashSet<Guid>();
        if (householdUserId.HasValue)
        {
            userIds.Add(householdUserId.Value);
        }

        if (Guid.TryParse(shelter.ManagerId, out var managerId))
        {
            userIds.Add(managerId);
        }

        if (includeAllAllocatedHouseholds)
        {
            var requestIds = await _context.ShelterAllocations
                .Where(allocation =>
                    allocation.ShelterId == shelter.Id &&
                    allocation.CheckedOutAt == null &&
                    allocation.AssistanceRequestId.HasValue)
                .Select(allocation => allocation.AssistanceRequestId!.Value)
                .ToListAsync(cancellationToken);
            var requesterIds = await _context.AssistanceRequests
                .Where(request =>
                    requestIds.Contains(request.Id) &&
                    request.RequesterId.HasValue)
                .Select(request => request.RequesterId!.Value)
                .Distinct()
                .ToListAsync(cancellationToken);
            userIds.UnionWith(requesterIds);
        }

        if (userIds.Count == 0)
        {
            await _notificationDispatcher.DispatchAsync(
                new NotificationDispatchRequest(
                    eventType,
                    "Shelter",
                    shelter.Name,
                    details,
                    TemplateEntityId: Guid.NewGuid(),
                    RelatedEntityId: shelter.Id,
                    SignalREventName: "ReceiveShelterUpdate",
                    Broadcast: true,
                    SendEmail: false,
                    SendSms: false),
                cancellationToken);
            return;
        }

        var users = await _context.Users
            .AsNoTracking()
            .Where(user => userIds.Contains(user.Id))
            .ToListAsync(cancellationToken);
        var requesterContacts = await _context.AssistanceRequests
            .AsNoTracking()
            .Where(request =>
                request.RequesterId.HasValue &&
                userIds.Contains(request.RequesterId.Value) &&
                (!assistanceRequestId.HasValue || request.Id == assistanceRequestId.Value) &&
                request.ContactNumber != null &&
                request.ContactNumber != string.Empty)
            .OrderByDescending(request => request.CreatedAt)
            .Select(request => new { UserId = request.RequesterId!.Value, request.ContactNumber })
            .ToListAsync(cancellationToken);
        var contactByUserId = requesterContacts
            .GroupBy(contact => contact.UserId)
            .ToDictionary(group => group.Key, group => group.First().ContactNumber);
        var recipients = users.Select(user => new NotificationRecipient(
            user.Id,
            user.Email,
            user.PhoneNumber ?? contactByUserId.GetValueOrDefault(user.Id))).ToArray();

        await _notificationDispatcher.DispatchAsync(
            new NotificationDispatchRequest(
                eventType,
                "Shelter",
                shelter.Name,
                details,
                TemplateEntityId: Guid.NewGuid(),
                RelatedEntityId: shelter.Id,
                Recipients: recipients,
                SignalREventName: "ReceiveShelterUpdate",
                Broadcast: true),
            cancellationToken);
    }

    private static string NormalizeServiceAvailability(string? value)
    {
        var normalized = value?.Trim();
        return normalized is "Open 24/7" or "Limited Services" or "Closed"
            ? normalized
            : "Open 24/7";
    }

    private static string NormalizeUrgency(string? value)
    {
        var normalized = value?.Trim();
        return normalized is "Low" or "Normal" or "High" or "Critical"
            ? normalized
            : "Normal";
    }

    private static string NormalizeStatus(string status) =>
        status.Equals("Approved", StringComparison.OrdinalIgnoreCase)
            ? "Approved"
            : status.Equals("Fulfilled", StringComparison.OrdinalIgnoreCase)
                ? "Fulfilled"
                : "Pending";
}

public record CreateShelterRequest(
    string Name,
    double Latitude,
    double Longitude,
    int TotalCapacity,
    int CurrentOccupancy,
    string ContactNumber,
    string? ManagerEmail = null,
    string? Facilities = null,
    bool IsWheelchairAccessible = false,
    bool HasMedicalSupport = false,
    bool IsFamilyFriendly = false,
    string ServiceAvailability = "Open 24/7"
);

public sealed record AllocateShelterHouseholdRequest(
    Guid? AssistanceRequestId,
    string HouseholdName,
    int PeopleCount,
    bool RequiresWheelchair = false,
    bool RequiresMedical = false);

public sealed record CreateShelterSupplyRequestDto(
    string ResourceCategory,
    int QuantityNeeded,
    string Urgency = "Normal",
    string? Notes = null);

public sealed record UpdateShelterSupplyRequestStatusDto(string Status);