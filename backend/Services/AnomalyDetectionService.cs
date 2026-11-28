using System.Collections.Concurrent;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Services;

public class AnomalyDetectionService : IAnomalyDetectionService
{
    private static readonly ConcurrentDictionary<string, ConcurrentQueue<DateTime>> SubmissionTimes = new();
    private static readonly TimeSpan SubmissionWindow = TimeSpan.FromMinutes(10);
    private static readonly Timer SubmissionTimesCleanupTimer = new(
        static _ => CleanupExpiredSubmissionQueues(DateTime.UtcNow - SubmissionWindow),
        null,
        TimeSpan.FromMinutes(1),
        TimeSpan.FromMinutes(1));
    private readonly ApplicationDbContext _context;
    private readonly ILogger<AnomalyDetectionService> _logger;

    public AnomalyDetectionService(
        ApplicationDbContext context,
        ILogger<AnomalyDetectionService> logger)
    {
        _context = context;
        _logger = logger;
    }

    public async Task<AnomalyDetectionResult> DetectAsync(
        AssistanceRequest request,
        string? ipAddress,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        var reasons = new List<string>();

        if (request.Latitude < 5.8 || request.Latitude > 9.9 ||
            request.Longitude < 79.5 || request.Longitude > 82.0)
        {
            reasons.Add("Coordinates are outside the valid Sri Lanka bounding box");
        }

        var text = $"{request.Title} {request.Description}".Trim();
        if (IsShortOrRepeated(text) || IsGibberish(text))
        {
            reasons.Add("Text appears unusually short, repetitive, or gibberish/spam");
        }

        var normalizedPhone = NormalizePhone(request.ContactNumber);
        var cutoff = DateTime.UtcNow - SubmissionWindow;

        if (!string.IsNullOrWhiteSpace(normalizedPhone))
        {
            var recentIds = await _context.AiDecisionAuditLogs
                .AsNoTracking()
                .Where(log => log.CreatedAt >= cutoff)
                .Select(log => log.AssistanceRequestId)
                .Distinct()
                .ToListAsync(cancellationToken);

            var phoneBurst = await _context.AssistanceRequests
                .AsNoTracking()
                .Where(existing => recentIds.Contains(existing.Id))
                .Select(existing => existing.ContactNumber)
                .ToListAsync(cancellationToken);

            if (phoneBurst.Count(value =>
                    !string.IsNullOrWhiteSpace(value) &&
                    NormalizePhone(value) == normalizedPhone) >= 2)
            {
                reasons.Add($"Rapid submission burst for phone number {normalizedPhone}");
            }
        }

        if (!string.IsNullOrWhiteSpace(ipAddress))
        {
            var ipReason = RecordBurst($"ip:{ipAddress}", cutoff);
            if (ipReason) reasons.Add($"Rapid submission burst from IP {ipAddress}");
        }
        if (!string.IsNullOrWhiteSpace(normalizedPhone))
        {
            RecordBurst($"phone:{normalizedPhone}", cutoff);
        }

        var result = new AnomalyDetectionResult(reasons.Count > 0, reasons.Count > 0
            ? string.Join("; ", reasons.Distinct(StringComparer.OrdinalIgnoreCase))
            : null);

        request.IsSuspicious = result.IsSuspicious;
        request.AnomalyReason = result.Reason;

        if (result.IsSuspicious)
        {
            _context.AuditLogs.Add(new AuditLog
            {
                AssistanceRequestId = request.Id,
                Action = "SuspiciousRequestReview",
                OldValue = "False",
                NewValue = "True",
                UserEmail = "system",
                Timestamp = DateTime.UtcNow
            });
            await _context.SaveChangesAsync(cancellationToken);
            _logger.LogWarning(
                "Request {RequestId} flagged for coordinator review: {Reason}",
                request.Id,
                result.Reason);
        }

        return result;
    }

    private static bool RecordBurst(string key, DateTime cutoff)
    {
        var now = DateTime.UtcNow;
        GC.KeepAlive(SubmissionTimesCleanupTimer);

        while (true)
        {
            var queue = SubmissionTimes.GetOrAdd(key, _ => new ConcurrentQueue<DateTime>());
            lock (queue)
            {
                if (!SubmissionTimes.TryGetValue(key, out var currentQueue) ||
                    !ReferenceEquals(currentQueue, queue))
                {
                    continue;
                }

                RemoveExpiredTimestamps(queue, cutoff);
                queue.Enqueue(now);
                return queue.Count >= 3;
            }
        }
    }

    private static void CleanupExpiredSubmissionQueues(DateTime cutoff)
    {
        foreach (var entry in SubmissionTimes)
        {
            lock (entry.Value)
            {
                if (!SubmissionTimes.TryGetValue(entry.Key, out var currentQueue) ||
                    !ReferenceEquals(currentQueue, entry.Value))
                {
                    continue;
                }

                RemoveExpiredTimestamps(entry.Value, cutoff);
                if (entry.Value.IsEmpty)
                {
                    ((ICollection<KeyValuePair<string, ConcurrentQueue<DateTime>>>)SubmissionTimes)
                        .Remove(new KeyValuePair<string, ConcurrentQueue<DateTime>>(entry.Key, entry.Value));
                }
            }
        }
    }

    private static void RemoveExpiredTimestamps(ConcurrentQueue<DateTime> queue, DateTime cutoff)
    {
        while (queue.TryPeek(out var timestamp) && timestamp < cutoff)
        {
            queue.TryDequeue(out _);
        }
    }

    private static string NormalizePhone(string? phone)
    {
        if (string.IsNullOrWhiteSpace(phone)) return string.Empty;
        return new string(phone.Where(char.IsDigit).ToArray());
    }

    private static bool IsShortOrRepeated(string text)
    {
        if (text.Length < 8) return true;
        var words = text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        return words.Length > 0 &&
               words.Distinct(StringComparer.OrdinalIgnoreCase).Count() == 1 &&
               words.Length >= 3;
    }

    private static bool IsGibberish(string text)
    {
        var letters = text.Count(char.IsLetter);
        if (letters < 6) return false;
        var alpha = new string(text.Where(char.IsLetter).ToArray()).ToLowerInvariant();
        var vowels = alpha.Count(c => "aeiou".Contains(c));
        var vowelRatio = (double)vowels / alpha.Length;
        return vowelRatio < 0.12;
    }
}
