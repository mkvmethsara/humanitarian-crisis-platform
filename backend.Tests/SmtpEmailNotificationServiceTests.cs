using System.Net.Mail;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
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

        public Task SendAsync(
            SmtpSettings settings,
            string recipientEmail,
            string subject,
            string body,
            CancellationToken cancellationToken)
        {
            SendCount++;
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
