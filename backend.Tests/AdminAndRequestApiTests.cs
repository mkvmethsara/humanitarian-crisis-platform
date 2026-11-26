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

public class AdminAndRequestApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task PublicSosAndShelterRead_AreAvailableWithoutAuthentication()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var sheltersResponse = await client.GetAsync("/api/Shelters");
        var sosResponse = await client.PostAsJsonAsync("/api/AssistanceRequests", new
        {
            title = "Flood rescue",
            description = "Several residents are trapped",
            severity = "Low",
            crisisType = "Flood",
            latitude = 6.9271,
            longitude = 79.8612,
            contactNumber = "555-0100"
        });

        Assert.Equal(HttpStatusCode.OK, sheltersResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Created, sosResponse.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ProtectedRoutes_Return401ForAnonymousAnd403ForNonCoordinator()
    {
        using var factory = new TestApiFactory();
        using var anonymousClient = factory.CreateClient();

        var requestsResponse = await anonymousClient.GetAsync("/api/AssistanceRequests");
        var adminResponse = await anonymousClient.GetAsync("/api/admin/users");
        Assert.Equal(HttpStatusCode.Unauthorized, requestsResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, adminResponse.StatusCode);

        using var fieldVolunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        var adminForbidden = await fieldVolunteerClient.GetAsync("/api/admin/users");
        var coordinatorRouteForbidden = await fieldVolunteerClient.GetAsync($"/api/ResourceMatching/{Guid.NewGuid()}");
        Assert.Equal(HttpStatusCode.Forbidden, adminForbidden.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, coordinatorRouteForbidden.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task AdminUserRole_CanBeUpdatedToAndFromDonor()
    {
        using var factory = new TestApiFactory();
        var userId = Guid.NewGuid();

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var roleManager = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<Guid>>>();
            foreach (var roleName in Enum.GetNames<UserRole>())
            {
                if (await roleManager.FindByNameAsync(roleName) is null)
                {
                    var createRoleResult = await roleManager.CreateAsync(new IdentityRole<Guid>
                    {
                        Id = Guid.NewGuid(),
                        Name = roleName,
                        NormalizedName = roleName.ToUpperInvariant()
                    });
                    Assert.True(
                        createRoleResult.Succeeded,
                        string.Join("; ", createRoleResult.Errors.Select(error => error.Description)));
                }
            }

            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var user = new User
            {
                Id = userId,
                UserName = "role-update@example.com",
                Email = "role-update@example.com",
                NormalizedUserName = "ROLE-UPDATE@EXAMPLE.COM",
                NormalizedEmail = "ROLE-UPDATE@EXAMPLE.COM",
                SecurityStamp = Guid.NewGuid().ToString(),
                Role = UserRole.Citizen,
                IsActive = true
            };
            context.Users.Add(user);
            await context.SaveChangesAsync();

            var userManager = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
            var addCitizenRoleResult = await userManager.AddToRoleAsync(user, nameof(UserRole.Citizen));
            Assert.True(
                addCitizenRoleResult.Succeeded,
                string.Join("; ", addCitizenRoleResult.Errors.Select(error => error.Description)));
        }

        using var anonymousClient = factory.CreateClient();
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await anonymousClient.PutAsJsonAsync($"/api/admin/users/{userId}/role", new { role = "Donor" })).StatusCode);

        using var fieldVolunteerClient = CreateAuthenticatedClient(factory, "FieldVolunteer");
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await fieldVolunteerClient.PutAsJsonAsync($"/api/admin/users/{userId}/role", new { role = "Donor" })).StatusCode);

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        foreach (var role in new[] { "Donor", "Donor", "Citizen" })
        {
            var response = await coordinatorClient.PutAsJsonAsync(
                $"/api/admin/users/{userId}/role",
                new { role });
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);

            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(role, json.RootElement.GetProperty("role").GetString());
        }

        await using var verifyScope = factory.Services.CreateAsyncScope();
        var verifyContext = verifyScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var updatedUser = await verifyContext.Users.SingleAsync(user => user.Id == userId);
        Assert.Equal(UserRole.Citizen, updatedUser.Role);

        var verifyUserManager = verifyScope.ServiceProvider.GetRequiredService<UserManager<User>>();
        Assert.Equal(
            new[] { nameof(UserRole.Citizen) },
            await verifyUserManager.GetRolesAsync(updatedUser));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task AssistanceRequestReadEndpoints_AreRestrictedToStaffAndTrackingRemainsPublic()
    {
        using var factory = new TestApiFactory();
        var requestId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.AssistanceRequests.Add(new AssistanceRequest
            {
                Id = requestId,
                Title = "Authorization test",
                Description = "A test request",
                CrisisType = "Flood",
                Severity = CrisisSeverity.High
            });
            await context.SaveChangesAsync();
        }

        using var anonymousClient = factory.CreateClient();
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await anonymousClient.GetAsync("/api/AssistanceRequests")).StatusCode);
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await anonymousClient.GetAsync($"/api/AssistanceRequests/{requestId}")).StatusCode);
        Assert.Equal(
            HttpStatusCode.OK,
            (await anonymousClient.GetAsync($"/api/AssistanceRequests/{requestId}/track")).StatusCode);

        foreach (var role in new[] { "Citizen", "Donor" })
        {
            using var client = CreateAuthenticatedClient(factory, role);
            Assert.Equal(
                HttpStatusCode.Forbidden,
                (await client.GetAsync("/api/AssistanceRequests")).StatusCode);
            Assert.Equal(
                HttpStatusCode.Forbidden,
                (await client.GetAsync($"/api/AssistanceRequests/{requestId}")).StatusCode);
        }

        foreach (var role in new[] { "Coordinator", "FieldVolunteer", "ShelterManager" })
        {
            using var client = CreateAuthenticatedClient(factory, role);
            Assert.Equal(
                HttpStatusCode.OK,
                (await client.GetAsync("/api/AssistanceRequests")).StatusCode);
            Assert.Equal(
                HttpStatusCode.OK,
                (await client.GetAsync($"/api/AssistanceRequests/{requestId}")).StatusCode);
        }
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task AssistanceRequest_CanProgressThroughLifecycle()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var createResponse = await client.PostAsJsonAsync("/api/AssistanceRequests", new
        {
            title = "Flood rescue",
            description = "Residents need urgent shelter",
            severity = "Low",
            crisisType = "Flood",
            latitude = 6.9271,
            longitude = 79.8612
        });
        Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
        using var createdJson = JsonDocument.Parse(await createResponse.Content.ReadAsStringAsync());
        var requestId = createdJson.RootElement.GetProperty("id").GetGuid();

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var volunteerUserId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.Users.Add(new User
            {
                Id = volunteerUserId,
                UserName = "volunteer@example.com",
                Email = "volunteer@example.com",
                Role = UserRole.FieldVolunteer,
                IsAvailable = true
            });
            context.Volunteers.Add(new Volunteer
            {
                UserId = volunteerUserId,
                FullName = "Test Volunteer",
                ContactNumber = "555-0101",
                Skills = "Rescue",
                IsVerified = true,
                IsAvailable = true
            });
            await context.SaveChangesAsync();
        }

        var overrideResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/override-severity",
            "Critical");
        Assert.Equal(HttpStatusCode.OK, overrideResponse.StatusCode);

        var dispatchResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/dispatch",
            new { volunteerId = volunteerUserId.ToString() });
        Assert.Equal(HttpStatusCode.OK, dispatchResponse.StatusCode);

        var acknowledgedResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/Requests/{requestId}/status",
            "Acknowledged");
        Assert.Equal(HttpStatusCode.OK, acknowledgedResponse.StatusCode);

        var resolvedResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/Requests/{requestId}/status",
            "Resolved");
        Assert.Equal(HttpStatusCode.OK, resolvedResponse.StatusCode);

        var getResponse = await coordinatorClient.GetAsync($"/api/AssistanceRequests/{requestId}");
        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        using var requestJson = JsonDocument.Parse(await getResponse.Content.ReadAsStringAsync());
        Assert.Equal("Resolved", requestJson.RootElement.GetProperty("status").GetString());
        Assert.True(requestJson.RootElement.GetProperty("aiConfidence").GetDouble() > 0);
        Assert.False(string.IsNullOrWhiteSpace(requestJson.RootElement.GetProperty("aiRationale").GetString()));

        var listResponse = await coordinatorClient.GetAsync("/api/AssistanceRequests");
        Assert.Equal(HttpStatusCode.OK, listResponse.StatusCode);
        using var listJson = JsonDocument.Parse(await listResponse.Content.ReadAsStringAsync());
        var listedRequest = listJson.RootElement.EnumerateArray()
            .Single(item => item.GetProperty("id").GetGuid() == requestId);
        Assert.Equal(requestJson.RootElement.GetProperty("aiRecommendation").GetString(),
            listedRequest.GetProperty("aiRecommendation").GetString());
        Assert.Equal(requestJson.RootElement.GetProperty("aiRationale").GetString(),
            listedRequest.GetProperty("aiRationale").GetString());

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var auditActions = await context.AuditLogs
                .Where(entry => entry.AssistanceRequestId == requestId)
                .Select(entry => entry.Action)
                .ToListAsync();
            Assert.Contains("Created", auditActions);
            Assert.Contains("SeverityOverride", auditActions);
            Assert.Contains("VolunteerDispatched", auditActions);
            Assert.Contains("StatusChanged", auditActions);
            Assert.Contains("Resolved", auditActions);
        }
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task AssistanceRequestTimeline_ReturnsAuditAndAiEventsChronologically()
    {
        using var factory = new TestApiFactory();
        var requestId = Guid.NewGuid();
        var start = new DateTime(2026, 11, 24, 1, 0, 0, DateTimeKind.Utc);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.AssistanceRequests.Add(new AssistanceRequest
            {
                Id = requestId,
                Title = "Timeline test",
                Description = "A test request",
                CrisisType = "Flood",
                Severity = CrisisSeverity.High
            });
            context.AuditLogs.AddRange(
                new AuditLog
                {
                    AssistanceRequestId = requestId,
                    Action = "Created",
                    NewValue = "Pending",
                    UserEmail = "requester@example.com",
                    Timestamp = start
                },
                new AuditLog
                {
                    AssistanceRequestId = requestId,
                    Action = "Resolved",
                    OldValue = "EnRoute",
                    NewValue = "Resolved",
                    UserEmail = "coordinator@example.com",
                    Timestamp = start.AddMinutes(2)
                });
            context.AiDecisionAuditLogs.Add(new AiDecisionAuditLog
            {
                AssistanceRequestId = requestId,
                AiRecommendation = "High",
                ConfidenceScore = 0.9,
                Rationale = "Floodwater is rising.",
                CreatedAt = start.AddMinutes(1),
                HumanDecision = "Approved",
                FinalDecisionValue = "High",
                DecisionNotes = "Confirmed by coordinator.",
                DecidedAt = start.AddMinutes(1.5),
                DecidedBy = "reviewer@example.com"
            });
            await context.SaveChangesAsync();
        }

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var response = await coordinatorClient.GetAsync($"/api/AssistanceRequests/{requestId}/timeline");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var timelineJson = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var events = timelineJson.RootElement.EnumerateArray().ToArray();
        Assert.Equal(new[] { "Created", "AiClassification", "AiDecisionReviewed", "Resolved" },
            events.Select(item => item.GetProperty("eventType").GetString()).ToArray());
        var timestamps = events
            .Select(item => item.GetProperty("timestamp").GetDateTime())
            .ToArray();
        Assert.Equal(timestamps.OrderBy(timestamp => timestamp), timestamps);
        Assert.Equal("reviewer@example.com", events[2].GetProperty("actorEmail").GetString());
        Assert.Equal("coordinator@example.com", events[3].GetProperty("actorEmail").GetString());
        Assert.Equal(0.9, events[1].GetProperty("confidence").GetDouble());
        Assert.Equal("Floodwater is rising.", events[1].GetProperty("rationale").GetString());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task PublicTracking_ExposesSafeFieldsAndFeedbackIsAvailableOnlyOnceAfterResolution()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var createResponse = await SubmitRequest(client, "Flood rescue", "Flood", 6.9, 79.8, "555-0100");
        var requestId = await ReadRequestId(createResponse);

        var trackingResponse = await client.GetAsync($"/api/AssistanceRequests/{requestId}/track");
        Assert.Equal(HttpStatusCode.OK, trackingResponse.StatusCode);
        using (var trackingJson = JsonDocument.Parse(await trackingResponse.Content.ReadAsStringAsync()))
        {
            var tracking = trackingJson.RootElement;
            Assert.Equal(requestId, tracking.GetProperty("id").GetGuid());
            Assert.Equal("Flood rescue", tracking.GetProperty("title").GetString());
            Assert.Equal("Flood", tracking.GetProperty("crisisType").GetString());
            Assert.Equal("Pending", tracking.GetProperty("status").GetString());
            Assert.Equal("Medium", tracking.GetProperty("severity").GetString());
            Assert.True(tracking.TryGetProperty("createdAt", out var createdAt));
            Assert.NotEqual(JsonValueKind.Null, createdAt.ValueKind);
            Assert.False(tracking.GetProperty("hasFeedback").GetBoolean());
            Assert.False(tracking.TryGetProperty("description", out _));
            Assert.False(tracking.TryGetProperty("contactNumber", out _));
            Assert.False(tracking.TryGetProperty("volunteerId", out _));
        }

        var earlyFeedbackResponse = await client.PostAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/feedback",
            new { rating = 5, comment = "Thank you" });
        Assert.Equal(HttpStatusCode.BadRequest, earlyFeedbackResponse.StatusCode);

        using var coordinatorClient = CreateAuthenticatedClient(factory, "Coordinator");
        var resolvedResponse = await coordinatorClient.PutAsJsonAsync(
            $"/api/Requests/{requestId}/status",
            "Resolved");
        Assert.Equal(HttpStatusCode.OK, resolvedResponse.StatusCode);

        var invalidRatingResponse = await client.PostAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/feedback",
            new { rating = 6, comment = "Thank you" });
        Assert.Equal(HttpStatusCode.BadRequest, invalidRatingResponse.StatusCode);

        var feedbackResponse = await client.PostAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/feedback",
            new { rating = 5, comment = "  Thank you  " });
        Assert.Equal(HttpStatusCode.OK, feedbackResponse.StatusCode);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var savedRequest = await context.AssistanceRequests.SingleAsync(request => request.Id == requestId);
            Assert.Equal(5, savedRequest.FeedbackRating);
            Assert.Equal("Thank you", savedRequest.FeedbackComment);
            Assert.NotNull(savedRequest.FeedbackSubmittedAt);
        }

        var duplicateFeedbackResponse = await client.PostAsJsonAsync(
            $"/api/AssistanceRequests/{requestId}/feedback",
            new { rating = 4, comment = (string?)null });
        Assert.Equal(HttpStatusCode.BadRequest, duplicateFeedbackResponse.StatusCode);

        var updatedTrackingResponse = await client.GetAsync($"/api/AssistanceRequests/{requestId}/track");
        using var updatedTrackingJson = JsonDocument.Parse(await updatedTrackingResponse.Content.ReadAsStringAsync());
        Assert.True(updatedTrackingJson.RootElement.GetProperty("hasFeedback").GetBoolean());

        var missingRequestId = Guid.NewGuid();
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await client.GetAsync($"/api/AssistanceRequests/{missingRequestId}/track")).StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await client.PostAsJsonAsync(
                $"/api/AssistanceRequests/{missingRequestId}/feedback",
                new { rating = 5, comment = (string?)null })).StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task PublicTracking_ExposesVolunteerContactOnlyAfterAcknowledgementAndEnRoute()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var requestId = Guid.NewGuid();
        var volunteerUserId = Guid.NewGuid();

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.Users.Add(new User
            {
                Id = volunteerUserId,
                UserName = "responder-user",
                NormalizedUserName = "RESPONDER-USER",
                Email = "responder@example.com",
                NormalizedEmail = "RESPONDER@EXAMPLE.COM",
                PhoneNumber = "555-0199",
                SecurityStamp = Guid.NewGuid().ToString(),
                Role = UserRole.FieldVolunteer,
                IsActive = true
            });
            context.Volunteers.Add(new Volunteer
            {
                UserId = volunteerUserId,
                FullName = "Assigned Responder",
                ContactNumber = "555-0101",
                Skills = "Rescue",
                Latitude = 6.9,
                Longitude = 79.8
            });
            context.AssistanceRequests.Add(new AssistanceRequest
            {
                Id = requestId,
                Title = "Flood rescue",
                Description = "Residents need assistance",
                CrisisType = "Flood",
                Severity = CrisisSeverity.High,
                VolunteerId = volunteerUserId
            });
            await context.SaveChangesAsync();
        }

        foreach (var status in new[]
                 {
                     RequestStatus.Pending,
                     RequestStatus.Assigned,
                     RequestStatus.Acknowledged,
                     RequestStatus.EnRoute,
                     RequestStatus.Resolved,
                     RequestStatus.Closed
                 })
        {
            await using (var scope = factory.Services.CreateAsyncScope())
            {
                var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
                var request = await context.AssistanceRequests.SingleAsync(item => item.Id == requestId);
                request.Status = status;
                await context.SaveChangesAsync();
            }

            var response = await client.GetAsync($"/api/AssistanceRequests/{requestId}/track");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var trackingJson = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var tracking = trackingJson.RootElement;
            var expectedToExposeContact = status is RequestStatus.Acknowledged or RequestStatus.EnRoute;

            Assert.Equal(
                expectedToExposeContact ? "Assigned Responder" : null,
                tracking.GetProperty("assignedVolunteerName").GetString());
            Assert.Equal(
                expectedToExposeContact ? "555-0101" : null,
                tracking.GetProperty("assignedVolunteerContact").GetString());
            Assert.False(tracking.TryGetProperty("email", out _));
            Assert.False(tracking.TryGetProperty("latitude", out _));
            Assert.False(tracking.TryGetProperty("longitude", out _));
        }

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var volunteer = await context.Volunteers.SingleAsync(profile => profile.UserId == volunteerUserId);
            volunteer.FullName = " ";
            volunteer.ContactNumber = string.Empty;
            var request = await context.AssistanceRequests.SingleAsync(item => item.Id == requestId);
            request.Status = RequestStatus.Acknowledged;
            await context.SaveChangesAsync();
        }

        using var fallbackResponse = await client.GetAsync($"/api/AssistanceRequests/{requestId}/track");
        using var fallbackJson = JsonDocument.Parse(await fallbackResponse.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.OK, fallbackResponse.StatusCode);
        Assert.Equal("responder-user", fallbackJson.RootElement.GetProperty("assignedVolunteerName").GetString());
        Assert.Equal("555-0199", fallbackJson.RootElement.GetProperty("assignedVolunteerContact").GetString());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CreateRequest_WhenRecentActiveRequestHasSameContact_ReturnsConflictWithoutDuplicate()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var firstResponse = await SubmitRequest(
            client,
            "Flood at bridge",
            "Flood",
            6.9,
            79.8,
            " 555-0100 ");
        Assert.Equal(HttpStatusCode.Created, firstResponse.StatusCode);
        var existingId = await ReadRequestId(firstResponse);

        var duplicateResponse = await SubmitRequest(
            client,
            "Another report title",
            "Flood",
            7.2,
            80.1,
            "555-0100");

        Assert.Equal(HttpStatusCode.Conflict, duplicateResponse.StatusCode);
        using var conflictJson = JsonDocument.Parse(await duplicateResponse.Content.ReadAsStringAsync());
        Assert.Equal(
            existingId,
            conflictJson.RootElement.GetProperty("existingRequestId").GetGuid());
        Assert.Equal("Pending", conflictJson.RootElement.GetProperty("status").GetString());
        Assert.Equal(
            "A similar active assistance request was already submitted recently.",
            conflictJson.RootElement.GetProperty("message").GetString());
        Assert.Equal(1, await GetAssistanceRequestCount(factory));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CreateRequest_WhenRecentRequestMatchesNearbyTitle_ReturnsConflict()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var firstResponse = await SubmitRequest(client, "River rescue", "Flood", 6.9, 79.8, "111");
        Assert.Equal(HttpStatusCode.Created, firstResponse.StatusCode);

        var duplicateResponse = await SubmitRequest(client, "rIvEr ReScUe", "Flood", 6.9015, 79.8015, "222");

        Assert.Equal(HttpStatusCode.Conflict, duplicateResponse.StatusCode);
        Assert.Equal(1, await GetAssistanceRequestCount(factory));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CreateRequest_WhenNotDuplicate_ReturnsCreatedAndPersistsBothRequests()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var firstResponse = await SubmitRequest(client, "Flood rescue", "Flood", 6.9, 79.8, "111");
        var distinctResponse = await SubmitRequest(client, "Road injury", "Medical", 6.9, 79.8, "111");

        Assert.Equal(HttpStatusCode.Created, firstResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Created, distinctResponse.StatusCode);
        Assert.Equal(2, await GetAssistanceRequestCount(factory));

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        Assert.Contains(
            await context.UserNotifications.ToListAsync(),
            notification =>
                notification.TargetRole == "Coordinator" &&
                notification.Category == "StatusUpdate");
    }

    private static HttpClient CreateAuthenticatedClient(TestApiFactory factory, string role)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken(role));
        return client;
    }

    private static Task<HttpResponseMessage> SubmitRequest(
        HttpClient client,
        string title,
        string crisisType,
        double latitude,
        double longitude,
        string? contactNumber) =>
        client.PostAsJsonAsync("/api/AssistanceRequests", new
        {
            title,
            description = "People need emergency assistance",
            severity = "Low",
            crisisType,
            latitude,
            longitude,
            contactNumber
        });

    private static async Task<Guid> ReadRequestId(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<int> GetAssistanceRequestCount(TestApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await context.AssistanceRequests.CountAsync();
    }
}
