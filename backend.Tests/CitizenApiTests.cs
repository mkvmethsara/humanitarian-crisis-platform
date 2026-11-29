using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class CitizenApiTests
{
    [Fact]
    [Trait("Category", "Integration")]
    public async Task CitizenRegistrationAndLogin_Succeed()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var email = $"citizen-{Guid.NewGuid():N}@example.com";

        var registerResponse = await client.PostAsJsonAsync("/api/Auth/register", new
        {
            email,
            password = "Citizen@1234!",
            role = "Citizen",
            fullName = "",
            contactNumber = ""
        });
        Assert.Equal(HttpStatusCode.OK, registerResponse.StatusCode);

        var verifyResponse = await client.PostAsJsonAsync("/api/Auth/verify-email", new
        {
            email,
            code = factory.SmtpMailSender.GetLatestCode(email)
        });
        Assert.Equal(HttpStatusCode.OK, verifyResponse.StatusCode);

        var loginResponse = await client.PostAsJsonAsync("/api/Auth/login", new
        {
            email,
            password = "Citizen@1234!"
        });
        Assert.Equal(HttpStatusCode.OK, loginResponse.StatusCode);

        using var loginJson = JsonDocument.Parse(await loginResponse.Content.ReadAsStringAsync());
        Assert.Equal("Citizen", loginJson.RootElement.GetProperty("role").GetString());
        Assert.False(string.IsNullOrWhiteSpace(loginJson.RootElement.GetProperty("token").GetString()));
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CitizenProfile_GetAndPut_PersistsHouseholdData()
    {
        using var factory = new TestApiFactory();
        using var client = await CreateCitizenClient(factory);

        var initialResponse = await client.GetAsync("/api/citizen/profile");
        Assert.Equal(HttpStatusCode.OK, initialResponse.StatusCode);
        using (JsonDocument.Parse(await initialResponse.Content.ReadAsStringAsync()))
        {
        }

        var putResponse = await client.PutAsJsonAsync("/api/citizen/profile", new
        {
            fullName = "Alex Citizen",
            phoneNumber = "555-0142",
            address = "12 Harbor Road",
            householdSize = 4,
            hasElderlyOrChildren = true,
            accessibilityNeeds = "Wheelchair access",
            medicalNotes = "Keep inhaler accessible",
            emergencyContactName = "Sam Citizen",
            emergencyContactPhone = "555-0143"
        });
        Assert.Equal(HttpStatusCode.OK, putResponse.StatusCode);

        using var putJson = JsonDocument.Parse(await putResponse.Content.ReadAsStringAsync());
        Assert.Equal("Alex Citizen", putJson.RootElement.GetProperty("fullName").GetString());
        Assert.Equal(4, putJson.RootElement.GetProperty("householdSize").GetInt32());

        var getResponse = await client.GetAsync("/api/citizen/profile");
        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        using var getJson = JsonDocument.Parse(await getResponse.Content.ReadAsStringAsync());
        Assert.Equal("12 Harbor Road", getJson.RootElement.GetProperty("address").GetString());
        Assert.True(getJson.RootElement.GetProperty("hasElderlyOrChildren").GetBoolean());

        var requestsResponse = await client.GetAsync("/api/citizen/requests");
        Assert.Equal(HttpStatusCode.OK, requestsResponse.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        Assert.Equal(1, await context.HouseholdProfiles.CountAsync());
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CitizenProfile_Returns401ForAnonymousAnd403ForNonCitizen()
    {
        using var factory = new TestApiFactory();
        using var anonymousClient = factory.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymousClient.GetAsync("/api/citizen/profile")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymousClient.GetAsync("/api/citizen/requests")).StatusCode);

        using var volunteerClient = factory.CreateClient();
        volunteerClient.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", TestApiFactory.CreateToken("FieldVolunteer"));

        Assert.Equal(HttpStatusCode.Forbidden, (await volunteerClient.GetAsync("/api/citizen/profile")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await volunteerClient.PutAsJsonAsync(
            "/api/citizen/profile",
            new
            {
                fullName = "Forbidden",
                phoneNumber = "555",
                address = "Nowhere",
                householdSize = 1
            })).StatusCode);
    }

    private static async Task<HttpClient> CreateCitizenClient(TestApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"citizen-{Guid.NewGuid():N}@example.com";

        var registerResponse = await client.PostAsJsonAsync("/api/Auth/register", new
        {
            email,
            password = "Citizen@1234!",
            role = "Citizen",
            fullName = "",
            contactNumber = ""
        });
        Assert.Equal(HttpStatusCode.OK, registerResponse.StatusCode);

        var verifyResponse = await client.PostAsJsonAsync("/api/Auth/verify-email", new
        {
            email,
            code = factory.SmtpMailSender.GetLatestCode(email)
        });
        Assert.Equal(HttpStatusCode.OK, verifyResponse.StatusCode);

        var loginResponse = await client.PostAsJsonAsync("/api/Auth/login", new
        {
            email,
            password = "Citizen@1234!"
        });
        Assert.Equal(HttpStatusCode.OK, loginResponse.StatusCode);

        using var loginJson = JsonDocument.Parse(await loginResponse.Content.ReadAsStringAsync());
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", loginJson.RootElement.GetProperty("token").GetString());
        return client;
    }
}
