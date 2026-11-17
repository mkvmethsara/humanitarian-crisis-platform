using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Roles = "Coordinator, EmergencyCoordinator, IncidentManager, SystemAdministrator")]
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
        newItem.Id = $"INV-{(await _context.InventoryItems.CountAsync() + 1).ToString("D3")}";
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
        item.Status = updatedItem.Status;
        item.Location = updatedItem.Location;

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
        var item = await _context.InventoryItems
            .FirstOrDefaultAsync(inventoryItem => inventoryItem.Id == id, cancellationToken);

        if (item is null)
        {
            return NotFound();
        }

        item.Quantity = Math.Max(item.Quantity, item.MinimumThreshold);
        item.Status = item.Quantity == 0
            ? "Depleted"
            : item.Quantity < item.MinimumThreshold ? "Low Stock" : "In Stock";

        await _context.SaveChangesAsync(cancellationToken);

        return Ok(item);
    }
}



