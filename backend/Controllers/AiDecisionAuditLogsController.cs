using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize(Roles = "Coordinator")]
public class AiDecisionAuditLogsController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public AiDecisionAuditLogsController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpGet]
    public async Task<ActionResult<IEnumerable<AiDecisionAuditLog>>> GetAll()
    {
        var logs = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .OrderByDescending(log => log.CreatedAt)
            .ToListAsync();

        return Ok(logs);
    }

    [HttpGet("{assistanceRequestId:guid}")]
    public async Task<ActionResult<IEnumerable<AiDecisionAuditLog>>> GetByAssistanceRequestId(Guid assistanceRequestId)
    {
        var logs = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .Where(log => log.AssistanceRequestId == assistanceRequestId)
            .OrderByDescending(log => log.CreatedAt)
            .ToListAsync();

        return Ok(logs);
    }
}
