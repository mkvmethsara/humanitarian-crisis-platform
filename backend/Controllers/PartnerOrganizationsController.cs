using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/partners")]
[ApiController]
[Authorize(Roles = "Coordinator")]
public class PartnerOrganizationsController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public PartnerOrganizationsController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<PartnerOrganizationResponse>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<PartnerOrganizationResponse>>> GetAll(
        CancellationToken cancellationToken)
    {
        var partners = await _context.PartnerOrganizations
            .AsNoTracking()
            .OrderBy(partner => partner.Name)
            .ToListAsync(cancellationToken);

        return Ok(partners.Select(ToResponse).ToList());
    }

    [HttpGet("{id:guid}", Name = nameof(GetById))]
    [ProducesResponseType(typeof(PartnerOrganizationResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<PartnerOrganizationResponse>> GetById(
        Guid id,
        CancellationToken cancellationToken)
    {
        var partner = await _context.PartnerOrganizations
            .AsNoTracking()
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);

        return partner is null ? NotFound() : Ok(ToResponse(partner));
    }

    [HttpPost]
    [ProducesResponseType(typeof(PartnerOrganizationResponse), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PartnerOrganizationResponse>> Create(
        [FromBody] CreatePartnerOrganizationRequest request,
        CancellationToken cancellationToken)
    {
        if (!Enum.IsDefined(request.OrganizationType))
        {
            return BadRequest("OrganizationType must be NGO, Government, Medical, Logistics, or Community.");
        }

        var partner = new PartnerOrganization
        {
            Name = request.Name.Trim(),
            OrganizationType = request.OrganizationType,
            ContactPerson = request.ContactPerson.Trim(),
            ContactEmail = request.ContactEmail.Trim(),
            ContactPhone = request.ContactPhone.Trim(),
            OperationalArea = request.OperationalArea.Trim(),
            Capabilities = request.Capabilities.Trim(),
            IsActive = request.IsActive,
            CreatedAt = DateTime.UtcNow
        };

        _context.PartnerOrganizations.Add(partner);
        await _context.SaveChangesAsync(cancellationToken);

        var response = ToResponse(partner);
        return CreatedAtAction(nameof(GetById), new { id = partner.Id }, response);
    }

    [HttpPut("{id:guid}")]
    [ProducesResponseType(typeof(PartnerOrganizationResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<PartnerOrganizationResponse>> Update(
        Guid id,
        [FromBody] UpdatePartnerOrganizationRequest request,
        CancellationToken cancellationToken)
    {
        if (!Enum.IsDefined(request.OrganizationType))
        {
            return BadRequest("OrganizationType must be NGO, Government, Medical, Logistics, or Community.");
        }

        var partner = await _context.PartnerOrganizations
            .FirstOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (partner is null)
        {
            return NotFound();
        }

        partner.Name = request.Name.Trim();
        partner.OrganizationType = request.OrganizationType;
        partner.ContactPerson = request.ContactPerson.Trim();
        partner.ContactEmail = request.ContactEmail.Trim();
        partner.ContactPhone = request.ContactPhone.Trim();
        partner.OperationalArea = request.OperationalArea.Trim();
        partner.Capabilities = request.Capabilities.Trim();
        partner.IsActive = request.IsActive;

        await _context.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(partner));
    }

    private static PartnerOrganizationResponse ToResponse(PartnerOrganization partner) =>
        new(
            partner.Id,
            partner.Name,
            partner.OrganizationType,
            partner.ContactPerson,
            partner.ContactEmail,
            partner.ContactPhone,
            partner.OperationalArea,
            partner.Capabilities,
            partner.IsActive,
            new DateTimeOffset(DateTime.SpecifyKind(partner.CreatedAt, DateTimeKind.Utc)));
}
