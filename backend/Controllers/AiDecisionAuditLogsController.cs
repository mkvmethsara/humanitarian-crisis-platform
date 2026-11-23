using System.ComponentModel.DataAnnotations;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;

using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;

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
    public async Task<ActionResult> GetAll(
        [FromQuery] string? decision,
        [FromQuery] DateTime? startDate,
        [FromQuery] DateTime? endDate,
        CancellationToken cancellationToken)
    {
        if (startDate.HasValue && endDate.HasValue && startDate > endDate)
        {
            return BadRequest("startDate must be earlier than or equal to endDate.");
        }

        var decisions = new[] { "Pending", "Approved", "Modified", "Rejected", "Deferred" };
        var normalizedFilter = string.IsNullOrWhiteSpace(decision)
            ? null
            : decisions.FirstOrDefault(value => string.Equals(value, decision, StringComparison.OrdinalIgnoreCase));
        if (!string.IsNullOrWhiteSpace(decision) && normalizedFilter is null)
        {
            return BadRequest("decision must be one of: Pending, Approved, Modified, Rejected, Deferred.");
        }

        var dateFilteredLogs = _context.AiDecisionAuditLogs.AsNoTracking();
        if (startDate.HasValue)
        {
            dateFilteredLogs = dateFilteredLogs.Where(log => log.CreatedAt >= startDate.Value);
        }
        if (endDate.HasValue)
        {
            dateFilteredLogs = dateFilteredLogs.Where(log => log.CreatedAt <= endDate.Value);
        }

        var countsByDecision = await dateFilteredLogs
            .Where(log => log.HumanDecision != "Pending")
            .GroupBy(log => log.HumanDecision)
            .Select(group => new { Decision = group.Key, Count = group.Count() })
            .ToDictionaryAsync(group => group.Decision, group => group.Count, cancellationToken);
        var approvedCount = countsByDecision.GetValueOrDefault("Approved");
        var modifiedCount = countsByDecision.GetValueOrDefault("Modified");
        var rejectedCount = countsByDecision.GetValueOrDefault("Rejected");
        var deferredCount = countsByDecision.GetValueOrDefault("Deferred");
        var totalReviewed = countsByDecision.Values.Sum();
        var summary = new
        {
            totalReviewed,
            approvedCount,
            modifiedCount,
            rejectedCount,
            aiAgreementRatePercent = totalReviewed == 0 ? 0 : approvedCount * 100d / totalReviewed,
            overrideModificationRatePercent = totalReviewed == 0 ? 0 : modifiedCount * 100d / totalReviewed,
            rejectionRatePercent = totalReviewed == 0 ? 0 : rejectedCount * 100d / totalReviewed,
            deferredCount
        };

        var logsQuery = dateFilteredLogs;
        if (normalizedFilter is not null)
        {
            logsQuery = logsQuery.Where(log => log.HumanDecision == normalizedFilter);
        }
        var logs = await logsQuery
            .OrderByDescending(log => log.CreatedAt)
            .ToListAsync(cancellationToken);

        return Ok(new { auditLogs = logs, summary });
    }

    [HttpPost("~/api/ai-governance/decisions/{auditLogId:guid}/review")]
    public async Task<ActionResult<AiDecisionAuditLog>> ReviewDecision(
        Guid auditLogId,
        [FromBody] ReviewAiDecisionRequest request,
        CancellationToken cancellationToken)
    {
        var normalizedDecision = new[] { "Pending", "Approved", "Modified", "Rejected", "Deferred" }
            .FirstOrDefault(value => string.Equals(value, request.Decision, StringComparison.OrdinalIgnoreCase));
        if (normalizedDecision is null || normalizedDecision == "Pending")
        {
            return BadRequest("decision must be one of: Approved, Modified, Rejected, Deferred.");
        }

        var log = await _context.AiDecisionAuditLogs
            .FirstOrDefaultAsync(item => item.Id == auditLogId, cancellationToken);
        if (log is null)
        {
            return NotFound();
        }
        if (log.HumanDecision != "Pending")
        {
            return Conflict("This AI recommendation has already been reviewed.");
        }

        var decidedBy = User.FindFirstValue(ClaimTypes.Email)
            ?? User.FindFirstValue(JwtRegisteredClaimNames.Email)
            ?? User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? User.FindFirstValue(JwtRegisteredClaimNames.Sub)
            ?? User.Identity?.Name;
        if (string.IsNullOrWhiteSpace(decidedBy))
        {
            return Unauthorized("The authenticated user's identity is missing from the token.");
        }

        string? modifiedValue = null;
        AssistanceRequest? assistanceRequest = null;
        if (normalizedDecision == "Modified")
        {
            if (string.IsNullOrWhiteSpace(request.ModifiedValue) ||
                !Enum.GetNames<CrisisSeverity>().Contains(request.ModifiedValue, StringComparer.OrdinalIgnoreCase) ||
                !Enum.TryParse<CrisisSeverity>(request.ModifiedValue, ignoreCase: true, out var severity) ||
                !Enum.IsDefined(severity))
            {
                return BadRequest("modifiedValue must be one of: Low, Medium, High, or Critical.");
            }

            assistanceRequest = await _context.AssistanceRequests
                .FirstOrDefaultAsync(item => item.Id == log.AssistanceRequestId, cancellationToken);
            if (assistanceRequest is null)
            {
                return NotFound("The assistance request linked to this recommendation was not found.");
            }

            modifiedValue = severity.ToString();
            var oldValue = assistanceRequest.Severity.ToString();
            assistanceRequest.Severity = severity;
            _context.AuditLogs.Add(new AuditLog
            {
                AssistanceRequestId = assistanceRequest.Id,
                Action = "AISeverityReview",
                OldValue = oldValue,
                NewValue = modifiedValue,
                UserEmail = decidedBy,
                Timestamp = DateTime.UtcNow
            });
        }

        log.HumanDecision = normalizedDecision;
        log.FinalDecisionValue = normalizedDecision switch
        {
            "Approved" => log.AiRecommendation,
            "Modified" => modifiedValue,
            "Rejected" => "Rejected",
            _ => null
        };
        log.DecisionNotes = string.IsNullOrWhiteSpace(request.Notes) ? null : request.Notes.Trim();
        log.DecidedAt = DateTime.UtcNow;
        log.DecidedBy = decidedBy;
        log.HumanOverrideApplied = normalizedDecision is "Modified" or "Rejected";

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(log);
    }

    [HttpGet("{assistanceRequestId:guid}")]
    public async Task<ActionResult<IEnumerable<AiDecisionAuditLog>>> GetByAssistanceRequestId(
        Guid assistanceRequestId,
        CancellationToken cancellationToken)
    {
        var logs = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .Where(log => log.AssistanceRequestId == assistanceRequestId)
            .OrderByDescending(log => log.CreatedAt)
            .ToListAsync(cancellationToken);

        return Ok(logs);
    }
}

public sealed class ReviewAiDecisionRequest
{
    [Required]
    public string Decision { get; set; } = string.Empty;

    public string? ModifiedValue { get; set; }

    [MaxLength(2000)]
    public string? Notes { get; set; }
}
