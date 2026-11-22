using HumanitarianPlatform.API.Services;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class NotificationTemplateServiceTests
{
    [Fact]
    public void Generate_EnglishSinhalaAndTamil_ProducesDistinctTemplates()
    {
        var service = new NotificationTemplateService();
        var id = Guid.NewGuid();

        var english = service.Generate("en", "RequestReceived", "Flood assistance", id);
        var sinhala = service.Generate("si", "RequestReceived", "Flood assistance", id);
        var tamil = service.Generate("ta", "RequestReceived", "Flood assistance", id);

        Assert.NotEqual(english.Subject, sinhala.Subject);
        Assert.NotEqual(english.Subject, tamil.Subject);
        Assert.NotEqual(sinhala.Subject, tamil.Subject);
        Assert.NotEqual(english.Body, sinhala.Body);
        Assert.NotEqual(english.Body, tamil.Body);
        Assert.NotEqual(sinhala.Body, tamil.Body);
    }

    [Fact]
    public void Generate_AllEventTypes_ProducesLocalizedSubjectAndBody()
    {
        var service = new NotificationTemplateService();
        var id = Guid.NewGuid();

        foreach (var language in new[] { "en", "si", "ta" })
        {
            foreach (var eventType in new[] { "RequestReceived", "VolunteerDispatched", "StatusUpdated", "RequestResolved" })
            {
                var template = service.Generate(language, eventType, "Emergency request", id, "Resolved");
                Assert.False(string.IsNullOrWhiteSpace(template.Subject));
                Assert.False(string.IsNullOrWhiteSpace(template.Body));
            }
        }
    }
}
