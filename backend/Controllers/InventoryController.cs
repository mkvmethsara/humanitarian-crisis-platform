using HumanitarianPlatform.API.DTOs;
using Microsoft.AspNetCore.Mvc;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class InventoryController : ControllerBase
{
    private static readonly List<InventoryItemDto> _mockDatabase =
    [
        new InventoryItemDto
        {
            Id = "INV-001",
            Name = "Emergency Trauma Kits",
            Category = "Medical",
            Quantity = 42,
            MinimumThreshold = 20,
            Status = "In Stock",
            Location = "Colombo Logistics Hub",
        },
        new InventoryItemDto
        {
            Id = "INV-002",
            Name = "Family Food Ration Packs",
            Category = "Rations",
            Quantity = 18,
            MinimumThreshold = 50,
            Status = "Low Stock",
            Location = "Kegalle Field Depot",
        },
        new InventoryItemDto
        {
            Id = "INV-003",
            Name = "All-Terrain Response Vehicles",
            Category = "Vehicles",
            Quantity = 7,
            MinimumThreshold = 4,
            Status = "In Stock",
            Location = "Western Province Motor Pool",
        },
    ];

    [HttpGet]
    public ActionResult<IEnumerable<InventoryItemDto>> GetInventory()
    {
        return _mockDatabase;
    }

    [HttpPost]
    public ActionResult<InventoryItemDto> AddInventoryItem([FromBody] InventoryItemDto newItem)
    {
        newItem.Id = $"INV-{(_mockDatabase.Count + 1).ToString("D3")}";
        _mockDatabase.Add(newItem);

        return CreatedAtAction(nameof(GetInventory), null, newItem);
    }

    [HttpPut("{id}")]
    public ActionResult<InventoryItemDto> ResupplyItem(string id, [FromBody] int additionalQuantity)
    {
        var item = _mockDatabase.FirstOrDefault(inventoryItem => inventoryItem.Id == id);
        if (item == null)
        {
            return NotFound();
        }

        item.Quantity += additionalQuantity;
        item.Status = item.Quantity == 0
            ? "Depleted"
            : item.Quantity < item.MinimumThreshold
                ? "Low Stock"
                : "In Stock";

        return Ok(item);
    }
}
