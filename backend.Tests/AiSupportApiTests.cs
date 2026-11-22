using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class AiSupportApiTests
{
    [Theory]
    [InlineData("en", "Move")]
    [InlineData("si", "සි")]
    [InlineData("ta", "ப")]
    public async Task PostSupport_ReturnsValidMultilingualResponse(
        string language,
        string _)
    {
        await using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/ai/support", new
        {
            message = "I need general safety help.",
            language
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using var stream = await response.Content.ReadAsStreamAsync();
        using var document = await JsonDocument.ParseAsync(stream);
        var root = document.RootElement;
        Assert.Equal(language, root.GetProperty("language").GetString());
        Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("reply").GetString()));
        Assert.True(root.GetProperty("immediateSteps").GetArrayLength() > 0);
        Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("emergencyReminder").GetString()));
    }

    [Theory]
    [InlineData("en", "flood", "higher")]
    [InlineData("si", "වතුර ගැලීම", "ඉහළ")]
    [InlineData("ta", "வெள்ளம்", "உயர")]
    public async Task PostSupport_FallsBackToKeywordGuidance(
        string language,
        string message,
        string expectedText)
    {
        await using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/ai/support", new
        {
            message,
            language
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using var stream = await response.Content.ReadAsStreamAsync();
        using var document = await JsonDocument.ParseAsync(stream);
        var root = document.RootElement;
        Assert.Equal("offline", root.GetProperty("source").GetString());
        Assert.Equal(language, root.GetProperty("language").GetString());
        Assert.Contains(expectedText, root.GetProperty("reply").GetString(), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PostSupport_MissingMessageReturnsStructuredBadRequestFallback()
    {
        await using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/ai/support", new
        {
            message = "",
            language = "en"
        });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        await using var stream = await response.Content.ReadAsStreamAsync();
        using var document = await JsonDocument.ParseAsync(stream);
        Assert.Equal("offline", document.RootElement.GetProperty("source").GetString());
    }
}
