using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize(Roles = "Coordinator")]
public class CoordinatorController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public CoordinatorController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpPut("requests/{id:guid}/dispatch")]
    public async Task<IActionResult> DispatchVolunteer(Guid id, [FromBody] DispatchVolunteerDto dto)
    {
        if (!Guid.TryParse(dto.VolunteerId.ToString(), out Guid volunteerId))
        {
            return BadRequest("VolunteerId must be a valid GUID.");
        }

        var request = await _context.AssistanceRequests.FirstOrDefaultAsync(assistanceRequest => assistanceRequest.Id == id);
        if (request == null)
        {
            return NotFound();
        }

        request.VolunteerId = volunteerId;
        request.Status = RequestStatus.Assigned;
        await _context.SaveChangesAsync();

        return Ok();
    }
}
