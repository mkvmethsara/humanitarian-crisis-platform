using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Roles = "Coordinator,ShelterManager,EmergencyCoordinator,IncidentManager,SystemAdministrator")]
public class InventoryController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public InventoryController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpGet]
    public async Task<ActionResult<IEnumerable<InventoryItem>>> GetInventory()
    {
        return await _context.InventoryItems
            .AsNoTracking()
            .ToListAsync();
    }

    [HttpPost]
    public async Task<ActionResult<InventoryItem>> AddInventoryItem([FromBody] InventoryItem newItem)
    {
        if (newItem.Quantity < 0 || newItem.MinimumThreshold < 0)
        {
            return BadRequest("Quantity and minimum threshold cannot be negative.");
        }

        newItem.Id = $"INV-{(await _context.InventoryItems.CountAsync() + 1).ToString("D3")}";
        newItem.AllocatedQuantity = 0;
        newItem.Unit = string.IsNullOrWhiteSpace(newItem.Unit) ? "units" : newItem.Unit.Trim();
        UpdateStatus(newItem);
        _context.InventoryItems.Add(newItem);
        await _context.SaveChangesAsync();

        return CreatedAtAction(nameof(GetInventory), null, newItem);
    }


    [HttpPut("{id}")]
    public async Task<ActionResult<InventoryItem>> UpdateInventoryItem(
        string id,
        [FromBody] InventoryItem updatedItem,
        CancellationToken cancellationToken)
    {
        if (updatedItem.Quantity < 0 || updatedItem.MinimumThreshold < 0)
        {
            return BadRequest("Quantity and minimum threshold cannot be negative.");
        }

        var item = await _context.InventoryItems
            .FirstOrDefaultAsync(inventoryItem => inventoryItem.Id == id, cancellationToken);

        if (item is null)
        {
            return NotFound();
        }

        item.Name = updatedItem.Name;
        item.Category = updatedItem.Category;
        item.Quantity = updatedItem.Quantity;
        item.MinimumThreshold = updatedItem.MinimumThreshold;
        item.Location = updatedItem.Location;
        item.Unit = string.IsNullOrWhiteSpace(updatedItem.Unit) ? "units" : updatedItem.Unit.Trim();
        item.AllocatedQuantity = Math.Clamp(updatedItem.AllocatedQuantity, 0, item.Quantity);
        UpdateStatus(item);

        await _context.SaveChangesAsync(cancellationToken);

        return Ok(item);
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> DeleteInventoryItem(string id, CancellationToken cancellationToken)
    {
        var item = await _context.InventoryItems
            .FirstOrDefaultAsync(inventoryItem => inventoryItem.Id == id, cancellationToken);

        if (item is null)
        {
            return NotFound();
        }

        _context.InventoryItems.Remove(item);
        await _context.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    [HttpPost("{id}/resupply")]
    public async Task<ActionResult<InventoryItem>> ResupplyInventoryItem(string id, CancellationToken cancellationToken)
    {
        return await Replenish(id, new QuantityRequest { Quantity = 1 }, cancellationToken);
    }

    [Authorize(Roles = "Coordinator,ShelterManager")]
    [HttpPost("{id}/allocate")]
    public async Task<ActionResult<InventoryItem>> Allocate(string id, [FromBody] QuantityRequest request, CancellationToken cancellationToken)
    {
        if (request.Quantity <= 0)
        {
            return BadRequest("Requested quantity must be greater than zero.");
        }

        var item = await _context.InventoryItems.FirstOrDefaultAsync(candidate => candidate.Id == id, cancellationToken);
        if (item is null) return NotFound();

        if (item.Available < request.Quantity)
        {
            return Conflict("Insufficient available stock.");
        }

        if (string.Equals(item.Category, "Vehicles", StringComparison.OrdinalIgnoreCase))
        {
            if (item.AllocatedQuantity > 0)
                return Conflict("A vehicle is already allocated or unavailable.");

            var vehicleDispatched = await _context.ResourceTransactions
                .AsNoTracking()
                .AnyAsync(transaction =>
                    transaction.InventoryItemId == id &&
                    transaction.TransactionType == ResourceTransactionType.Dispatched, cancellationToken);
            if (vehicleDispatched)
                return Conflict("A vehicle is already allocated or unavailable.");
        }

        var originalAllocatedQuantity = item.AllocatedQuantity;
        var strategy = _context.Database.CreateExecutionStrategy();
        await strategy.ExecuteAsync(async () =>
        {
            Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction? transaction = null;
            ResourceTransaction? resourceTransaction = null;
            AuditLog? auditLog = null;

            try
            {
                if (_context.Database.IsRelational())
                {
                    transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
                }

                item.AllocatedQuantity += request.Quantity;
                UpdateStatus(item);
                resourceTransaction = CreateTransaction(item, ResourceTransactionType.Allocated,
                    request.Quantity, request.Notes);
                auditLog = CreateAuditLog(
                    $"Inventory allocated: {item.Name}",
                    item.Quantity.ToString(),
                    $"{item.AllocatedQuantity}; available: {item.Available}; quantity changed: {request.Quantity}");
                _context.ResourceTransactions.Add(resourceTransaction);
                _context.AuditLogs.Add(auditLog);

                await _context.SaveChangesAsync(cancellationToken);
                if (transaction is not null)
                {
                    await transaction.CommitAsync(cancellationToken);
                }
            }
            catch
            {
                if (transaction is not null)
                {
                    await transaction.RollbackAsync(cancellationToken);
                }

                item.AllocatedQuantity = originalAllocatedQuantity;
                UpdateStatus(item);
                if (resourceTransaction is not null)
                {
                    _context.Entry(resourceTransaction).State = EntityState.Detached;
                }

                if (auditLog is not null)
                {
                    _context.Entry(auditLog).State = EntityState.Detached;
                }

                throw;
            }
            finally
            {
                if (transaction is not null)
                {
                    await transaction.DisposeAsync();
                }
            }
        });
        return Ok(item);
    }

    [HttpPost("{id}/dispatch")]
    public async Task<ActionResult<InventoryItem>> Dispatch(string id, [FromBody] QuantityRequest request, CancellationToken cancellationToken)
    {
        if (request.Quantity <= 0)
            return BadRequest("Dispatch quantity must be greater than zero.");

        var item = await _context.InventoryItems.FirstOrDefaultAsync(candidate => candidate.Id == id, cancellationToken);
        if (item is null) return NotFound();
        if (request.Quantity > item.AllocatedQuantity)
            return Conflict("Dispatch quantity exceeds allocated stock.");
        if (string.Equals(item.Category, "Vehicles", StringComparison.OrdinalIgnoreCase))
        {
            var dispatched = await _context.ResourceTransactions.AsNoTracking()
                .AnyAsync(transaction => transaction.InventoryItemId == id &&
                    transaction.TransactionType == ResourceTransactionType.Dispatched, cancellationToken);
            if (dispatched)
                return Conflict("This vehicle has already been dispatched.");
        }

        item.AllocatedQuantity -= request.Quantity;
        item.Quantity -= request.Quantity;
        if (item.Quantity < 0) return Conflict("Invalid dispatch quantity.");
        UpdateStatus(item);
        _context.ResourceTransactions.Add(CreateTransaction(item, ResourceTransactionType.Dispatched,
            request.Quantity, request.Notes));
        _context.AuditLogs.Add(CreateAuditLog(
            $"Inventory dispatched: {item.Name}",
            "Allocated",
            $"Quantity {item.Quantity}; dispatched: {request.Quantity}"));
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(item);
    }

    [HttpPost("{id}/utilise")]
    [HttpPost("{id}/utilize")]
    public async Task<ActionResult<InventoryItem>> Utilise(string id, [FromBody] QuantityRequest request, CancellationToken cancellationToken)
    {
        if (request.Quantity <= 0)
            return BadRequest("Utilised quantity must be greater than zero.");

        var item = await _context.InventoryItems.FirstOrDefaultAsync(candidate => candidate.Id == id, cancellationToken);
        if (item is null) return NotFound();

        var dispatched = await _context.ResourceTransactions.AsNoTracking()
            .Where(transaction => transaction.InventoryItemId == id &&
                transaction.TransactionType == ResourceTransactionType.Dispatched)
            .SumAsync(transaction => transaction.QuantityChanged, cancellationToken);
        var utilised = await _context.ResourceTransactions.AsNoTracking()
            .Where(transaction => transaction.InventoryItemId == id &&
                transaction.TransactionType == ResourceTransactionType.Utilised)
            .SumAsync(transaction => transaction.QuantityChanged, cancellationToken);
        if (request.Quantity > dispatched - utilised)
            return Conflict("Utilisation exceeds dispatched stock.");

        _context.ResourceTransactions.Add(CreateTransaction(item, ResourceTransactionType.Utilised,
            request.Quantity, request.Notes));
        _context.AuditLogs.Add(CreateAuditLog(
            $"Inventory utilised: {item.Name}",
            "Dispatched",
            $"Utilised: {request.Quantity}"));
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(item);
    }

    [HttpPost("{id}/replenish")]
    public async Task<ActionResult<InventoryItem>> Replenish(string id, [FromBody] QuantityRequest request, CancellationToken cancellationToken)
    {
        if (request.Quantity <= 0)
            return BadRequest("Replenishment quantity must be greater than zero.");

        var item = await _context.InventoryItems
            .FirstOrDefaultAsync(candidate => candidate.Id == id, cancellationToken);
        if (item is null) return NotFound();

        item.Quantity += request.Quantity;
        UpdateStatus(item);
        _context.ResourceTransactions.Add(CreateTransaction(item, ResourceTransactionType.Replenished,
            request.Quantity, request.Notes));
        _context.AuditLogs.Add(CreateAuditLog(
            $"Inventory replenished: {item.Name}",
            (item.Quantity - request.Quantity).ToString(),
            item.Quantity.ToString()));
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(item);
    }

    [Authorize(Roles = "Coordinator")]
    [HttpPost("{id}/request-partner-assistance")]
    public async Task<ActionResult<InventoryItem>> RequestPartnerAssistance(
        string id,
        [FromBody] PartnerAssistanceRequest request,
        CancellationToken cancellationToken)
    {
        var item = await _context.InventoryItems.FirstOrDefaultAsync(candidate => candidate.Id == id, cancellationToken);
        if (item is null) return NotFound();
        if (string.IsNullOrWhiteSpace(request.PartnerOrganizationName))
            return BadRequest("PartnerOrganizationName is required.");

        var partnerDetails = $"Partner assistance requested from {request.PartnerOrganizationName.Trim()}";
        if (request.PartnerOrganizationId.HasValue)
            partnerDetails += $" ({request.PartnerOrganizationId.Value})";
        if (!string.IsNullOrWhiteSpace(request.Notes))
            partnerDetails += $"; {request.Notes.Trim()}";

        _context.ResourceTransactions.Add(CreateTransaction(item, ResourceTransactionType.PartnerAssistance,
            0, partnerDetails));
        _context.AuditLogs.Add(CreateAuditLog(
            $"Partner assistance requested: {item.Name}",
            "Available",
            partnerDetails));
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(item);
    }

    [HttpGet("{id}/history")]
    public async Task<ActionResult<IEnumerable<ResourceTransaction>>> GetHistory(string id, CancellationToken cancellationToken)
    {
        if (!await _context.InventoryItems.AnyAsync(item => item.Id == id, cancellationToken))
            return NotFound();

        var history = await _context.ResourceTransactions.AsNoTracking()
            .Where(transaction => transaction.InventoryItemId == id)
            .OrderByDescending(transaction => transaction.CreatedAt)
            .ThenByDescending(transaction => transaction.Id)
            .ToListAsync(cancellationToken);
        return Ok(history);
    }

    private ResourceTransaction CreateTransaction(InventoryItem item, ResourceTransactionType type,
        int quantityChanged, string? notes)
    {
        return new ResourceTransaction
        {
            InventoryItemId = item.Id,
            AssistanceRequestId = null,
            TransactionType = type,
            QuantityChanged = quantityChanged,
            PerformedBy = User.FindFirstValue(ClaimTypes.Email)
                ?? User.FindFirstValue("email")
                ?? User.Identity?.Name
                ?? string.Empty,
            Notes = notes,
            CreatedAt = DateTime.UtcNow
        };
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

    private static void UpdateStatus(InventoryItem item)
    {
        item.Status = item.Quantity == 0
            ? "Depleted"
            : item.Quantity < item.MinimumThreshold ? "Low Stock" : "In Stock";
    }
}

public class QuantityRequest
{
    public int Quantity { get; set; }
    public string? Notes { get; set; }
}

public class PartnerAssistanceRequest
{
    public string PartnerOrganizationName { get; set; } = string.Empty;
    public Guid? PartnerOrganizationId { get; set; }
    public string? Notes { get; set; }
}



