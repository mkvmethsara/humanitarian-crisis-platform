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
}