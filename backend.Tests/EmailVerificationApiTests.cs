using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class EmailVerificationApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task Login_IsForbiddenUntilEmailIsVerified()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var (email, _) = await RegisterUser(client, factory);

        var response = await Login(client, email);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(
            "Please verify your email address before signing in.",
            json.RootElement.GetProperty("message").GetString());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task VerifyEmail_RejectsInvalidAndExpiredCodes()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var (email, code) = await RegisterUser(client, factory);

        var invalidResponse = await client.PostAsJsonAsync("/api/Auth/verify-email", new
        {
            email,
            code = "000000"
        });
        Assert.Equal(HttpStatusCode.BadRequest, invalidResponse.StatusCode);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var user = await context.Users.SingleAsync(candidate => candidate.Email == email);
            user.EmailVerificationCodeExpiresAt = DateTime.UtcNow.AddMinutes(-1);
            await context.SaveChangesAsync();
        }

        var expiredResponse = await client.PostAsJsonAsync("/api/Auth/verify-email", new { email, code });
        Assert.Equal(HttpStatusCode.BadRequest, expiredResponse.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task VerifyEmail_ValidCodeUnlocksLoginAndReturnsJwt()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var (email, code) = await RegisterUser(client, factory);

        var verifyResponse = await client.PostAsJsonAsync("/api/Auth/verify-email", new { email, code });
        Assert.Equal(HttpStatusCode.OK, verifyResponse.StatusCode);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var user = await context.Users.SingleAsync(candidate => candidate.Email == email);
            Assert.True(user.EmailConfirmed);
            Assert.Null(user.EmailVerificationCodeHash);
            Assert.Null(user.EmailVerificationCodeExpiresAt);
        }

        var loginResponse = await Login(client, email);
        Assert.Equal(HttpStatusCode.OK, loginResponse.StatusCode);
        using var loginJson = JsonDocument.Parse(await loginResponse.Content.ReadAsStringAsync());
        Assert.False(string.IsNullOrWhiteSpace(loginJson.RootElement.GetProperty("token").GetString()));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ResendVerificationCode_ReturnsTooManyRequestsDuringCooldown()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var (email, _) = await RegisterUser(client, factory);

        var response = await client.PostAsJsonAsync(
            "/api/Auth/resend-verification-code",
            new { email });

        Assert.Equal(HttpStatusCode.TooManyRequests, response.StatusCode);
        Assert.True(response.Headers.Contains("Retry-After"));
    }

    private static async Task<(string Email, string Code)> RegisterUser(HttpClient client, TestApiFactory factory)
    {
        var email = $"otp-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/Auth/register", new
        {
            email,
            password = "OtpTest@1234!",
            role = "Citizen",
            fullName = "",
            contactNumber = ""
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.True(json.RootElement.GetProperty("requiresEmailVerification").GetBoolean());
        var code = factory.SmtpMailSender.GetLatestCode(email);
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var user = await context.Users.SingleAsync(candidate => candidate.Email == email);
        Assert.NotEqual(code, user.EmailVerificationCodeHash);
        Assert.Equal(64, user.EmailVerificationCodeHash?.Length);
        return (email, code);
    }

    private static Task<HttpResponseMessage> Login(HttpClient client, string email) =>
        client.PostAsJsonAsync("/api/Auth/login", new
        {
            email,
            password = "OtpTest@1234!"
        });
}
