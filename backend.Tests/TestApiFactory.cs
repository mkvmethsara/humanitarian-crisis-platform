using System.IdentityModel.Tokens.Jwt;
using System.Collections.Concurrent;
using System.Security.Claims;
using System.Text;
using System.Text.RegularExpressions;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.InMemory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.IdentityModel.Tokens;

namespace HumanitarianPlatform.Tests;

internal sealed class TestApiFactory : WebApplicationFactory<Program>
{
    public const string JwtIssuer = "HumanitarianPlatform.Tests";
    public const string JwtAudience = "HumanitarianPlatform.Tests";
    public const string BootstrapCoordinatorEmail = "primary-coordinator@example.com";
    private const string JwtKey = "HumanitarianPlatform.Test.Signing.Key.1234567890";
    public FakeSmtpMailSender SmtpMailSender { get; } = new();
    public FakeEmailNotificationService EmailNotificationService { get; } = new();

    static TestApiFactory()
    {
        Environment.SetEnvironmentVariable("ASPNETCORE_ENVIRONMENT", "Testing");
        Environment.SetEnvironmentVariable(
            "ConnectionStrings__DefaultConnection",
            "Server=(local);Database=HumanitarianTests;Trusted_Connection=True;");
        Environment.SetEnvironmentVariable("Jwt__Key", JwtKey);
        Environment.SetEnvironmentVariable("Jwt__Issuer", JwtIssuer);
        Environment.SetEnvironmentVariable("Jwt__Audience", JwtAudience);
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.ConfigureAppConfiguration((_, configuration) =>
        {
            configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:DefaultConnection"] = "Server=(local);Database=HumanitarianTests;Trusted_Connection=True;",
                ["Jwt:Key"] = JwtKey,
                ["Jwt:Issuer"] = JwtIssuer,
                ["Jwt:Audience"] = JwtAudience,
                ["BootstrapCoordinator:Email"] = BootstrapCoordinatorEmail
            });
        });

        builder.ConfigureServices(services =>
        {
            var databaseName = $"HumanitarianTests-{Guid.NewGuid():N}";
            services.RemoveAll<ISmtpMailSender>();
            services.AddSingleton<ISmtpMailSender>(SmtpMailSender);
            services.RemoveAll<IEmailNotificationService>();
            services.AddSingleton<IEmailNotificationService>(EmailNotificationService);
            services.RemoveAll<IDbContextOptionsConfiguration<ApplicationDbContext>>();
            services.RemoveAll<DbContextOptions<ApplicationDbContext>>();
            services.RemoveAll<ApplicationDbContext>();
            services.AddDbContext<ApplicationDbContext>(options =>
                options.UseInMemoryDatabase(databaseName)
                    .ConfigureWarnings(warnings =>
                        warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning)));
        });
    }

    public static string CreateToken(string? role = null, Guid? userId = null, string? email = null)
    {
        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, (userId ?? Guid.NewGuid()).ToString()),
            new(JwtRegisteredClaimNames.Email, email ?? "test@example.com"),
            new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString())
        };
        if (role is not null)
        {
            claims.Add(new Claim(ClaimTypes.Role, role));
        }

        var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(JwtKey));
        var signingCredentials = new SigningCredentials(signingKey, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            issuer: JwtIssuer,
            audience: JwtAudience,
            claims: claims,
            expires: DateTime.UtcNow.AddMinutes(5),
            signingCredentials: signingCredentials);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}

internal sealed class FakeEmailNotificationService : IEmailNotificationService
{
    private static readonly Regex CodePattern = new(@"\b\d{6}\b", RegexOptions.Compiled);
    private readonly ConcurrentDictionary<string, string> _sentCodes = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, string> _sentBodies = new(StringComparer.OrdinalIgnoreCase);

    public Task SendAsync(
        string idempotencyKey,
        string recipientEmail,
        string subject,
        string eventType,
        string body,
        CancellationToken cancellationToken = default,
        string preferredLanguage = "en")
    {
        var match = CodePattern.Match(body);
        if (!match.Success)
        {
            throw new InvalidOperationException("The notification email did not contain a 6-digit code.");
        }

        _sentCodes[recipientEmail] = match.Value;
        _sentBodies[recipientEmail] = body;
        return Task.CompletedTask;
    }

    public async Task<bool> SendOnboardingInvitationAsync(
        string idempotencyKey,
        string recipientEmail,
        string recipientName,
        string invitedBy,
        string role,
        string setupCode,
        string setupUrl,
        CancellationToken cancellationToken = default)
    {
        await SendAsync(
            idempotencyKey,
            recipientEmail,
            "Your Human Aid account",
            "UserOnboarding",
            $"Hello {recipientName}. {invitedBy} invited you as {role}. Setup code: {setupCode}. Set your password at {setupUrl}.",
            cancellationToken);
        return true;
    }

    public string GetLatestCode(string email) =>
        _sentCodes.TryGetValue(email, out var code)
            ? code
            : throw new InvalidOperationException($"No notification code was sent to {email}.");

    public string GetLatestBody(string email) =>
        _sentBodies.TryGetValue(email, out var body)
            ? body
            : throw new InvalidOperationException($"No notification email was sent to {email}.");
}

internal sealed class FakeSmtpMailSender : ISmtpMailSender
{
    private static readonly Regex CodePattern = new(@"\b\d{6}\b", RegexOptions.Compiled);
    private readonly ConcurrentDictionary<string, string> _sentCodes = new(StringComparer.OrdinalIgnoreCase);

    public Task SendAsync(
        SmtpSettings settings,
        string recipientEmail,
        string subject,
        string body,
        CancellationToken cancellationToken)
    {
        var match = CodePattern.Match(body);
        if (!match.Success)
        {
            throw new InvalidOperationException("The verification email did not contain a 6-digit code.");
        }

        _sentCodes[recipientEmail] = match.Value;
        return Task.CompletedTask;
    }

    public string GetLatestCode(string email) =>
        _sentCodes.TryGetValue(email, out var code)
            ? code
            : throw new InvalidOperationException($"No verification code was sent to {email}.");
}
