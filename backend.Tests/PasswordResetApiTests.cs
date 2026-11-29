using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class PasswordResetApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task ForgotPassword_UnknownEmailReturnsNotFound()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/Auth/forgot-password", new
        {
            email = "unknown@example.com"
        });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(
            "No verified account found with this email address.",
            json.RootElement.GetProperty("message").GetString());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ForgotPassword_UnverifiedEmailReturnsBadRequest()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var email = await CreateUser(factory, emailConfirmed: false);

        var response = await client.PostAsJsonAsync("/api/Auth/forgot-password", new { email });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(
            "No verified account found with this email address.",
            json.RootElement.GetProperty("message").GetString());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ForgotPassword_RegisteredEmailSendsHashedCodeAndMaskedAddress()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var email = await CreateUser(factory);

        var response = await client.PostAsJsonAsync(
            "/api/Auth/forgot-password",
            new { email = email.ToUpperInvariant() });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal("r**********t@example.com", json.RootElement.GetProperty("maskedEmail").GetString());
        var code = factory.EmailNotificationService.GetLatestCode(email);
        var emailBody = factory.EmailNotificationService.GetLatestBody(email);
        Assert.Contains(code, emailBody);
        Assert.Contains("Expires in: 2 minutes", emailBody);
        Assert.Contains("#0b1120", emailBody);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var user = await context.Users.SingleAsync(candidate => candidate.Email == email);
        Assert.NotEqual(code, user.PasswordResetCodeHash);
        Assert.Equal(64, user.PasswordResetCodeHash?.Length);
        Assert.True(user.PasswordResetCodeExpiresAt > DateTime.UtcNow);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task VerifyResetCode_RejectsWrongCodeAndKeepsValidCodeAvailable()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var email = await CreateUser(factory);
        await RequestResetCode(client, email);
        var code = factory.EmailNotificationService.GetLatestCode(email);
        var wrongCode = code[0] == '9' ? $"8{code[1..]}" : $"{(char)(code[0] + 1)}{code[1..]}";

        var invalidResponse = await client.PostAsJsonAsync("/api/Auth/verify-reset-code", new
        {
            email,
            code = wrongCode
        });
        Assert.Equal(HttpStatusCode.BadRequest, invalidResponse.StatusCode);

        var validResponse = await client.PostAsJsonAsync("/api/Auth/verify-reset-code", new { email, code });
        Assert.Equal(HttpStatusCode.OK, validResponse.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var user = await context.Users.SingleAsync(candidate => candidate.Email == email);
        Assert.NotNull(user.PasswordResetCodeHash);
        Assert.NotNull(user.PasswordResetCodeExpiresAt);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task VerifyResetCode_RejectsExpiredCode()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var email = await CreateUser(factory);
        await RequestResetCode(client, email);
        var code = factory.EmailNotificationService.GetLatestCode(email);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var user = await context.Users.SingleAsync(candidate => candidate.Email == email);
            user.PasswordResetCodeExpiresAt = DateTime.UtcNow.AddMinutes(-1);
            await context.SaveChangesAsync();
        }

        var response = await client.PostAsJsonAsync("/api/Auth/verify-reset-code", new { email, code });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ResetPassword_UpdatesPasswordAndAllowsLoginWithNewPassword()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var email = await CreateUser(factory);
        await RequestResetCode(client, email);
        var code = factory.EmailNotificationService.GetLatestCode(email);

        var invalidPasswordResponse = await client.PostAsJsonAsync("/api/Auth/reset-password", new
        {
            email,
            code,
            newPassword = "weak"
        });
        Assert.Equal(HttpStatusCode.BadRequest, invalidPasswordResponse.StatusCode);

        var resetResponse = await client.PostAsJsonAsync("/api/Auth/reset-password", new
        {
            email,
            code,
            newPassword = "NewSecure$Pass123"
        });
        Assert.Equal(HttpStatusCode.OK, resetResponse.StatusCode);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var user = await context.Users.SingleAsync(candidate => candidate.Email == email);
            Assert.True(BCrypt.Net.BCrypt.Verify("NewSecure$Pass123", user.PasswordHash));
            Assert.Null(user.PasswordResetCodeHash);
            Assert.Null(user.PasswordResetCodeExpiresAt);
            Assert.Null(user.PasswordResetSentAt);
        }

        var loginResponse = await client.PostAsJsonAsync("/api/Auth/login", new
        {
            email,
            password = "NewSecure$Pass123"
        });
        Assert.Equal(HttpStatusCode.OK, loginResponse.StatusCode);
        using var loginJson = JsonDocument.Parse(await loginResponse.Content.ReadAsStringAsync());
        Assert.False(string.IsNullOrWhiteSpace(loginJson.RootElement.GetProperty("token").GetString()));
    }

    private static async Task<string> CreateUser(TestApiFactory factory, bool emailConfirmed = true)
    {
        const string email = "resetaccount@example.com";
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        context.Users.Add(new User
        {
            Id = Guid.NewGuid(),
            Email = email,
            NormalizedEmail = email.ToUpperInvariant(),
            UserName = email,
            NormalizedUserName = email.ToUpperInvariant(),
            EmailConfirmed = emailConfirmed,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("OldSecure$Pass123"),
            SecurityStamp = Guid.NewGuid().ToString(),
            Role = UserRole.Citizen,
            IsActive = true
        });
        await context.SaveChangesAsync();
        return email;
    }

    private static async Task RequestResetCode(HttpClient client, string email)
    {
        var response = await client.PostAsJsonAsync("/api/Auth/forgot-password", new { email });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}
