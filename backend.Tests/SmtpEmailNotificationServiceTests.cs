using System.Net.Mail;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.Extensions.Configuration;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class SmtpEmailNotificationServiceTests
{
    [Fact]
    public async Task SendAsync_WithDuplicateIdempotencyKey_SendsAndRecordsOnce()
    {
        await using var context = CreateContext();
        var mailSender = new RecordingMailSender();
        var service = CreateService(context, CreateEnabledSettings(), mailSender);

        await service.SendAsync("dispatch:req-1:vol-1", "volunteer@example.com", "Dispatch", "Dispatch", "Assigned");
        await service.SendAsync("dispatch:req-1:vol-1", "volunteer@example.com", "Dispatch", "Dispatch", "Assigned");

        Assert.Equal(1, mailSender.SendCount);
        var log = await context.NotificationLogs.SingleAsync();
        Assert.Equal("Sent", log.Status);
        Assert.Equal("volunteer@example.com", log.RecipientEmail);
    }

    [Fact]
    public async Task SendAsync_WhenSmtpIsDisabled_RecordsSimulatedWithoutSending()
    {
        await using var context = CreateContext();
        var mailSender = new RecordingMailSender();
        var service = CreateService(context, new SmtpSettings(), mailSender);

        await service.SendAsync("status:req-1:Resolved", "requester@example.com", "Status", "Status", "Resolved");

        Assert.Equal(0, mailSender.SendCount);
        Assert.Equal("Simulated", (await context.NotificationLogs.SingleAsync()).Status);
    }

    [Fact]
    public async Task SendAsync_WhenSmtpFails_RecordsFailureWithoutThrowing()
    {
        await using var context = CreateContext();
        var mailSender = new RecordingMailSender
        {
            ExceptionToThrow = new SmtpException("SMTP unavailable")
        };
        var service = CreateService(context, CreateEnabledSettings(), mailSender);

        var exception = await Record.ExceptionAsync(() =>
            service.SendAsync("status:req-2:Closed", "requester@example.com", "Status", "Status", "Closed"));

        Assert.Null(exception);
        var log = await context.NotificationLogs.SingleAsync();
        Assert.Equal("Failed", log.Status);
        Assert.Equal("SMTP unavailable", log.ErrorMessage);
    }

    [Fact]
    public async Task SendAsync_WhenSmtpTimesOut_RecordsFailureWithoutThrowing()
    {
        await using var context = CreateContext();
        var mailSender = new RecordingMailSender
        {
            ExceptionToThrow = new TimeoutException("SMTP timed out")
        };
        var service = CreateService(context, CreateEnabledSettings(), mailSender);

        var exception = await Record.ExceptionAsync(() =>
            service.SendAsync("dispatch:req-2:vol-2", "volunteer@example.com", "Dispatch", "Dispatch", "Assigned"));

        Assert.Null(exception);
        var log = await context.NotificationLogs.SingleAsync();
        Assert.Equal("Failed", log.Status);
        Assert.Equal("SMTP timed out", log.ErrorMessage);
    }

    [Fact]
    public async Task SendAsync_RetriesTransientFailureThenSucceeds()
    {
        await using var context = CreateContext();
        var mailSender = new FailThenSucceedMailSender();
        var service = CreateService(context, CreateEnabledSettings(), mailSender);

        await service.SendAsync("dispatch:req-retry:vol-retry", "volunteer@example.com", "Dispatch", "Dispatch", "Assigned");

        Assert.Equal(3, mailSender.SendCount);
        Assert.Equal("Sent", (await context.NotificationLogs.SingleAsync()).Status);
    }

    [Fact]
    public async Task SendAsync_PasswordResetPreservesBrandedMessageBody()
    {
        await using var context = CreateContext();
        var mailSender = new RecordingMailSender();
        var service = new SmtpEmailNotificationService(
            context,
            Options.Create(CreateEnabledSettings()),
            mailSender,
            NullLogger<SmtpEmailNotificationService>.Instance,
            new NotificationTemplateService());
        const string body = "<!DOCTYPE html><html><body>123456 Expires in: 2 minutes</body></html>";

        await service.SendAsync(
            "password-reset:user-id:unique",
            "requester@example.com",
            "Your Human Aid password reset code",
            "PasswordReset",
            body);

        Assert.Equal("Your Human Aid password reset code", mailSender.LastSubject);
        Assert.Equal(body, mailSender.LastBody);
    }

    [Fact]
    public async Task SendAsync_PasswordResetUsesEmailConfigurationWithSharedSmtpSender()
    {
        await using var context = CreateContext();
        var mailSender = new RecordingMailSender();
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Email:SmtpHost"] = "reset-smtp.example.com",
                ["Email:SmtpPort"] = "2525",
                ["Email:Username"] = "reset-user",
                ["Email:Password"] = "reset-password",
                ["Email:FromAddress"] = "reset@example.com",
                ["Smtp:FromName"] = "Human Aid Operations"
            })
            .Build();
        var service = new SmtpEmailNotificationService(
            context,
            Options.Create(new SmtpSettings()),
            mailSender,
            NullLogger<SmtpEmailNotificationService>.Instance,
            configuration: configuration);

        await service.SendAsync(
            "password-reset:user-id:configured",
            "requester@example.com",
            "Reset",
            "PasswordReset",
            "<!DOCTYPE html><html><body>123456</body></html>");

        Assert.Equal("reset-smtp.example.com", mailSender.LastSettings?.Host);
        Assert.Equal(2525, mailSender.LastSettings?.Port);
        Assert.Equal("reset-user", mailSender.LastSettings?.Username);
        Assert.Equal("reset-password", mailSender.LastSettings?.Password);
        Assert.Equal("reset@example.com", mailSender.LastSettings?.FromEmail);
        Assert.Equal("Human Aid Operations", mailSender.LastSettings?.FromName);
    }

    [Fact]
    public void SmtpSettings_FromConfigurationDefaultsFromNameToHumanAid()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>())
            .Build();

        var settings = SmtpSettings.FromConfiguration(configuration, new SmtpSettings());

        Assert.Equal("Human Aid", settings.FromName);
    }

    [Fact]
    public void SmtpMailSender_CreatesNamedSenderWithPlainTextAndHtmlViews()
    {
        var settings = CreateEnabledSettings();
        settings.FromName = string.Empty;
        const string setupUrl = "https://human-aid.example.com/forgot-password";
        var htmlBody =
            $"<!DOCTYPE html><html><body><p>Choose your password.</p><a href=\"{setupUrl}\">Set your password</a></body></html>";

        using var message = SmtpMailSender.CreateMailMessage(
            settings,
            "recipient@example.com",
            "Invitation",
            htmlBody);

        Assert.Equal("Human Aid", message.From?.DisplayName);
        Assert.Equal(2, message.AlternateViews.Count);
        Assert.Equal("text/plain", message.AlternateViews[0].ContentType.MediaType);
        Assert.Equal("text/html", message.AlternateViews[1].ContentType.MediaType);
        var plainTextView = message.AlternateViews[0]
            ?? throw new InvalidOperationException("The plain-text alternate view was not created.");
        using var plainTextReader = new StreamReader(plainTextView.ContentStream);
        Assert.Contains(setupUrl, plainTextReader.ReadToEnd(), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("localhost")]
    [InlineData("127.0.0.1")]
    public async Task SendOnboardingInvitation_LoopbackSetupUrlIncludesButtonAndHidesLocalInviter(string host)
    {
        await using var context = CreateContext();
        var mailSender = new RecordingMailSender();
        var service = CreateService(context, CreateEnabledSettings(), mailSender);
        var setupUrl = $"http://{host}:5173/forgot-password?setup=1";

        var sent = await service.SendOnboardingInvitationAsync(
            $"user-onboarding:{host}",
            "new-staff@example.com",
            "New Staff Member",
            "coordinator@humanaid.local",
            "FieldVolunteer",
            "123456",
            setupUrl);

        Assert.True(sent);
        var sentBody = mailSender.LastBody
            ?? throw new InvalidOperationException("The onboarding email body was not captured.");
        Assert.Contains("Human Aid Administration", sentBody, StringComparison.Ordinal);
        Assert.Contains($"href=\"{setupUrl}\"", sentBody, StringComparison.Ordinal);
        Assert.Contains("Set your password", sentBody, StringComparison.Ordinal);
        Assert.Contains("background:#0d9488", sentBody, StringComparison.Ordinal);
        Assert.DoesNotContain("coordinator@humanaid.local", sentBody, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task SendAsync_PasswordResetLogsAndRethrowsSmtpFailure()
    {
        await using var context = CreateContext();
        var mailSender = new RecordingMailSender
        {
            ExceptionToThrow = new SmtpException("SMTP unavailable")
        };
        var service = CreateService(context, CreateEnabledSettings(), mailSender);

        var exception = await Assert.ThrowsAsync<SmtpException>(() =>
            service.SendAsync(
                "password-reset:user-id:failure",
                "requester@example.com",
                "Reset",
                "PasswordReset",
                "<!DOCTYPE html><html><body>123456</body></html>"));

        Assert.Equal("SMTP unavailable", exception.Message);
        var log = await context.NotificationLogs.SingleAsync();
        Assert.Equal("Failed", log.Status);
        Assert.Equal("SMTP unavailable", log.ErrorMessage);
    }

    [Fact]
    public async Task SendAsync_PasswordResetWithoutSmtpConfigurationDoesNotSimulateSuccess()
    {
        await using var context = CreateContext();
        var mailSender = new RecordingMailSender();
        var service = CreateService(context, new SmtpSettings(), mailSender);

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            service.SendAsync(
                "password-reset:user-id:missing-config",
                "requester@example.com",
                "Reset",
                "PasswordReset",
                "<!DOCTYPE html><html><body>123456</body></html>"));

        Assert.Equal(0, mailSender.SendCount);
        Assert.Equal("Failed", (await context.NotificationLogs.SingleAsync()).Status);
    }

    private static ApplicationDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"Notifications-{Guid.NewGuid():N}")
            .Options);

    private static SmtpEmailNotificationService CreateService(
        ApplicationDbContext context,
        SmtpSettings settings,
        ISmtpMailSender mailSender) =>
        new(
            context,
            Options.Create(settings),
            mailSender,
            NullLogger<SmtpEmailNotificationService>.Instance);

    private static SmtpSettings CreateEnabledSettings() =>
        new()
        {
            Enabled = true,
            Host = "smtp.example.com",
            Port = 587,
            Username = "user",
            Password = "password",
            FromEmail = "noreply@example.com"
        };

    private sealed class RecordingMailSender : ISmtpMailSender
    {
        public int SendCount { get; private set; }

        public Exception? ExceptionToThrow { get; init; }

        public string? LastSubject { get; private set; }

        public string? LastBody { get; private set; }

        public SmtpSettings? LastSettings { get; private set; }

        public Task SendAsync(
            SmtpSettings settings,
            string recipientEmail,
            string subject,
            string body,
            CancellationToken cancellationToken)
        {
            SendCount++;
            LastSettings = settings;
            LastSubject = subject;
            LastBody = body;
            return ExceptionToThrow is null
                ? Task.CompletedTask
                : Task.FromException(ExceptionToThrow);
        }
    }

    private sealed class FailThenSucceedMailSender : ISmtpMailSender
    {
        public int SendCount { get; private set; }

        public Task SendAsync(
            SmtpSettings settings,
            string recipientEmail,
            string subject,
            string body,
            CancellationToken cancellationToken)
        {
            SendCount++;
            return SendCount < 3
                ? Task.FromException(new SmtpException("Transient SMTP failure"))
                : Task.CompletedTask;
        }
    }
}
