using System;
using System.ComponentModel.DataAnnotations;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.RateLimiting;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Hubs;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize]
public class AssistanceRequestsController : ControllerBase
{
    private const long MaxEvidenceFileSize = 5 * 1024 * 1024;
    private static readonly HashSet<string> AllowedEvidenceExtensions =
        new(StringComparer.OrdinalIgnoreCase) { ".jpg", ".jpeg", ".png", ".webp", ".pdf" };
    private static readonly JsonSerializerOptions RequestResponseJsonOptions = CreateRequestResponseJsonOptions();

    private readonly ApplicationDbContext _context;
    private readonly ICrisisClassificationService _classificationService;
    private readonly INotificationDispatcher _notificationDispatcher;
    private readonly IAnomalyDetectionService _anomalyDetectionService;
    private readonly IHubContext<CrisisHub> _hubContext;

    private readonly IWebHostEnvironment _environment;
    private readonly IConfiguration _configuration;

    public AssistanceRequestsController(
        ApplicationDbContext context,
        ICrisisClassificationService classificationService,
        INotificationDispatcher notificationDispatcher,
        IAnomalyDetectionService anomalyDetectionService,
        IHubContext<CrisisHub> hubContext,
        IWebHostEnvironment environment,
        IConfiguration configuration)
    {
        _context = context;
        _classificationService = classificationService;
        _notificationDispatcher = notificationDispatcher;
        _anomalyDetectionService = anomalyDetectionService;
        _hubContext = hubContext;

        _environment = environment;
        _configuration = configuration;
    }

    [HttpPost("evidence")]
    [AllowAnonymous]
    [Consumes("multipart/form-data")]
    public async Task<ActionResult> UploadEvidence(
        IFormFile? file,
        CancellationToken cancellationToken)
    {
        if (file is null || file.Length == 0)
        {
            return BadRequest("A non-empty evidence file is required.");
        }

        if (file.Length > MaxEvidenceFileSize)
        {
            return BadRequest("Evidence files must be 5 MB or smaller.");
        }

        var clientFileName = Path.GetFileName(file.FileName.Replace('\\', '/'));
        var extension = Path.GetExtension(clientFileName);
        if (!AllowedEvidenceExtensions.Contains(extension))
        {
            return BadRequest("Evidence files must be JPG, JPEG, PNG, WEBP, or PDF.");
        }

        var storedFileName = $"{Guid.NewGuid():N}{extension.ToLowerInvariant()}";
        var uploadDirectory = Path.Combine(_environment.WebRootPath, "uploads", "evidence");
        Directory.CreateDirectory(uploadDirectory);
        var filePath = Path.Combine(uploadDirectory, storedFileName);

        await using (var stream = new FileStream(
            filePath,
            FileMode.CreateNew,
            FileAccess.Write,
            FileShare.None,
            bufferSize: 81920,
            useAsync: true))
        {
            await file.CopyToAsync(stream, cancellationToken);
        }

        return Ok(new
        {
            fileUrl = $"/uploads/evidence/{storedFileName}",
            fileName = clientFileName,
            contentType = file.ContentType
        });
    }

    [HttpPost]
    [AllowAnonymous]
    [EnableRateLimiting("FixedWindowPerIp")]
    public async Task<ActionResult> CreateRequest(
        [FromBody] CreateAssistanceRequestDto dto,
        CancellationToken cancellationToken)
    {
        var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue(JwtRegisteredClaimNames.Sub);
        Guid? requesterId = null;

        if (!string.IsNullOrWhiteSpace(userIdClaim))
        {
            if (!Guid.TryParse(userIdClaim, out var authenticatedRequesterId))
            {
                return Unauthorized("Invalid token claims. User ID is not a valid GUID.");
            }

            requesterId = authenticatedRequesterId;
        }

        var cutoff = DateTime.UtcNow.AddMinutes(-30);
        // AssistanceRequest has no creation timestamp; the initial classification log records its creation time.
        var recentRequestIds = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .GroupBy(log => log.AssistanceRequestId)
            .Where(logs => logs.Min(log => log.CreatedAt) >= cutoff)
            .Select(logs => logs.Key)
            .ToListAsync(cancellationToken);
        var normalizedContactNumber = dto.ContactNumber?.Trim();
        var normalizedTitle = dto.Title.Trim();
        var recentRequests = await _context.AssistanceRequests
            .AsNoTracking()
            .Where(existingRequest =>
                recentRequestIds.Contains(existingRequest.Id) &&
                existingRequest.CrisisType == dto.CrisisType &&
                existingRequest.Status != RequestStatus.Resolved &&
                existingRequest.Status != RequestStatus.Closed)
            .ToListAsync(cancellationToken);
        var duplicate = recentRequests.FirstOrDefault(existingRequest =>
            (!string.IsNullOrEmpty(normalizedContactNumber) &&
             string.Equals(
                 existingRequest.ContactNumber?.Trim(),
                 normalizedContactNumber,
                 StringComparison.OrdinalIgnoreCase)) ||
            (Math.Abs(existingRequest.Latitude - dto.Latitude) <= 0.002 &&
             Math.Abs(existingRequest.Longitude - dto.Longitude) <= 0.002 &&
             string.Equals(
                 existingRequest.Title.Trim(),
                 normalizedTitle,
                 StringComparison.OrdinalIgnoreCase)));

        if (duplicate is not null)
        {
            return Conflict(new
            {
                message = "A similar active assistance request was already submitted recently.",
                existingRequestId = duplicate.Id,
                status = duplicate.Status.ToString()
            });
        }

        var request = new AssistanceRequest
        {
            RequesterId = requesterId,
            Title = dto.Title,
            Description = dto.Description,
            Severity = dto.Severity,
            CrisisType = dto.CrisisType,
            Latitude = dto.Latitude,
            Longitude = dto.Longitude,
            ContactNumber = dto.ContactNumber,
            PreferredLanguage = NormalizePreferredLanguage(dto.PreferredLanguage),
            EvidenceFileUrl = dto.EvidenceFileUrl,
            EvidenceFileName = dto.EvidenceFileName,
            EvidenceContentType = dto.EvidenceContentType,
            Status = RequestStatus.Pending
        };

        request.Severity = await _classificationService.ClassifySeverityAsync(request);

        _context.AssistanceRequests.Add(request);
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = request.Id,
            Action = "Created",
            OldValue = string.Empty,
            NewValue = RequestStatus.Pending.ToString(),
            UserEmail = CurrentActorEmail() is { Length: > 0 } actorEmail ? actorEmail : "Anonymous",
            Timestamp = DateTime.UtcNow
        });
        var ipAddress = HttpContext.Connection.RemoteIpAddress?.ToString();
        await _anomalyDetectionService.DetectAsync(request, ipAddress, cancellationToken);
        await _context.SaveChangesAsync(cancellationToken);

        User? requester = null;
        if (requesterId.HasValue)
        {
            requester = await _context.Users
                .AsNoTracking()
                .FirstOrDefaultAsync(user => user.Id == requesterId.Value, cancellationToken);
        }

        await _notificationDispatcher.DispatchAsync(
            new NotificationDispatchRequest(
                "RequestReceived",
                "StatusUpdate",
                request.Title,
                string.Empty,
                request.Id,
                Language: request.PreferredLanguage,
                TargetRole: "Coordinator",
                Recipients:
                [
                    new NotificationRecipient(
                        requesterId,
                        requester?.Email,
                        request.ContactNumber)
                ]),
            cancellationToken);

        await BroadcastToCoordinatorsAsync("ReceiveNotification",
            new
            {
            title = "New assistance request",
            message = $"{request.Title} ({request.Severity})",
            category = "StatusUpdate",
            relatedEntityId = (int?)null,
            isRead = false,
            createdAt = DateTime.UtcNow
            },
            cancellationToken);
        await BroadcastRequestUpdateAsync(
            "Coordinator",
            request.Id,
            "Created",
            request.Severity.ToString(),
            request.Status.ToString(),
            request.Title,
            cancellationToken);

        return CreatedAtAction(nameof(GetRequestById), new { id = request.Id }, request);
    }

    [HttpGet("{id:guid}/track")]
    [AllowAnonymous]
    public async Task<ActionResult<PublicAssistanceRequestTrackingDto>> TrackRequest(
        Guid id,
        CancellationToken cancellationToken)
    {
        var request = await _context.AssistanceRequests
            .AsNoTracking()
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);

        if (request is null)
        {
            return NotFound();
        }

        var createdAt = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .Where(log => log.AssistanceRequestId == id)
            .OrderBy(log => log.CreatedAt)
            .Select(log => (DateTime?)log.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);

        string? assignedVolunteerName = null;
        string? assignedVolunteerContact = null;
        if (request.VolunteerId is Guid volunteerId &&
            (request.Status is RequestStatus.Acknowledged or RequestStatus.EnRoute))
        {
            var volunteer = await _context.Volunteers
                .AsNoTracking()
                .Where(profile => profile.UserId == volunteerId)
                .Select(profile => new { profile.FullName, profile.ContactNumber })
                .FirstOrDefaultAsync(cancellationToken);
            var volunteerUser = await _context.Users
                .AsNoTracking()
                .Where(user => user.Id == volunteerId)
                .Select(user => new { user.UserName, user.PhoneNumber })
                .FirstOrDefaultAsync(cancellationToken);

            assignedVolunteerName = !string.IsNullOrWhiteSpace(volunteer?.FullName)
                ? volunteer.FullName
                : volunteerUser?.UserName;
            assignedVolunteerContact = !string.IsNullOrWhiteSpace(volunteer?.ContactNumber)
                ? volunteer.ContactNumber
                : volunteerUser?.PhoneNumber;
        }

        return Ok(new PublicAssistanceRequestTrackingDto(
            request.Id,
            request.Title,
            request.CrisisType,
            request.Status,
            request.Severity,
            createdAt,
            request.FeedbackSubmittedAt.HasValue,
            assignedVolunteerName,
            assignedVolunteerContact));
    }

    [HttpPost("{id:guid}/feedback")]
    [AllowAnonymous]
    public async Task<ActionResult> SubmitFeedback(
        Guid id,
        [FromBody] SubmitAssistanceRequestFeedbackDto dto,
        CancellationToken cancellationToken)
    {
        var request = await _context.AssistanceRequests
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);

        if (request is null)
        {
            return NotFound();
        }

        if (request.Status is not (RequestStatus.Resolved or RequestStatus.Closed))
        {
            return BadRequest("Feedback can only be submitted for resolved or closed requests.");
        }

        if (request.FeedbackSubmittedAt.HasValue)
        {
            return BadRequest("Feedback has already been submitted for this request.");
        }

        request.FeedbackRating = dto.Rating;
        request.FeedbackComment = string.IsNullOrWhiteSpace(dto.Comment) ? null : dto.Comment.Trim();
        request.FeedbackSubmittedAt = DateTime.UtcNow;

        await _context.SaveChangesAsync(cancellationToken);

        return Ok(new { message = "Thank you for your feedback.", feedbackSubmitted = true });
    }

    [HttpPut("{id:guid}/override-severity")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult> OverrideSeverity(Guid id, [FromBody] string newSeverity)
    {
        if (!Enum.TryParse<CrisisSeverity>(newSeverity, ignoreCase: true, out var severity) ||
            !Enum.IsDefined(severity))
        {
            return BadRequest("Severity must be one of: Low, Medium, High, or Critical.");
        }

        var request = await _context.AssistanceRequests.FindAsync(id);
        if (request == null)
        {
            return NotFound();
        }

        var originalSeverity = request.Severity.ToString();
        var userEmail = User.FindFirstValue(ClaimTypes.Email)
            ?? User.FindFirstValue(JwtRegisteredClaimNames.Email)
            ?? User.Identity?.Name;

        if (string.IsNullOrWhiteSpace(userEmail))
        {
            return Unauthorized("The authenticated user email is missing from the token.");
        }

        request.Severity = severity;
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = request.Id,
            Action = "SeverityOverride",
            OldValue = originalSeverity,
            NewValue = severity.ToString(),
            UserEmail = userEmail
        });

        var aiDecisionAuditLogs = await _context.AiDecisionAuditLogs
            .Where(log => log.AssistanceRequestId == request.Id)
            .ToListAsync();

        foreach (var aiDecisionAuditLog in aiDecisionAuditLogs)
        {
            aiDecisionAuditLog.HumanOverrideApplied = true;
        }

        await _context.SaveChangesAsync();

        return Ok(new { message = "Request severity overridden successfully." });
    }

    [HttpPut("{id:guid}/dispatch")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult> DispatchVolunteer(
        Guid id,
        [FromBody] DispatchVolunteerDto dto,
        CancellationToken cancellationToken)
    {
        var request = await _context.AssistanceRequests
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (request == null)
        {
            return NotFound("Assistance request not found.");
        }

        if (!Guid.TryParse(dto.VolunteerId, out var volunteerUserId))
        {
            return BadRequest("VolunteerId must be a valid GUID.");
        }

        var volunteerUser = await _context.Users
            .FirstOrDefaultAsync(user => user.Id == volunteerUserId, cancellationToken);

        if (volunteerUser is null)
        {
            return BadRequest("Target volunteer user was not found.");
        }

        var volunteer = await _context.Volunteers
            .FirstOrDefaultAsync(volunteer => volunteer.UserId == volunteerUserId, cancellationToken);

        if (volunteer is null || !volunteer.IsVerified)
        {
            return BadRequest("Target volunteer is not verified.");
        }

        var isAvailable = volunteer.IsAvailable;

        if (!isAvailable)
        {
            return BadRequest("Target volunteer is unavailable.");
        }

        var strategy = _context.Database.CreateExecutionStrategy();
        await strategy.ExecuteAsync(async () =>
        {
            Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction? transaction = null;
            if (_context.Database.IsRelational())
            {
                transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
            }

            try
            {
                request.VolunteerId = volunteerUserId;
                request.Status = RequestStatus.Assigned;
                request.AssignmentStatus = "PendingAcceptance";
                request.AcceptedAt = null;
                request.CompletedAt = null;
                request.CompletionNotes = null;
                request.HoursLogged = null;
                volunteer.IsAvailable = false;
                volunteerUser.IsAvailable = false;
                _context.AuditLogs.Add(new AuditLog
                {
                    AssistanceRequestId = request.Id,
                    Action = "VolunteerDispatched",
                    OldValue = string.Empty,
                    NewValue = volunteerUser.Email ?? volunteerUserId.ToString(),
                    UserEmail = CurrentActorEmail(),
                    Timestamp = DateTime.UtcNow
                });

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

        await _notificationDispatcher.DispatchAsync(
            new NotificationDispatchRequest(
                "VolunteerAssignment",
                "Assignment",
                request.Title,
                string.Empty,
                request.Id,
                Language: request.PreferredLanguage,
                Recipients:
                [
                    new NotificationRecipient(
                        volunteerUserId,
                        volunteerUser.Email,
                        volunteer.ContactNumber)
                ],
                SignalREventName: "ReceiveNotification"),
            cancellationToken);

        await BroadcastRequestUpdateAsync(
            "Coordinator",
            request.Id,
            "Dispatched",
            null,
            request.Status.ToString(),
            null,
            cancellationToken);
        await BroadcastRequestUpdateAsync(
            "FieldVolunteer",
            request.Id,
            "Dispatched",
            null,
            request.Status.ToString(),
            null,
            cancellationToken);

        return Ok(new { message = "Volunteer dispatched successfully.", request });
    }

    [HttpPut("{id:guid}/assign-partner")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<PartnerAssignmentResponse>> AssignPartner(
            Guid id,
            [FromBody] AssignPartnerOrganizationRequest assignment,
            CancellationToken cancellationToken)
    {
        var request = await _context.AssistanceRequests
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (request is null)
        {
            return NotFound("Assistance request not found.");
        }

        if (request.Status is RequestStatus.Resolved or RequestStatus.Closed)
        {
            return BadRequest("A partner can only be assigned to an active assistance request.");
        }

        var partner = await _context.PartnerOrganizations
            .FirstOrDefaultAsync(item => item.Id == assignment.PartnerId, cancellationToken);
        if (partner is null)
        {
            return NotFound("Partner organization not found.");
        }

        if (!partner.IsActive)
        {
            return BadRequest("The partner organization is inactive.");
        }

        request.AssignedPartnerId = partner.Id;
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = request.Id,
            Action = "PartnerAssigned",
            OldValue = string.Empty,
            NewValue = partner.Name,
            UserEmail = CurrentActorEmail(),
            Timestamp = DateTime.UtcNow
        });
        await _context.SaveChangesAsync(cancellationToken);

        return Ok(new PartnerAssignmentResponse(request.Id, partner.Id, partner.Name));
    }

    [HttpPost("{id:guid}/accept")]
    [Authorize(Roles = "FieldVolunteer")]
    public async Task<ActionResult<AssistanceRequest>> AcceptAssignment(
        Guid id,
        CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userId, out var volunteerUserId))
        {
            return Unauthorized();
        }

        var request = await _context.AssistanceRequests
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (request is null)
        {
            return NotFound();
        }

        if (request.VolunteerId != volunteerUserId)
        {
            return Forbid();
        }

        if (request.AssignmentStatus != "PendingAcceptance")
        {
            return Conflict("This task is no longer waiting for acceptance.");
        }

        var acceptedAt = DateTime.UtcNow;
        var previousStatus = request.Status;
        request.AssignmentStatus = "Accepted";
        request.AcceptedAt = acceptedAt;
        request.Status = RequestStatus.Acknowledged;
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = request.Id,
            Action = "VolunteerTaskAccepted",
            OldValue = "PendingAcceptance",
            NewValue = "Accepted",
            UserEmail = CurrentActorEmail(),
            Timestamp = acceptedAt
        });
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = request.Id,
            Action = "StatusChanged",
            OldValue = previousStatus.ToString(),
            NewValue = request.Status.ToString(),
            UserEmail = CurrentActorEmail(),
            Timestamp = acceptedAt
        });

        await _context.SaveChangesAsync(cancellationToken);
        await BroadcastRequestUpdateAsync(
            "Coordinator",
            request.Id,
            "Accepted",
            null,
            request.Status.ToString(),
            null,
            cancellationToken);
        await BroadcastRequestUpdateAsync(
            "FieldVolunteer",
            request.Id,
            "Accepted",
            null,
            request.Status.ToString(),
            null,
            cancellationToken);
        return Ok(request);
    }

    [HttpPost("{id:guid}/decline")]
    [Authorize(Roles = "FieldVolunteer")]
    public async Task<ActionResult<AssistanceRequest>> DeclineAssignment(
        Guid id,
        [FromBody] DeclineVolunteerTaskRequest declineRequest,
        CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userId, out var volunteerUserId))
        {
            return Unauthorized();
        }

        var request = await _context.AssistanceRequests
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (request is null)
        {
            return NotFound();
        }

        if (request.VolunteerId != volunteerUserId)
        {
            return Forbid();
        }

        if (request.AssignmentStatus != "PendingAcceptance")
        {
            return Conflict("Only tasks waiting for acceptance can be declined.");
        }

        var volunteer = await _context.Volunteers
            .FirstOrDefaultAsync(item => item.UserId == volunteerUserId, cancellationToken);
        var volunteerUser = await _context.Users
            .FirstOrDefaultAsync(item => item.Id == volunteerUserId, cancellationToken);
        if (volunteer is null || volunteerUser is null)
        {
            return BadRequest("The assigned volunteer profile could not be found.");
        }

        var reason = declineRequest.Reason.Trim();
        var declinedAt = DateTime.UtcNow;
        var previousStatus = request.Status;
        request.VolunteerId = null;
        request.AssignmentStatus = "Declined";
        request.AcceptedAt = null;
        request.Status = RequestStatus.Pending;
        volunteer.IsAvailable = true;
        volunteerUser.IsAvailable = true;
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = request.Id,
            Action = "VolunteerTaskDeclined",
            OldValue = "PendingAcceptance",
            NewValue = $"Declined: {reason}",
            UserEmail = CurrentActorEmail(),
            Timestamp = declinedAt
        });
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = request.Id,
            Action = "StatusChanged",
            OldValue = previousStatus.ToString(),
            NewValue = request.Status.ToString(),
            UserEmail = CurrentActorEmail(),
            Timestamp = declinedAt
        });

        await _context.SaveChangesAsync(cancellationToken);
        await BroadcastRequestUpdateAsync(
            "Coordinator",
            request.Id,
            "Declined",
            null,
            request.Status.ToString(),
            null,
            cancellationToken);
        await BroadcastRequestUpdateAsync(
            "FieldVolunteer",
            request.Id,
            "Declined",
            null,
            request.Status.ToString(),
            null,
            cancellationToken);
        return Ok(request);
    }

    [HttpPut("/api/Requests/{id:guid}/status")]
    [Authorize(Roles = "Coordinator,FieldVolunteer")]
    public async Task<ActionResult<AssistanceRequest>> UpdateStatus(
        Guid id,
        [FromBody] JsonElement statusUpdate,
        CancellationToken cancellationToken)
    {
        var request = await _context.AssistanceRequests
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (request == null)
        {
            return NotFound();
        }

        if (!TryReadStatusUpdate(
                statusUpdate,
                out var status,
                out var completionNotes,
                out var hoursLogged,
                out var validationError))
        {
            return BadRequest(validationError);
        }

        if (string.IsNullOrWhiteSpace(status))
        {
            return BadRequest("Status is required.");
        }

        var normalizedStatus = status.Trim().Replace(" ", string.Empty);
        if (!Enum.TryParse<RequestStatus>(normalizedStatus, true, out var parsedStatus) ||
            parsedStatus is not (
                RequestStatus.Acknowledged or
                RequestStatus.EnRoute or
                RequestStatus.Resolved or
                RequestStatus.Closed))
        {
            return BadRequest("Status must be Acknowledged, EnRoute, Resolved, or Closed.");
        }

        var isFieldVolunteer = User.IsInRole("FieldVolunteer");
        if (isFieldVolunteer)
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (!Guid.TryParse(userId, out var volunteerUserId))
            {
                return Unauthorized();
            }

            if (request.VolunteerId != volunteerUserId)
            {
                return Forbid();
            }

            if (parsedStatus is RequestStatus.Acknowledged)
            {
                return BadRequest("Use the task acceptance action to acknowledge an assignment.");
            }

            if ((parsedStatus is RequestStatus.EnRoute or RequestStatus.Resolved) &&
                request.AssignmentStatus != "Accepted")
            {
                return Conflict("Accept the task before updating its progress.");
            }
        }

        if (parsedStatus is RequestStatus.Closed && !User.IsInRole("Coordinator"))
        {
            return Forbid();
        }

        if (hoursLogged is < 0)
        {
            return BadRequest("Hours logged cannot be negative.");
        }

        User? requester = null;
        if (request.RequesterId is Guid requesterId)
        {
            requester = await _context.Users
                .AsNoTracking()
                .FirstOrDefaultAsync(user => user.Id == requesterId, cancellationToken);
        }

        var previousStatus = request.Status;
        request.Status = parsedStatus;

        if (parsedStatus is RequestStatus.Resolved)
        {
            request.AssignmentStatus = "Completed";
            request.CompletedAt = DateTime.UtcNow;
            request.CompletionNotes = string.IsNullOrWhiteSpace(completionNotes)
                ? null
                : completionNotes.Trim();
            request.HoursLogged = hoursLogged;
        }

        if (parsedStatus is RequestStatus.Resolved or RequestStatus.Closed &&
            request.VolunteerId.HasValue)
        {
            var assignedVolunteerUserId = request.VolunteerId.Value;
            var assignedVolunteer = await _context.Volunteers
                .FirstOrDefaultAsync(volunteer => volunteer.UserId == assignedVolunteerUserId, cancellationToken);
            var assignedVolunteerUser = await _context.Users
                .FirstOrDefaultAsync(user => user.Id == assignedVolunteerUserId, cancellationToken);

            if (assignedVolunteer is not null)
            {
                assignedVolunteer.IsAvailable = true;
            }

            if (assignedVolunteerUser is not null)
            {
                assignedVolunteerUser.IsAvailable = true;
            }
        }

        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = request.Id,
            Action = parsedStatus switch
            {
                RequestStatus.Resolved => "Resolved",
                RequestStatus.Closed => "Closed",
                _ => "StatusChanged"
            },
            OldValue = previousStatus.ToString(),
            NewValue = parsedStatus.ToString(),
            UserEmail = CurrentActorEmail(),
            Timestamp = DateTime.UtcNow
        });

        await _context.SaveChangesAsync(cancellationToken);

        await BroadcastRequestUpdateAsync(
            "Coordinator",
            request.Id,
            "StatusChanged",
            null,
            request.Status.ToString(),
            null,
            cancellationToken);
        await BroadcastRequestUpdateAsync(
            "FieldVolunteer",
            request.Id,
            "StatusChanged",
            null,
            request.Status.ToString(),
            null,
            cancellationToken);

        await _notificationDispatcher.DispatchAsync(
            new NotificationDispatchRequest(
                "RequestStatusChanged",
                "StatusUpdate",
                request.Title,
                parsedStatus.ToString(),
                request.Id,
                Language: request.PreferredLanguage,
                Recipients:
                [
                    new NotificationRecipient(
                        request.RequesterId,
                        requester?.Email,
                        request.ContactNumber)
                ]),
            cancellationToken);

        return Ok(request);
    }

    private async Task BroadcastRequestUpdateAsync(
        string group,
        Guid requestId,
        string action,
        string? severity,
        string status,
        string? title,
        CancellationToken cancellationToken)
    {
        await _hubContext.Clients.Group(group).SendAsync(
            "ReceiveRequestUpdate",
            new
            {
                requestId,
                action,
                severity,
                status,
                title
            },
            cancellationToken);
    }

    private async Task BroadcastToCoordinatorsAsync(
        string eventName,
        object payload,
        CancellationToken cancellationToken)
    {
        await _hubContext.Clients.Group("Coordinator").SendAsync(
            eventName,
            payload,
            cancellationToken);
    }

    private bool TryReadStatusUpdate(
        JsonElement statusUpdate,
        out string? status,
        out string? completionNotes,
        out decimal? hoursLogged,
        out string? validationError)
    {
        status = null;
        completionNotes = null;
        hoursLogged = null;
        validationError = null;

        if (statusUpdate.ValueKind == JsonValueKind.String)
        {
            status = statusUpdate.GetString();
            return true;
        }

        if (statusUpdate.ValueKind != JsonValueKind.Object)
        {
            validationError = "Status must be a string or an object containing a status property.";
            return false;
        }

        foreach (var property in statusUpdate.EnumerateObject())
        {
            if (property.Name.Equals("status", StringComparison.OrdinalIgnoreCase))
            {
                if (property.Value.ValueKind != JsonValueKind.String)
                {
                    validationError = "Status must be a string.";
                    return false;
                }

                status = property.Value.GetString();
            }
            else if (property.Name.Equals("completionNotes", StringComparison.OrdinalIgnoreCase))
            {
                if (property.Value.ValueKind is not (JsonValueKind.String or JsonValueKind.Null))
                {
                    validationError = "Completion notes must be a string or null.";
                    return false;
                }

                completionNotes = property.Value.ValueKind == JsonValueKind.String
                    ? property.Value.GetString()
                    : null;
            }
            else if (property.Name.Equals("hoursLogged", StringComparison.OrdinalIgnoreCase))
            {
                if (property.Value.ValueKind == JsonValueKind.Number &&
                    property.Value.TryGetDecimal(out var parsedHours))
                {
                    hoursLogged = parsedHours;
                }
                else if (property.Value.ValueKind != JsonValueKind.Null)
                {
                    validationError = "Hours logged must be a number or null.";
                    return false;
                }
            }
        }

        return true;
    }

    private string CurrentActorEmail() =>
        User.FindFirstValue(ClaimTypes.Email)
        ?? User.FindFirstValue(JwtRegisteredClaimNames.Email)
        ?? User.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? string.Empty;

    [HttpPost("{id:guid}/escalate")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<AssistanceRequest>> EscalateRequest(
        Guid id,
        [FromBody] EscalateAssistanceRequestDto dto,
        CancellationToken cancellationToken)
    {
        if (dto is null || string.IsNullOrWhiteSpace(dto.Reason))
            return BadRequest("A reason is required for escalation.");

        var request = await _context.AssistanceRequests
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (request is null) return NotFound();

        var originalSeverity = request.Severity.ToString();
        var reason = dto.Reason.Trim();
        request.IsEscalated = true;
        request.EscalationReason = reason;
        request.EscalatedAt = DateTime.UtcNow;
        if (request.Severity != CrisisSeverity.Critical)
            request.Severity = CrisisSeverity.Critical;

        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = request.Id,
            Action = "CaseEscalated",
            OldValue = originalSeverity,
            NewValue = CrisisSeverity.Critical.ToString(),
            UserEmail = CurrentActorEmail(),
            Timestamp = DateTime.UtcNow
        });

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(request);
    }

    [HttpPost("{sourceId:guid}/merge")]
    [Authorize(Roles = "Coordinator")]
    public async Task<ActionResult<AssistanceRequest>> MergeRequest(
        Guid sourceId,
        [FromBody] MergeAssistanceRequestDto dto,
        CancellationToken cancellationToken)
    {
        if (dto.TargetRequestId == Guid.Empty)
            return BadRequest("A valid targetRequestId is required.");
        if (sourceId == dto.TargetRequestId)
            return BadRequest("A request cannot be merged into itself.");

        var source = await _context.AssistanceRequests
            .FirstOrDefaultAsync(item => item.Id == sourceId, cancellationToken);
        var target = await _context.AssistanceRequests
            .FirstOrDefaultAsync(item => item.Id == dto.TargetRequestId, cancellationToken);
        if (source is null) return NotFound("Source request was not found.");
        if (target is null) return NotFound("Target request was not found.");

        source.MergedIntoRequestId = target.Id;
        source.Status = RequestStatus.Closed;
        source.CompletedAt = DateTime.UtcNow;

        var mergeNote = $"Merged case {source.Id} into this case at {DateTime.UtcNow:O}.";
        target.CompletionNotes = string.IsNullOrWhiteSpace(target.CompletionNotes)
            ? mergeNote
            : $"{target.CompletionNotes.Trim()}\n{mergeNote}";

        var actor = CurrentActorEmail();
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = source.Id,
            Action = "CaseMerged",
            OldValue = source.Status == RequestStatus.Closed ? "Open" : "Open",
            NewValue = $"MergedInto:{target.Id}",
            UserEmail = actor,
            Timestamp = DateTime.UtcNow
        });
        _context.AuditLogs.Add(new AuditLog
        {
            AssistanceRequestId = target.Id,
            Action = "CaseMergeTarget",
            OldValue = "Independent",
            NewValue = $"MergedSource:{source.Id}",
            UserEmail = actor,
            Timestamp = DateTime.UtcNow
        });

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(source);
    }

    [HttpGet]
    [Authorize(Roles = "Coordinator, FieldVolunteer, ShelterManager")]
    public async Task<ActionResult<IEnumerable<JsonObject>>> GetRequests(
        [FromQuery] string? filter,
        CancellationToken cancellationToken)
    {
        var thresholdHours = _configuration.GetValue("CaseMonitoring:OverdueThresholdHours", 2);
        if (thresholdHours < 1) thresholdHours = 2;
        var overdueCutoff = DateTime.UtcNow.AddHours(-thresholdHours);

        var query = _context.AssistanceRequests.AsQueryable();
        query = (filter?.Trim().ToLowerInvariant()) switch
        {
            "open" => query.Where(request =>
                request.Status != RequestStatus.Resolved &&
                request.Status != RequestStatus.Closed),
            "overdue" => query.Where(request =>
                request.Status != RequestStatus.Resolved &&
                request.Status != RequestStatus.Closed &&
                request.CreatedAt < overdueCutoff),
            "escalated" => query.Where(request => request.IsEscalated),
            "unresolved" => query.Where(request =>
                request.Status != RequestStatus.Resolved &&
                request.Status != RequestStatus.Closed),
            _ => query
        };

        var requests = await query
            .OrderByDescending(request => request.CreatedAt)
            .ToListAsync(cancellationToken);

        var requestIds = requests.Select(request => request.Id).ToArray();
        var latestAiLogs = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .Where(log => requestIds.Contains(log.AssistanceRequestId))
            .OrderBy(log => log.CreatedAt)
            .ToListAsync(cancellationToken);
        var latestAiLogByRequest = latestAiLogs
            .GroupBy(log => log.AssistanceRequestId)
            .ToDictionary(group => group.Key, group => group.Last());

        return Ok(requests.Select(request =>
            ToRequestResponse(request, latestAiLogByRequest.GetValueOrDefault(request.Id))).ToArray());
    }

    [HttpGet("{id:guid}")]
    [Authorize(Roles = "Coordinator, FieldVolunteer, ShelterManager")]
    public async Task<ActionResult> GetRequestById(Guid id, CancellationToken cancellationToken)
    {
        var request = await _context.AssistanceRequests
            .AsNoTracking()
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);

        if (request == null)
        {
            return NotFound();
        }

        var latestAiLog = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .Where(log => log.AssistanceRequestId == id)
            .OrderByDescending(log => log.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);

        return Ok(ToRequestResponse(request, latestAiLog));
    }

    [HttpGet("{id:guid}/timeline")]
    [Authorize(Roles = "Coordinator,FieldVolunteer,ShelterManager")]
    public async Task<ActionResult<IReadOnlyList<AssistanceRequestTimelineEvent>>> GetTimeline(
        Guid id,
        CancellationToken cancellationToken)
    {
        var requestExists = await _context.AssistanceRequests
            .AnyAsync(request => request.Id == id, cancellationToken);
        if (!requestExists)
        {
            return NotFound();
        }

        var auditEvents = await _context.AuditLogs
            .AsNoTracking()
            .Where(log => log.AssistanceRequestId == id)
            .Select(log => new AssistanceRequestTimelineEvent(
                log.Timestamp,
                log.Action,
                log.Action,
                $"{log.OldValue} -> {log.NewValue}",
                log.UserEmail,
                null,
                null))
            .ToListAsync(cancellationToken);
        var aiLogs = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .Where(log => log.AssistanceRequestId == id)
            .ToListAsync(cancellationToken);
        var aiEvents = aiLogs.SelectMany(log =>
        {
            var events = new List<AssistanceRequestTimelineEvent>
            {
                new(
                    log.CreatedAt,
                    "AiClassification",
                    $"AI recommended {log.AiRecommendation}",
                    null,
                    null,
                    log.ConfidenceScore,
                    log.Rationale)
            };
            if (log.HumanDecision != "Pending" && log.DecidedAt.HasValue)
            {
                var details = new List<string>();
                if (!string.IsNullOrWhiteSpace(log.FinalDecisionValue))
                {
                    details.Add($"Final decision: {log.FinalDecisionValue}");
                }
                if (!string.IsNullOrWhiteSpace(log.DecisionNotes))
                {
                    details.Add(log.DecisionNotes);
                }
                events.Add(new AssistanceRequestTimelineEvent(
                    log.DecidedAt.Value,
                    "AiDecisionReviewed",
                    $"AI recommendation {log.HumanDecision.ToLowerInvariant()}",
                    details.Count > 0 ? string.Join(" · ", details) : null,
                    log.DecidedBy,
                    log.ConfidenceScore,
                    log.Rationale));
            }

            return events;
        });

        return Ok(auditEvents
            .Concat(aiEvents)
            .OrderBy(item => item.Timestamp)
            .ThenBy(item => item.EventType, StringComparer.Ordinal)
            .ToArray());
    }

    private static JsonObject ToRequestResponse(AssistanceRequest request, AiDecisionAuditLog? aiLog)
    {
        var response = JsonSerializer.SerializeToNode(request, RequestResponseJsonOptions)!
            .AsObject();
        response["aiRecommendation"] = aiLog?.AiRecommendation ?? request.Severity.ToString();
        response["aiConfidence"] = aiLog?.ConfidenceScore ?? request.Confidence;
        response["aiRationale"] = aiLog?.Rationale ?? request.Rationale;
        return response;
    }

    private static JsonSerializerOptions CreateRequestResponseJsonOptions()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        options.Converters.Add(new JsonStringEnumConverter());
        return options;
    }

    private static string NormalizePreferredLanguage(string? language) =>
        language?.Trim().ToLowerInvariant() switch
        {
            "si" => "si",
            "ta" => "ta",
            _ => "en"
        };
}

public record CreateAssistanceRequestDto(
    string Title,
    string Description,
    CrisisSeverity Severity,
    string CrisisType,
    double Latitude,
    double Longitude,
    string? ContactNumber = null,
    string? EvidenceFileUrl = null,
    string? EvidenceFileName = null,
    string? EvidenceContentType = null,
    string PreferredLanguage = "en"
);

public sealed record EscalateAssistanceRequestDto(string Reason);

public sealed record MergeAssistanceRequestDto(Guid TargetRequestId);

/// <summary>Public-safe status information for an assistance request.</summary>
public sealed record PublicAssistanceRequestTrackingDto(
    Guid Id,
    string Title,
    string CrisisType,
    RequestStatus Status,
    CrisisSeverity Severity,
    DateTime? CreatedAt,
    bool HasFeedback,
    string? AssignedVolunteerName = null,
    string? AssignedVolunteerContact = null);

/// <summary>Feedback submitted for a resolved or closed assistance request.</summary>
public sealed record SubmitAssistanceRequestFeedbackDto
{
    [Range(1, 5)]
    public int Rating { get; init; }

    [StringLength(1000)]
    public string? Comment { get; init; }
}