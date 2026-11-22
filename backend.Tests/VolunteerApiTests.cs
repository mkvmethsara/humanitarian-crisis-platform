using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class VolunteerApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task FieldVolunteerRegistration_CreatesUnverifiedProfileWithOptionalDetails()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/Auth/register", new
        {
            fullName = "Sam Volunteer",
            contactNumber = "555-0123",
            email = "sam.volunteer@example.com",
            password = "Volunteer@123",
            role = "FieldVolunteer",
            skills = "First aid, logistics",
            certifications = "EMT",
            latitude = 6.9,
            longitude = 79.8,
            availableShift = "Morning (06:00-14:00)"
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var volunteer = await context.Volunteers.SingleAsync();
        Assert.False(volunteer.IsVerified);
        Assert.Equal("First aid, logistics", volunteer.Skills);
        Assert.Equal("EMT", volunteer.Certifications);
        Assert.Equal(6.9, volunteer.Latitude);
        Assert.Equal(79.8, volunteer.Longitude);
        Assert.Equal("Morning (06:00-14:00)", volunteer.AvailableShift);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task FieldVolunteer_CanUpdateOwnProfileAndAvailabilitySchedule()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        await RegisterFieldVolunteer(client, "profile.volunteer@example.com");

        Guid userId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            userId = (await context.Users.SingleAsync(user => user.Email == "profile.volunteer@example.com")).Id;
        }

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            TestApiFactory.CreateToken("FieldVolunteer", userId, "profile.volunteer@example.com"));
        var updateResponse = await client.PutAsJsonAsync("/api/volunteers/me", new
        {
            skills = "Search and rescue, first aid",
            certifications = "Wilderness First Aid",
            latitude = 7.1,
            longitude = 80.6,
            isAvailable = false,
            availableDays = "Mon, Wed, Fri, Sat",
            availableShift = "Night (22:00-06:00)"
        });
        Assert.Equal(HttpStatusCode.OK, updateResponse.StatusCode);

        using var profileJson = JsonDocument.Parse(await updateResponse.Content.ReadAsStringAsync());
        Assert.Equal("Mon, Wed, Fri, Sat", profileJson.RootElement.GetProperty("availableDays").GetString());
        Assert.Equal("Night (22:00-06:00)", profileJson.RootElement.GetProperty("availableShift").GetString());
        Assert.False(profileJson.RootElement.GetProperty("isAvailable").GetBoolean());

        var getResponse = await client.GetAsync("/api/volunteers/me");
        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        await using var updateScope = factory.Services.CreateAsyncScope();
        var updateContext = updateScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var volunteer = await updateContext.Volunteers.SingleAsync(item => item.UserId == userId);
        var user = await updateContext.Users.SingleAsync(item => item.Id == userId);
        Assert.Equal("Search and rescue, first aid", volunteer.Skills);
        Assert.Equal("Wilderness First Aid", volunteer.Certifications);
        Assert.Equal(7.1, volunteer.Latitude);
        Assert.Equal(80.6, volunteer.Longitude);
        Assert.Equal("Mon, Wed, Fri, Sat", volunteer.AvailableDays);
        Assert.Equal("Night (22:00-06:00)", volunteer.AvailableShift);
        Assert.False(volunteer.IsAvailable);
        Assert.False(user.IsAvailable);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task Coordinator_CanVerifyAndRevokeVolunteerWithAuditEntries()
    {
        using var factory = new TestApiFactory();
        using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var volunteer = new Volunteer
        {
            FullName = "Pending volunteer",
            ContactNumber = "555-0166",
            Skills = "Medical",
            IsVerified = false
        };
        context.Volunteers.Add(volunteer);
        await context.SaveChangesAsync();

        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            TestApiFactory.CreateToken("Coordinator", email: "coordinator@example.com"));
        var verifyResponse = await client.PutAsJsonAsync(
            $"/api/volunteers/{volunteer.Id}/verify",
            new { isVerified = true });
        Assert.Equal(HttpStatusCode.OK, verifyResponse.StatusCode);

        await using (var verificationScope = factory.Services.CreateAsyncScope())
        {
            var verificationContext = verificationScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var verifiedVolunteer = await verificationContext.Volunteers.SingleAsync(item => item.Id == volunteer.Id);
            Assert.True(verifiedVolunteer.IsVerified);
            Assert.Equal("coordinator@example.com", verifiedVolunteer.VerifiedBy);
            Assert.NotNull(verifiedVolunteer.VerifiedAt);
            Assert.Single(await verificationContext.AuditLogs.ToListAsync());
        }

        var revokeResponse = await client.PutAsJsonAsync(
            $"/api/volunteers/{volunteer.Id}/verify",
            new { isVerified = false });
        Assert.Equal(HttpStatusCode.OK, revokeResponse.StatusCode);
        await using var revokeScope = factory.Services.CreateAsyncScope();
        var revokeContext = revokeScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var revokedVolunteer = await revokeContext.Volunteers.SingleAsync(item => item.Id == volunteer.Id);
        Assert.False(revokedVolunteer.IsVerified);
        Assert.NotNull(revokedVolunteer.VerifiedAt);
        Assert.Equal(2, await revokeContext.AuditLogs.CountAsync());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task Coordinator_CannotDispatchUnverifiedVolunteer()
    {
        using var factory = new TestApiFactory();
        var requestId = Guid.NewGuid();
        var volunteerUserId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.Users.Add(new User
            {
                Id = volunteerUserId,
                Email = "pending.volunteer@example.com",
                UserName = "pending.volunteer@example.com",
                PasswordHash = "not-used",
                SecurityStamp = Guid.NewGuid().ToString(),
                Role = UserRole.FieldVolunteer,
                IsAvailable = true
            });
            context.Volunteers.Add(new Volunteer
            {
                UserId = volunteerUserId,
                FullName = "Unverified volunteer",
                IsAvailable = true,
                IsVerified = false
            });
            context.AssistanceRequests.Add(new AssistanceRequest
            {
                Id = requestId,
                Title = "Flood response",
                Description = "A family needs assistance",
                CrisisType = "Flood",
                Severity = CrisisSeverity.High
            });
            await context.SaveChangesAsync();
        }

        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            TestApiFactory.CreateToken("Coordinator"));
        var response = await client.PutAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/dispatch",
            new { volunteerId = volunteerUserId.ToString() });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        await using var verifyScope = factory.Services.CreateAsyncScope();
        var verifyContext = verifyScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        Assert.Null((await verifyContext.AssistanceRequests.SingleAsync()).VolunteerId);
        Assert.True((await verifyContext.Users.SingleAsync(user => user.Id == volunteerUserId)).IsAvailable);
    }

    private static async Task RegisterFieldVolunteer(HttpClient client, string email)
    {
        var response = await client.PostAsJsonAsync("/api/Auth/register", new
        {
            fullName = "Test Volunteer",
            contactNumber = "555-0101",
            email,
            password = "Volunteer@123",
            role = "FieldVolunteer"
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}
