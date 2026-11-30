using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class CoordinatorOnboardingApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task PublicRegistration_RejectsCoordinatorWithoutCreatingUser()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/Auth/register", new
        {
            fullName = "Attempted Coordinator",
            email = "self-register@example.com",
            password = "StrongPassword123!",
            role = "cOoRdInAtOr"
        });

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Contains(
            "Coordinator accounts cannot be self-registered",
            await response.Content.ReadAsStringAsync(),
            StringComparison.Ordinal);
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        Assert.False(await context.Users.AnyAsync(user => user.Email == "self-register@example.com"));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task Onboarding_RequiresAuthenticatedCoordinator()
    {
        using var factory = new TestApiFactory();
        using var anonymousClient = factory.CreateClient();
        var payload = new
        {
            fullName = "New Coordinator",
            email = "new-coordinator@example.com",
            role = "Coordinator"
        };

        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await anonymousClient.PostAsJsonAsync("/api/admin/users", payload)).StatusCode);

        using var volunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await volunteerClient.PostAsJsonAsync("/api/admin/users", payload)).StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        Assert.False(await context.Users.AnyAsync(user => user.Email == payload.email));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CoordinatorOnboarding_CreatesAccountAndAuditAndRejectsDuplicate()
    {
        using var factory = new TestApiFactory();
        await EnsureRolesAsync(factory);
        using var coordinatorClient = CreateAuthenticatedClient(
            factory,
            "Coordinator",
            TestApiFactory.BootstrapCoordinatorEmail);
        const string email = "invited-coordinator@example.com";
        var payload = new
        {
            fullName = "Invited Coordinator",
            email = $" {email} ",
            role = "Coordinator"
        };

        var response = await coordinatorClient.PostAsJsonAsync("/api/admin/users", payload);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.NotNull(response.Headers.Location);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var responseRoot = json.RootElement;
        var createdUser = responseRoot.GetProperty("user");
        var createdUserId = createdUser.GetProperty("id").GetGuid();
        Assert.Equal(email, createdUser.GetProperty("email").GetString());
        Assert.Equal(nameof(UserRole.Coordinator), createdUser.GetProperty("role").GetString());
        Assert.True(createdUser.GetProperty("isActive").GetBoolean());
        Assert.True(responseRoot.GetProperty("emailSent").GetBoolean());

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var user = await context.Users.SingleAsync(candidate => candidate.Id == createdUserId);
        Assert.True(user.EmailConfirmed);
        Assert.Equal(nameof(UserRole.Coordinator), user.Role.ToString());
        Assert.Equal(email.ToUpperInvariant(), user.NormalizedEmail);
        Assert.False(string.IsNullOrWhiteSpace(user.PasswordHash));
        Assert.StartsWith("$2", user.PasswordHash, StringComparison.Ordinal);
        Assert.False(BCrypt.Net.BCrypt.Verify("StrongPassword123!", user.PasswordHash));
        Assert.Matches(@"^[A-F0-9]{64}$", user.PasswordResetCodeHash);
        Assert.NotNull(user.PasswordResetCodeExpiresAt);
        Assert.NotNull(user.PasswordResetSentAt);

        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
        Assert.Contains(nameof(UserRole.Coordinator), await userManager.GetRolesAsync(user));
        var auditLog = await context.AuditLogs.SingleAsync(log => log.Action == "UserOnboarded");
        Assert.Equal(TestApiFactory.BootstrapCoordinatorEmail, auditLog.UserEmail);
        Assert.Contains(email, auditLog.NewValue, StringComparison.Ordinal);
        Assert.Contains(nameof(UserRole.Coordinator), auditLog.NewValue, StringComparison.Ordinal);

        var sentBody = factory.EmailNotificationService.GetLatestBody(email);
        Assert.Contains("Invited Coordinator", sentBody, StringComparison.Ordinal);
        Assert.Contains(TestApiFactory.BootstrapCoordinatorEmail, sentBody, StringComparison.Ordinal);
        Assert.Contains(nameof(UserRole.Coordinator), sentBody, StringComparison.Ordinal);
        Assert.Contains(factory.EmailNotificationService.GetLatestCode(email), sentBody, StringComparison.Ordinal);
        Assert.Contains("forgot-password?email=invited-coordinator%40example.com", sentBody, StringComparison.Ordinal);

        var duplicateResponse = await coordinatorClient.PostAsJsonAsync("/api/admin/users", new
        {
            fullName = "Duplicate Coordinator",
            email = $" {email.ToUpperInvariant()} ",
            role = "Coordinator"
        });
        Assert.Equal(HttpStatusCode.Conflict, duplicateResponse.StatusCode);
        Assert.Contains("Promote the existing user's role", await duplicateResponse.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Single(await context.Users.Where(candidate => candidate.Email == email).ToListAsync());
        Assert.Single(await context.AuditLogs.Where(log => log.Action == "UserOnboarded").ToListAsync());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task PrimaryCoordinator_CanManageOtherCoordinatorsButCannotDemoteOrDeactivateThemself()
    {
        using var factory = new TestApiFactory();
        await EnsureRolesAsync(factory);
        var primary = await CreateUserAsync(
            factory,
            TestApiFactory.BootstrapCoordinatorEmail,
            UserRole.Coordinator);
        using var primaryClient = CreateAuthenticatedClient(
            factory,
            "Coordinator",
            TestApiFactory.BootstrapCoordinatorEmail,
            primary.Id);

        var demotionResponse = await primaryClient.PostAsJsonAsync("/api/admin/users", new
        {
            fullName = "Coordinator to demote",
            email = "demote-coordinator@example.com",
            role = "Coordinator"
        });
        Assert.Equal(HttpStatusCode.Created, demotionResponse.StatusCode);
        using var demotionJson = JsonDocument.Parse(await demotionResponse.Content.ReadAsStringAsync());
        var demotionTargetId = demotionJson.RootElement.GetProperty("user").GetProperty("id").GetGuid();

        var deactivationResponse = await primaryClient.PostAsJsonAsync("/api/admin/users", new
        {
            fullName = "Coordinator to deactivate",
            email = "deactivate-coordinator@example.com",
            role = "Coordinator"
        });
        Assert.Equal(HttpStatusCode.Created, deactivationResponse.StatusCode);
        using var deactivationJson = JsonDocument.Parse(await deactivationResponse.Content.ReadAsStringAsync());
        var deactivationTargetId = deactivationJson.RootElement.GetProperty("user").GetProperty("id").GetGuid();

        var demoteResult = await primaryClient.PutAsJsonAsync(
            $"/api/admin/users/{demotionTargetId}/role",
            new { role = "ShelterManager" });
        Assert.Equal(HttpStatusCode.OK, demoteResult.StatusCode);

        var deactivateResult = await primaryClient.PutAsync(
            $"/api/admin/users/{deactivationTargetId}/status",
            content: null);
        Assert.Equal(HttpStatusCode.OK, deactivateResult.StatusCode);

        var selfDemotion = await primaryClient.PutAsJsonAsync(
            $"/api/admin/users/{primary.Id}/role",
            new { role = "ShelterManager" });
        Assert.Equal(HttpStatusCode.BadRequest, selfDemotion.StatusCode);

        var selfDeactivation = await primaryClient.PutAsync(
            $"/api/admin/users/{primary.Id}/status",
            content: null);
        Assert.Equal(HttpStatusCode.BadRequest, selfDeactivation.StatusCode);

        var usersResponse = await primaryClient.GetAsync("/api/admin/users");
        Assert.Equal(HttpStatusCode.OK, usersResponse.StatusCode);
        using var usersJson = JsonDocument.Parse(await usersResponse.Content.ReadAsStringAsync());
        var primaryResponse = usersJson.RootElement.EnumerateArray()
            .Single(user => user.GetProperty("id").GetGuid() == primary.Id);
        Assert.True(primaryResponse.GetProperty("isPrimaryCoordinator").GetBoolean());
        Assert.Equal(nameof(UserRole.Coordinator), primaryResponse.GetProperty("role").GetString());
        Assert.True(primaryResponse.GetProperty("isActive").GetBoolean());
        var demotedResponse = usersJson.RootElement.EnumerateArray()
            .Single(user => user.GetProperty("id").GetGuid() == demotionTargetId);
        Assert.Equal(nameof(UserRole.ShelterManager), demotedResponse.GetProperty("role").GetString());
        var deactivatedUser = usersJson.RootElement.EnumerateArray()
            .Single(user => user.GetProperty("id").GetGuid() == deactivationTargetId);
        Assert.False(deactivatedUser.GetProperty("isActive").GetBoolean());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task RegularCoordinator_CannotManageOrOnboardCoordinatorAccounts()
    {
        using var factory = new TestApiFactory();
        await EnsureRolesAsync(factory);
        var primary = await CreateUserAsync(
            factory,
            TestApiFactory.BootstrapCoordinatorEmail,
            UserRole.Coordinator);
        var regular = await CreateUserAsync(factory, "regular-coordinator@example.com", UserRole.Coordinator);
        var coordinatorTarget = await CreateUserAsync(factory, "existing-coordinator@example.com", UserRole.Coordinator);
        var staffTarget = await CreateUserAsync(factory, "field-volunteer@example.com", UserRole.FieldVolunteer);
        using var coordinatorClient = CreateAuthenticatedClient(
            factory,
            "Coordinator",
            "regular-coordinator@example.com",
            regular.Id);

        var demotion = await coordinatorClient.PutAsJsonAsync(
            $"/api/admin/users/{coordinatorTarget.Id}/role",
            new { role = "ShelterManager" });
        await AssertCoordinatorManagementForbidden(demotion);

        var primaryDemotion = await coordinatorClient.PutAsJsonAsync(
            $"/api/admin/users/{primary.Id}/role",
            new { role = "ShelterManager" });
        await AssertCoordinatorManagementForbidden(primaryDemotion);

        var deactivation = await coordinatorClient.PutAsync(
            $"/api/admin/users/{coordinatorTarget.Id}/status",
            content: null);
        await AssertCoordinatorManagementForbidden(deactivation);

        var primaryDeactivation = await coordinatorClient.PutAsync(
            $"/api/admin/users/{primary.Id}/status",
            content: null);
        await AssertCoordinatorManagementForbidden(primaryDeactivation);

        var promotion = await coordinatorClient.PutAsJsonAsync(
            $"/api/admin/users/{staffTarget.Id}/role",
            new { role = "Coordinator" });
        await AssertCoordinatorManagementForbidden(promotion);

        var onboarding = await coordinatorClient.PostAsJsonAsync("/api/admin/users", new
        {
            fullName = "Unpermitted Coordinator",
            email = "unpermitted-coordinator@example.com",
            role = "Coordinator"
        });
        await AssertCoordinatorManagementForbidden(onboarding);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var protectedPrimary = await context.Users.SingleAsync(user => user.Id == primary.Id);
        Assert.Equal(UserRole.Coordinator, protectedPrimary.Role);
        Assert.True(protectedPrimary.IsActive);
        Assert.Equal(UserRole.Coordinator, (await context.Users.SingleAsync(user => user.Id == coordinatorTarget.Id)).Role);
        Assert.True((await context.Users.SingleAsync(user => user.Id == coordinatorTarget.Id)).IsActive);
        Assert.Equal(UserRole.FieldVolunteer, (await context.Users.SingleAsync(user => user.Id == staffTarget.Id)).Role);
        Assert.False(await context.Users.AnyAsync(user => user.Email == "unpermitted-coordinator@example.com"));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task RegularCoordinator_CanManageAndOnboardNonCoordinatorStaff()
    {
        using var factory = new TestApiFactory();
        await EnsureRolesAsync(factory);
        var regular = await CreateUserAsync(factory, "regular-coordinator@example.com", UserRole.Coordinator);
        using var coordinatorClient = CreateAuthenticatedClient(
            factory,
            "Coordinator",
            "regular-coordinator@example.com",
            regular.Id);

        var shelterManagerResponse = await coordinatorClient.PostAsJsonAsync("/api/admin/users", new
        {
            fullName = "New Shelter Manager",
            email = "new-shelter-manager@example.com",
            role = "ShelterManager"
        });
        Assert.Equal(HttpStatusCode.Created, shelterManagerResponse.StatusCode);
        using var shelterManagerJson = JsonDocument.Parse(await shelterManagerResponse.Content.ReadAsStringAsync());
        var shelterManagerId = shelterManagerJson.RootElement.GetProperty("user").GetProperty("id").GetGuid();

        var fieldVolunteerResponse = await coordinatorClient.PostAsJsonAsync("/api/admin/users", new
        {
            fullName = "New Field Volunteer",
            email = "new-field-volunteer@example.com",
            role = "FieldVolunteer"
        });
        Assert.Equal(HttpStatusCode.Created, fieldVolunteerResponse.StatusCode);
        using var fieldVolunteerJson = JsonDocument.Parse(await fieldVolunteerResponse.Content.ReadAsStringAsync());
        var fieldVolunteerId = fieldVolunteerJson.RootElement.GetProperty("user").GetProperty("id").GetGuid();

        var roleChange = await coordinatorClient.PutAsJsonAsync(
            $"/api/admin/users/{fieldVolunteerId}/role",
            new { role = "ShelterManager" });
        Assert.Equal(HttpStatusCode.OK, roleChange.StatusCode);

        var deactivate = await coordinatorClient.PutAsync(
            $"/api/admin/users/{shelterManagerId}/status",
            content: null);
        Assert.Equal(HttpStatusCode.OK, deactivate.StatusCode);
        var reactivate = await coordinatorClient.PutAsync(
            $"/api/admin/users/{shelterManagerId}/status",
            content: null);
        Assert.Equal(HttpStatusCode.OK, reactivate.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        Assert.Equal(
            UserRole.ShelterManager,
            (await context.Users.SingleAsync(user => user.Id == fieldVolunteerId)).Role);
        Assert.True((await context.Users.SingleAsync(user => user.Id == shelterManagerId)).IsActive);
    }

    private static async Task EnsureRolesAsync(TestApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var roleManager = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<Guid>>>();
        foreach (var roleName in Enum.GetNames<UserRole>())
        {
            if (await roleManager.FindByNameAsync(roleName) is not null)
            {
                continue;
            }

            var result = await roleManager.CreateAsync(new IdentityRole<Guid>
            {
                Id = Guid.NewGuid(),
                Name = roleName,
                NormalizedName = roleName.ToUpperInvariant()
            });
            Assert.True(result.Succeeded, string.Join("; ", result.Errors.Select(error => error.Description)));
        }
    }

    private static async Task<User> CreateUserAsync(TestApiFactory factory, string email, UserRole role)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
        var user = new User
        {
            UserName = email,
            Email = email,
            Role = role,
            IsActive = true,
            EmailConfirmed = true
        };
        var createResult = await userManager.CreateAsync(user, "StrongPassword123!");
        Assert.True(createResult.Succeeded, string.Join("; ", createResult.Errors.Select(error => error.Description)));
        var roleResult = await userManager.AddToRoleAsync(user, role.ToString());
        Assert.True(roleResult.Succeeded, string.Join("; ", roleResult.Errors.Select(error => error.Description)));
        return user;
    }

    private static async Task AssertCoordinatorManagementForbidden(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(
            "Only the primary system coordinator can manage Coordinator accounts.",
            json.RootElement.GetProperty("message").GetString());
    }

    private static HttpClient CreateAuthenticatedClient(
        TestApiFactory factory,
        string role,
        string? email = null,
        Guid? userId = null)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role, userId, email));
        return client;
    }
}
