using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class EvidenceUploadApiTests
{
    [Theory]
    [InlineData("photo.jpg", "image/jpeg")]
    [InlineData("document.pdf", "application/pdf")]
    [Trait("Category", "Integration")]
    public async Task UploadEvidence_WithAllowedFile_ReturnsFileUrlAndServesFile(
        string fileName,
        string contentType)
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var response = await Upload(client, fileName, contentType, [1, 2, 3]);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var fileUrl = json.RootElement.GetProperty("fileUrl").GetString();
        Assert.StartsWith("/uploads/evidence/", fileUrl);
        Assert.Equal(fileName, json.RootElement.GetProperty("fileName").GetString());
        Assert.Equal(contentType, json.RootElement.GetProperty("contentType").GetString());

        try
        {
            var fileResponse = await client.GetAsync(fileUrl);
            Assert.Equal(HttpStatusCode.OK, fileResponse.StatusCode);
        }
        finally
        {
            DeleteUploadedEvidence(factory, fileUrl!);
        }
    }

    [Theory]
    [InlineData("large.png", "image/png", 5 * 1024 * 1024 + 1)]
    [InlineData("malware.exe", "application/octet-stream", 4)]
    [Trait("Category", "Integration")]
    public async Task UploadEvidence_WithOversizedOrDisallowedFile_ReturnsBadRequest(
        string fileName,
        string contentType,
        int fileSize)
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();
        var response = await Upload(client, fileName, contentType, new byte[fileSize]);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task CreateRequest_PersistsEvidenceMetadata()
    {
        using var factory = new TestApiFactory();
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/AssistanceRequests", new
        {
            title = "Flood rescue with evidence",
            description = "Residents need rescue",
            severity = "High",
            crisisType = "Flood",
            latitude = 6.9271,
            longitude = 79.8612,
            evidenceFileUrl = "/uploads/evidence/abc123.jpg",
            evidenceFileName = "damage.jpg",
            evidenceContentType = "image/jpeg"
        });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var requestId = json.RootElement.GetProperty("id").GetGuid();

        await using var scope = factory.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var savedRequest = await context.AssistanceRequests.SingleAsync(request => request.Id == requestId);
        Assert.Equal("/uploads/evidence/abc123.jpg", savedRequest.EvidenceFileUrl);
        Assert.Equal("damage.jpg", savedRequest.EvidenceFileName);
        Assert.Equal("image/jpeg", savedRequest.EvidenceContentType);
    }

    private static async Task<HttpResponseMessage> Upload(
        HttpClient client,
        string fileName,
        string contentType,
        byte[] content)
    {
        using var form = new MultipartFormDataContent();
        var fileContent = new ByteArrayContent(content);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        form.Add(fileContent, "file", fileName);
        return await client.PostAsync("/api/AssistanceRequests/evidence", form);
    }

    private static void DeleteUploadedEvidence(TestApiFactory factory, string fileUrl)
    {
        var fileName = Path.GetFileName(fileUrl);
        var webRoot = factory.Services.GetRequiredService<Microsoft.AspNetCore.Hosting.IWebHostEnvironment>().WebRootPath;
        var path = Path.Combine(webRoot, "uploads", "evidence", fileName);
        if (File.Exists(path))
        {
            File.Delete(path);
        }
    }
}
