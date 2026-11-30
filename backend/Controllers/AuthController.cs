using System.IdentityModel.Tokens.Jwt;
using System.Net;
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
    private readonly IEmailNotificationService _emailNotificationService;
    private readonly SmtpSettings _smtpSettings;

    public AuthController(
        ApplicationDbContext context,
        IConfiguration configuration,
        UserManager<User> userManager,
        RoleManager<IdentityRole<Guid>> roleManager,
        ISmtpMailSender mailSender,
        IEmailNotificationService emailNotificationService,
        IOptions<SmtpSettings> smtpSettings)
    {
        _context = context;
        _configuration = configuration;
        _userManager = userManager;
        _roleManager = roleManager;
        _mailSender = mailSender;
        _emailNotificationService = emailNotificationService;
        _smtpSettings = SmtpSettings.FromConfiguration(configuration, smtpSettings.Value);
    }

    [AllowAnonymous]
    [HttpPost("register")]
    public async Task<ActionResult> Register([FromBody] RegisterRequestDto request)
    {
        if (request is null)
        {
            return BadRequest("Request body is required.");
        }

        if (string.Equals(
            request.Role?.Trim(),
            nameof(UserRole.Coordinator),
            StringComparison.OrdinalIgnoreCase))
        {
            return StatusCode(StatusCodes.Status403Forbidden, new
            {
                message = "Coordinator accounts cannot be self-registered. An existing Coordinator must onboard you from Administration."
            });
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
        var verificationCode = OtpCodeHelper.GenerateSixDigitCode();
        var verificationCodeHash = OtpCodeHelper.Hash(verificationCode);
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
                    EmailVerificationCodeExpiresAt = OtpCodeHelper.ExpiresAt(verificationSentAt),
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

        await SendVerificationCodeAsync(
            normalizedEmail,
            request.FullName,
            verificationCode,
            HttpContext.RequestAborted);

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

        var verificationCode = OtpCodeHelper.GenerateSixDigitCode();
        user.EmailVerificationCodeHash = OtpCodeHelper.Hash(verificationCode);
        user.EmailVerificationCodeExpiresAt = OtpCodeHelper.ExpiresAt(now);
        user.EmailVerificationLastSentAt = now;
        await _context.SaveChangesAsync();
        var fullName = await _context.Volunteers
            .Where(candidate => candidate.UserId == user.Id)
            .Select(candidate => candidate.FullName)
            .FirstOrDefaultAsync()
            ?? await _context.HouseholdProfiles
                .Where(candidate => candidate.UserId == user.Id)
                .Select(candidate => candidate.FullName)
                .FirstOrDefaultAsync();
        await SendVerificationCodeAsync(
            normalizedEmail,
            fullName ?? string.Empty,
            verificationCode,
            HttpContext.RequestAborted);

        return Ok(new { message = "A new verification code has been sent to your email." });
    }

    [AllowAnonymous]
    [HttpPost("forgot-password")]
    public async Task<ActionResult> ForgotPassword(
        [FromBody] ForgotPasswordRequestDto request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Email))
        {
            return BadRequest(new { message = "Email is required." });
        }

        var normalizedEmail = request.Email.Trim();
        var normalizedEmailUpper = normalizedEmail.ToUpperInvariant();
        var user = await _context.Users.SingleOrDefaultAsync(
            candidate =>
                candidate.NormalizedEmail == normalizedEmailUpper ||
                (candidate.Email != null && candidate.Email.ToUpper() == normalizedEmailUpper),
            cancellationToken);
        if (user is null || !user.EmailConfirmed)
        {
            return BadRequest(new { message = "No verified account found with this email address." });
        }

        var recipientEmail = user.Email ?? normalizedEmail;
        var now = DateTime.UtcNow;
        if (user.PasswordResetSentAt is DateTime lastSentAt &&
            user.PasswordResetCodeExpiresAt is DateTime expiresAt &&
            expiresAt > now &&
            lastSentAt.AddMinutes(2) > now)
        {
            Response.Headers.RetryAfter = Math.Ceiling((lastSentAt.AddMinutes(2) - now).TotalSeconds).ToString();
            return StatusCode(StatusCodes.Status429TooManyRequests, new
            {
                message = "Please wait until the current reset code expires before requesting another."
            });
        }

        var code = OtpCodeHelper.GenerateSixDigitCode();
        user.PasswordResetCodeHash = OtpCodeHelper.Hash(code);
        user.PasswordResetCodeExpiresAt = OtpCodeHelper.ExpiresAt(now);
        user.PasswordResetSentAt = now;
        await _context.SaveChangesAsync(cancellationToken);

        await _emailNotificationService.SendAsync(
            $"password-reset:{user.Id}:{Guid.NewGuid():N}",
            recipientEmail,
            "Your Human Aid password reset code",
            "PasswordReset",
            CreatePasswordResetEmailBody(recipientEmail, code),
            cancellationToken);

        return Ok(new
        {
            message = "A password reset code has been sent to your email address.",
            maskedEmail = MaskEmail(recipientEmail)
        });
    }

    [AllowAnonymous]
    [HttpPost("verify-reset-code")]
    public async Task<ActionResult> VerifyResetCode(
        [FromBody] VerifyPasswordResetCodeRequestDto request,
        CancellationToken cancellationToken)
    {
        if (!IsValidResetCodeRequest(request.Email, request.Code))
        {
            return BadRequest(new { message = "A valid email address and 6-digit reset code are required." });
        }

        var user = await FindUserWithValidResetCodeAsync(request.Email, request.Code, cancellationToken);
        return user is null
            ? BadRequest(new { message = "The reset code is invalid or has expired." })
            : Ok(new { message = "Reset code verified successfully." });
    }

    [AllowAnonymous]
    [HttpPost("reset-password")]
    public async Task<ActionResult> ResetPassword(
        [FromBody] ResetPasswordRequestDto request,
        CancellationToken cancellationToken)
    {
        if (!IsValidResetCodeRequest(request.Email, request.Code))
        {
            return BadRequest(new { message = "A valid email address and 6-digit reset code are required." });
        }

        if (!IsValidPassword(request.NewPassword))
        {
            return BadRequest(new
            {
                message = "Password must be 8–128 characters and include uppercase and lowercase letters, a number, and a symbol."
            });
        }

        var user = await FindUserWithValidResetCodeAsync(request.Email, request.Code, cancellationToken);
        if (user is null)
        {
            return BadRequest(new { message = "The reset code is invalid or has expired." });
        }

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.NewPassword);
        user.PasswordResetCodeHash = null;
        user.PasswordResetCodeExpiresAt = null;
        user.PasswordResetSentAt = null;
        await _context.SaveChangesAsync(cancellationToken);

        return Ok(new { message = "Your password has been reset successfully." });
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

    private Task SendVerificationCodeAsync(
        string email,
        string fullName,
        string code,
        CancellationToken cancellationToken) =>
        _mailSender.SendAsync(
            _smtpSettings,
            email,
            "Your Human Aid email verification code",
            CreateVerificationEmailBody(email, fullName, code),
            cancellationToken);

    private static string CreateVerificationEmailBody(string email, string fullName, string code)
    {
        var encodedName = WebUtility.HtmlEncode(
            string.IsNullOrWhiteSpace(fullName) ? "there" : fullName.Trim());
        var encodedEmail = WebUtility.HtmlEncode(email);

        return $"""
            <!DOCTYPE html>
            <html lang="en">
            <head>
              <meta charset="UTF-8">
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
              <title>Your Human Aid email verification code</title>
            </head>
            <body style="margin:0;padding:24px 12px;background-color:#0b1120;font-family:Arial,Helvetica,sans-serif;color:#ffffff;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;background-color:#0b1120;">
                <tr>
                  <td align="center" style="padding:0;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;max-width:520px;border-collapse:separate;border-spacing:0;background-color:#0f1d2e;border-radius:16px;overflow:hidden;">
                      <tr>
                        <td align="center" style="padding:28px 24px 20px;">
                          <div style="font-size:26px;line-height:32px;font-weight:bold;letter-spacing:1px;color:#ffffff;">HUMAN AID</div>
                          <div style="padding-top:6px;font-size:14px;line-height:20px;color:#cbd5e1;">Humanitarian Crisis Response Platform</div>
                        </td>
                      </tr>
                      <tr>
                        <td style="padding:0 20px;">
                          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:separate;border-spacing:0;background-color:#0d9488;border-radius:10px;">
                            <tr>
                              <td align="center" style="padding:14px 12px;font-size:18px;line-height:24px;font-weight:bold;color:#ffffff;">Your Verification Code</td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                      <tr>
                        <td style="padding:24px 24px 20px;font-size:16px;line-height:24px;color:#ffffff;">
                          <p style="margin:0 0 12px;">Hi {encodedName},</p>
                          <p style="margin:0 0 20px;color:#cbd5e1;">Thank you for registering on the Human Aid platform.</p>
                          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:separate;border-spacing:0;background-color:#070d17;border:2px dashed #2dd4bf;border-radius:12px;">
                            <tr>
                              <td align="center" style="padding:20px 16px;">
                                <div style="font-size:12px;line-height:18px;font-weight:bold;letter-spacing:1px;color:#cbd5e1;">VERIFICATION CODE</div>
                                <div style="padding:8px 0 12px;font-family:Consolas,'Courier New',monospace;font-size:32px;line-height:40px;font-weight:bold;letter-spacing:6px;color:#34d399;">{code}</div>
                                <div style="font-size:14px;line-height:21px;color:#cbd5e1;">Account: {encodedEmail}</div>
                                <div style="font-size:14px;line-height:21px;color:#cbd5e1;">Expires in: 2 minutes</div>
                              </td>
                            </tr>
                          </table>
                          <p style="margin:20px 0 0;color:#cbd5e1;">Enter this 6-digit code on the registration screen to verify your email address and activate your Human Aid account. If you did not register for Human Aid, you can safely ignore this email.</p>
                        </td>
                      </tr>
                      <tr>
                        <td style="padding:0 20px 20px;">
                          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:separate;border-spacing:0;background-color:#132a3e;border:1px solid #0d9488;border-radius:10px;">
                            <tr>
                              <td align="center" style="padding:14px 12px;font-size:13px;line-height:20px;color:#cbd5e1;">
                                <div style="font-weight:bold;color:#ffffff;">Human Aid &bull; Humanitarian Crisis Platform</div>
                                <div style="padding-top:4px;">Automated security message &mdash; please do not reply.</div>
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </body>
            </html>
            """;
    }

    private async Task<User?> FindUserWithValidResetCodeAsync(
        string email,
        string code,
        CancellationToken cancellationToken)
    {
        var normalizedEmail = email.Trim();
        var user = await _context.Users.SingleOrDefaultAsync(
            candidate => candidate.Email == normalizedEmail,
            cancellationToken);
        return user is not null &&
            user.PasswordResetCodeHash is not null &&
            user.PasswordResetCodeExpiresAt is DateTime expiresAt &&
            expiresAt > DateTime.UtcNow &&
            VerificationCodeMatches(code, user.PasswordResetCodeHash)
                ? user
                : null;
    }

    private static bool IsValidResetCodeRequest(string email, string code) =>
        !string.IsNullOrWhiteSpace(email) &&
        !string.IsNullOrEmpty(code) &&
        code.Length == 6 &&
        code.All(char.IsAsciiDigit);

    private static bool IsValidPassword(string? password) =>
        password is { Length: >= 8 and <= 128 } &&
        password.Any(char.IsUpper) &&
        password.Any(char.IsLower) &&
        password.Any(char.IsDigit) &&
        password.Any(character => !char.IsLetterOrDigit(character));

    private static string MaskEmail(string email)
    {
        var separator = email.LastIndexOf('@');
        if (separator <= 0)
        {
            return email;
        }

        var localPart = email[..separator];
        var maskedLocalPart = localPart.Length switch
        {
            0 => string.Empty,
            1 => "*",
            2 => $"{localPart[0]}*",
            _ => $"{localPart[0]}{new string('*', localPart.Length - 2)}{localPart[^1]}"
        };
        return $"{maskedLocalPart}{email[separator..]}";
    }

    private static string CreatePasswordResetEmailBody(string email, string code)
    {
        var encodedEmail = WebUtility.HtmlEncode(email);

        return $"""
            <!DOCTYPE html>
            <html lang="en">
            <head>
              <meta charset="UTF-8">
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
              <title>Your Human Aid password reset code</title>
            </head>
            <body style="margin:0;padding:24px 12px;background-color:#0b1120;font-family:Arial,Helvetica,sans-serif;color:#ffffff;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;background-color:#0b1120;">
                <tr><td align="center">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;max-width:520px;border-collapse:separate;border-spacing:0;background-color:#0f1d2e;border-radius:16px;overflow:hidden;">
                    <tr><td align="center" style="padding:28px 24px 20px;">
                      <div style="font-size:26px;line-height:32px;font-weight:bold;letter-spacing:1px;color:#ffffff;">HUMAN AID</div>
                      <div style="padding-top:6px;font-size:14px;line-height:20px;color:#cbd5e1;">Humanitarian Crisis Response Platform</div>
                    </td></tr>
                    <tr><td style="padding:0 20px;"><table role="presentation" width="100%" style="border-collapse:separate;border-spacing:0;background-color:#0d9488;border-radius:10px;">
                      <tr><td align="center" style="padding:14px 12px;font-size:18px;line-height:24px;font-weight:bold;color:#ffffff;">Password Reset Code</td></tr>
                    </table></td></tr>
                    <tr><td style="padding:24px;font-size:16px;line-height:24px;color:#ffffff;">
                      <p style="margin:0 0 16px;color:#cbd5e1;">Use this 6-digit code to reset your Human Aid password.</p>
                      <table role="presentation" width="100%" style="border-collapse:separate;border-spacing:0;background-color:#070d17;border:2px dashed #2dd4bf;border-radius:12px;">
                        <tr><td align="center" style="padding:20px 16px;">
                          <div style="font-size:12px;line-height:18px;font-weight:bold;letter-spacing:1px;color:#cbd5e1;">RESET CODE</div>
                          <div style="padding:8px 0 12px;font-family:Consolas,'Courier New',monospace;font-size:32px;line-height:40px;font-weight:bold;letter-spacing:6px;color:#34d399;">{code}</div>
                          <div style="font-size:14px;line-height:21px;color:#cbd5e1;">Account: {encodedEmail}</div>
                          <div style="font-size:14px;line-height:21px;color:#cbd5e1;">Expires in: 2 minutes</div>
                        </td></tr>
                      </table>
                      <p style="margin:20px 0 0;color:#cbd5e1;">If you did not request a password reset, you can safely ignore this email.</p>
                    </td></tr>
                  </table>
                </td></tr>
              </table>
            </body>
            </html>
            """;
    }

    private static bool VerificationCodeMatches(string code, string storedHash)
    {
        var storedHashBytes = Encoding.ASCII.GetBytes(storedHash);
        var providedHashBytes = Encoding.ASCII.GetBytes(OtpCodeHelper.Hash(code));
        return storedHashBytes.Length == providedHashBytes.Length &&
            CryptographicOperations.FixedTimeEquals(storedHashBytes, providedHashBytes);
    }
}