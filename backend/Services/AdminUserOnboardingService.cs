using System.Security.Cryptography;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Services;

public sealed class AdminUserOnboardingService : IAdminUserOnboardingService
{
    private readonly ApplicationDbContext _context;
    private readonly UserManager<User> _userManager;
    private readonly IEmailNotificationService _emailNotificationService;
    private readonly IWebHostEnvironment _environment;
    private readonly IConfiguration _configuration;
    private readonly ILogger<AdminUserOnboardingService> _logger;

    public AdminUserOnboardingService(
        ApplicationDbContext context,
        UserManager<User> userManager,
        IEmailNotificationService emailNotificationService,
        IWebHostEnvironment environment,
        IConfiguration configuration,
        ILogger<AdminUserOnboardingService> logger)
    {
        _context = context;
        _userManager = userManager;
        _emailNotificationService = emailNotificationService;
        _environment = environment;
        _configuration = configuration;
        _logger = logger;
    }

    public async Task<AdminUserOnboardingResponse?> OnboardAsync(
        CreateAdminUserRequest request,
        UserRole role,
        string actorEmail,
        string frontendOrigin,
        CancellationToken cancellationToken)
    {
        var fullName = request.FullName.Trim();
        var email = request.Email.Trim();
        var inviter = string.IsNullOrWhiteSpace(actorEmail) ? "An existing Coordinator" : actorEmail;
        var normalizedEmail = email.ToUpperInvariant();
        var existingUser = await _context.Users.AnyAsync(
            user => user.NormalizedEmail == normalizedEmail ||
                (user.Email != null && user.Email.ToUpper() == normalizedEmail),
            cancellationToken);
        if (existingUser)
        {
            return null;
        }

        var setupCode = OtpCodeHelper.GenerateSixDigitCode();
        var now = DateTime.UtcNow;
        var expiresAt = OtpCodeHelper.ExpiresAt(now);
        var temporaryPassword = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        var user = new User
        {
            Id = Guid.NewGuid(),
            Email = email,
            NormalizedEmail = normalizedEmail,
            UserName = email,
            NormalizedUserName = normalizedEmail,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(temporaryPassword),
            SecurityStamp = Guid.NewGuid().ToString(),
            Role = role,
            IsActive = true,
            EmailConfirmed = true,
            PasswordResetCodeHash = OtpCodeHelper.Hash(setupCode),
            PasswordResetCodeExpiresAt = expiresAt,
            PasswordResetSentAt = now
        };

        var strategy = _context.Database.CreateExecutionStrategy();
        try
        {
            await strategy.ExecuteAsync(async () =>
            {
                await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
                _context.Users.Add(user);
                await _context.SaveChangesAsync(cancellationToken);

                var roleResult = await _userManager.AddToRoleAsync(user, role.ToString());
                if (!roleResult.Succeeded)
                {
                    throw new InvalidOperationException(
                        $"Unable to assign the {role} role: {string.Join("; ", roleResult.Errors.Select(error => error.Description))}");
                }

                _context.AuditLogs.Add(new AuditLog
                {
                    AssistanceRequestId = Guid.Empty,
                    Action = "UserOnboarded",
                    OldValue = string.Empty,
                    NewValue = $"{email}; role: {role}",
                    UserEmail = actorEmail,
                    Timestamp = now
                });
                await _context.SaveChangesAsync(cancellationToken);
                await transaction.CommitAsync(cancellationToken);
            });
        }
        catch (DbUpdateException)
        {
            var duplicateCreatedConcurrently = await _context.Users.AnyAsync(
                candidate => candidate.NormalizedEmail == normalizedEmail ||
                    (candidate.Email != null && candidate.Email.ToUpper() == normalizedEmail),
                cancellationToken);
            if (duplicateCreatedConcurrently)
            {
                return null;
            }

            throw;
        }

        var setupUrl =
            $"{frontendOrigin.TrimEnd('/')}/forgot-password?email={Uri.EscapeDataString(email)}" +
            $"&setup=1&expires={new DateTimeOffset(expiresAt, TimeSpan.Zero).ToUnixTimeSeconds()}";
        var emailSent = false;
        try
        {
            emailSent = await _emailNotificationService.SendOnboardingInvitationAsync(
                $"user-onboarding:{user.Id}:{Guid.NewGuid():N}",
                email,
                fullName,
                inviter,
                role.ToString(),
                setupCode,
                setupUrl,
                cancellationToken);
        }
        catch (Exception exception) when (
            exception is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
        {
            _logger.LogError(exception, "Unable to deliver onboarding invitation to {RecipientEmail}.", email);
        }

        var notice = emailSent
            ? "The onboarding email with the password setup code was sent."
            : "The account was created, but the onboarding email could not be sent. A fresh setup code can be requested from the password reset page after the current code expires.";
        if (!emailSent && _environment.IsDevelopment())
        {
            _logger.LogWarning(
                "Development-only setup code for {RecipientEmail}: {SetupCode}",
                email,
                setupCode);
        }

        var responseUser = new AdminUserResponse(
            user.Id,
            user.Email,
            user.UserName,
            user.Role.ToString(),
            user.IsActive,
            BootstrapCoordinatorIdentity.IsPrimaryCoordinator(user.Email, _configuration, _environment));
        return new AdminUserOnboardingResponse(responseUser, emailSent, notice);
    }
}
