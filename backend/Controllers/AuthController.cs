using System.IdentityModel.Tokens.Jwt;
using System.Security.Cryptography;
using System.Security.Claims;
using System.Text;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.AspNetCore.RateLimiting;
using HumanitarianPlatform.API.Services;
using Microsoft.Extensions.Options;

namespace HumanitarianPlatform.API.Controllers;

[Route("api/[controller]")]
[ApiController]
[Authorize]
public class AuthController : ControllerBase
{
    private readonly ApplicationDbContext _context;
    private readonly IConfiguration _configuration;
    private readonly UserManager<User> _userManager;
    private readonly RoleManager<IdentityRole<Guid>> _roleManager;
    private readonly ISmtpMailSender _mailSender;
    private readonly SmtpSettings _smtpSettings;

    public AuthController(
        ApplicationDbContext context,
        IConfiguration configuration,
        UserManager<User> userManager,
        RoleManager<IdentityRole<Guid>> roleManager,
        ISmtpMailSender mailSender,
        IOptions<SmtpSettings> smtpSettings)
    {
        _context = context;
        _configuration = configuration;
        _userManager = userManager;
        _roleManager = roleManager;
        _mailSender = mailSender;
        _smtpSettings = smtpSettings.Value;
    }

    [AllowAnonymous]
    [HttpPost("register")]
    public async Task<ActionResult> Register([FromBody] RegisterRequestDto request)
    {
        if (request is null)
        {
            return BadRequest("Request body is required.");
        }

        if (string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrWhiteSpace(request.Password))
        {
            return BadRequest("Email and password are required.");
        }

        var normalizedEmail = request.Email.Trim();
        if (!Enum.TryParse<UserRole>(request.Role, true, out var role) ||
            role is not (UserRole.Coordinator or UserRole.ShelterManager or UserRole.FieldVolunteer or UserRole.Citizen or UserRole.Donor))
        {
            return BadRequest("Role must be Coordinator, ShelterManager, FieldVolunteer, Citizen, or Donor.");
        }
        var roleName = role.ToString();
        var verificationCode = RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
        var verificationCodeHash = HashVerificationCode(verificationCode);
        var verificationSentAt = DateTime.UtcNow;

        if (role == UserRole.FieldVolunteer &&
            (string.IsNullOrWhiteSpace(request.FullName) || string.IsNullOrWhiteSpace(request.ContactNumber)))
        {
            return BadRequest("Full name and contact number are required for FieldVolunteer registration.");
        }

        if (await _context.Users.AnyAsync(u => u.Email == normalizedEmail))
        {
            return Conflict("A user with this email already exists.");
        }

        var strategy = _context.Database.CreateExecutionStrategy();
        var roleAssignmentSucceeded = await strategy.ExecuteAsync(async () =>
        {
            await using var transaction = await _context.Database.BeginTransactionAsync();
            try
            {
                if (await _roleManager.FindByNameAsync(roleName) is null)
                {
                    var roleCreateResult = await _roleManager.CreateAsync(new IdentityRole<Guid>
                    {
                        Name = roleName,
                        NormalizedName = roleName.ToUpperInvariant()
                    });
                    if (!roleCreateResult.Succeeded)
                    {
                        await transaction.RollbackAsync();
                        return false;
                    }
                }

                var user = new User
                {
                    Email = normalizedEmail,
                    UserName = normalizedEmail,
                    PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
                    SecurityStamp = Guid.NewGuid().ToString(),
                    Role = role,
                    IsActive = true,
                    EmailConfirmed = false,
                    EmailVerificationCodeHash = verificationCodeHash,
                    EmailVerificationCodeExpiresAt = verificationSentAt.AddMinutes(10),
                    EmailVerificationLastSentAt = verificationSentAt
                };

                _context.Users.Add(user);
                await _context.SaveChangesAsync();

                var roleResult = await _userManager.AddToRoleAsync(user, roleName);
                if (!roleResult.Succeeded)
                {
                    await transaction.RollbackAsync();
                    return false;
                }

                if (role == UserRole.FieldVolunteer)
                {
                    _context.Volunteers.Add(new Volunteer
                    {
                        UserId = user.Id,
                        FullName = request.FullName.Trim(),
                        ContactNumber = request.ContactNumber.Trim(),
                        Skills = request.Skills?.Trim() ?? string.Empty,
                        Certifications = request.Certifications?.Trim(),
                        IsVerified = false,
                        IsAvailable = true,
                        Latitude = request.Latitude ?? 0,
                        Longitude = request.Longitude ?? 0,
                        AvailableShift = request.AvailableShift?.Trim(),
                        ProfilePhotoUrl = request.ProfilePhotoUrl?.Trim()
                    });
                    await _context.SaveChangesAsync();
                }

                await transaction.CommitAsync();
                return true;
            }
            catch
            {
                await transaction.RollbackAsync();
                throw;
            }
        });

        if (!roleAssignmentSucceeded)
        {
            return Problem("The user was created, but the requested role could not be assigned.");
        }

        await SendVerificationCodeAsync(normalizedEmail, verificationCode, HttpContext.RequestAborted);

        return Ok(new
        {
            message = "Registration successful. Please check your email for the 6-digit verification code.",
            requiresEmailVerification = true
        });
    }

    [AllowAnonymous]
    [HttpPost("verify-email")]
    public async Task<ActionResult> VerifyEmail([FromBody] VerifyEmailRequestDto request)
    {
        if (string.IsNullOrWhiteSpace(request.Email) ||
            string.IsNullOrEmpty(request.Code) ||
            request.Code.Length != 6 ||
            !request.Code.All(char.IsAsciiDigit))
        {
            return BadRequest(new { message = "A valid email address and 6-digit verification code are required." });
        }

        var normalizedEmail = request.Email.Trim();
        var user = await _context.Users.SingleOrDefaultAsync(candidate => candidate.Email == normalizedEmail);
        if (user is null || user.EmailConfirmed || user.EmailVerificationCodeHash is null ||
            user.EmailVerificationCodeExpiresAt is null ||
            user.EmailVerificationCodeExpiresAt <= DateTime.UtcNow ||
            !VerificationCodeMatches(request.Code, user.EmailVerificationCodeHash))
        {
            return BadRequest(new { message = "The verification code is invalid or has expired." });
        }

        user.EmailConfirmed = true;
        user.EmailVerificationCodeHash = null;
        user.EmailVerificationCodeExpiresAt = null;
        await _context.SaveChangesAsync();

        return Ok(new { message = "Email verified successfully." });
    }

    [AllowAnonymous]
    [HttpPost("resend-verification-code")]
    public async Task<ActionResult> ResendVerificationCode([FromBody] ResendVerificationCodeRequestDto request)
    {
        if (string.IsNullOrWhiteSpace(request.Email))
        {
            return BadRequest(new { message = "Email is required." });
        }

        var normalizedEmail = request.Email.Trim();
        var user = await _context.Users.SingleOrDefaultAsync(candidate => candidate.Email == normalizedEmail);
        if (user is null || user.EmailConfirmed)
        {
            return BadRequest(new { message = "No pending email verification was found for this address." });
        }

        var now = DateTime.UtcNow;
        if (user.EmailVerificationLastSentAt is DateTime lastSentAt &&
            lastSentAt.AddSeconds(60) > now)
        {
            Response.Headers.RetryAfter = Math.Ceiling((lastSentAt.AddSeconds(60) - now).TotalSeconds).ToString();
            return StatusCode(StatusCodes.Status429TooManyRequests, new
            {
                message = "Please wait 60 seconds before requesting another verification code."
            });
        }

        var verificationCode = RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
        user.EmailVerificationCodeHash = HashVerificationCode(verificationCode);
        user.EmailVerificationCodeExpiresAt = now.AddMinutes(10);
        user.EmailVerificationLastSentAt = now;
        await _context.SaveChangesAsync();
        await SendVerificationCodeAsync(normalizedEmail, verificationCode, HttpContext.RequestAborted);

        return Ok(new { message = "A new verification code has been sent to your email." });
    }

    [AllowAnonymous]
    [EnableRateLimiting("FixedWindowPerIp")]
    [HttpPost("login")]
    public async Task<ActionResult<AuthResponseDto>> Login([FromBody] LoginRequestDto request)
    {
        if (request is null)
        {
            return BadRequest("Request body is required.");
        }

        var normalizedEmail = request.Email.Trim();
        var user = await _context.Users.SingleOrDefaultAsync(u => u.Email == normalizedEmail);

        if (user == null || !user.IsActive)
        {
            return Unauthorized("Invalid credentials or inactive account.");
        }

        if (!user.EmailConfirmed)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new
            {
                message = "Please verify your email address before signing in."
            });
        }

        if (!BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
        {
            return Unauthorized("Invalid credentials.");
        }

        var roles = await _userManager.GetRolesAsync(user);
        var token = GenerateJwtToken(user, roles);

        return Ok(new AuthResponseDto(token, user.Email ?? string.Empty, user.Role.ToString()));
    }

    private string GenerateJwtToken(User user, IEnumerable<string> roles)
    {
        var jwtSettings = _configuration.GetSection("Jwt");
        var keyString = jwtSettings["Key"] ?? throw new InvalidOperationException("JWT key is not configured.");
        var issuer = jwtSettings["Issuer"] ?? "HumanitarianPlatform.API";
        var audience = jwtSettings["Audience"] ?? "HumanitarianPlatform.API";

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(keyString));
        var credentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var authClaims = new List<Claim>
        {
            new Claim(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new Claim(JwtRegisteredClaimNames.Email, user.Email ?? string.Empty),
            new Claim(ClaimTypes.Role, user.Role.ToString()),
            new Claim(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString())
        };
        authClaims.AddRange(roles.Select(role => new Claim(ClaimTypes.Role, role)));

        var token = new JwtSecurityToken(
            issuer: issuer,
            audience: audience,
            claims: authClaims,
            expires: DateTime.UtcNow.AddHours(2),
            signingCredentials: credentials);

        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    private Task SendVerificationCodeAsync(string email, string code, CancellationToken cancellationToken) =>
        _mailSender.SendAsync(
            _smtpSettings,
            email,
            "Your Human Aid email verification code",
            $"Your 6-digit email verification code is {code}. It expires in 10 minutes.",
            cancellationToken);

    private static string HashVerificationCode(string code) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(code)));

    private static bool VerificationCodeMatches(string code, string storedHash)
    {
        var storedHashBytes = Encoding.ASCII.GetBytes(storedHash);
        var providedHashBytes = Encoding.ASCII.GetBytes(HashVerificationCode(code));
        return storedHashBytes.Length == providedHashBytes.Length &&
            CryptographicOperations.FixedTimeEquals(storedHashBytes, providedHashBytes);
    }
}