using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;

namespace HumanitarianPlatform.API.Services;

public class CrisisClassificationService : ICrisisClassificationService
{
    private const double ConfidenceScore = 0.85;

    private static readonly string[] CriticalKeywords =
    [
        "fire",
        "casualty",
        "casualties",
        "trapped"
    ];

    private static readonly string[] HighKeywords =
    [
        "flood",
        "flooding",
        "collapse",
        "collapsed"
    ];

    private static readonly string[] MediumKeywords =
    [
        "urgent",
        "injured",
        "emergency",
        "help",
        "shelter",
        "food",
        "water"
    ];

    private readonly ApplicationDbContext _context;

    public CrisisClassificationService(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<CrisisSeverity> ClassifySeverityAsync(AssistanceRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);

        var description = request.Description;
        var severity = ContainsAny(description, CriticalKeywords)
            ? CrisisSeverity.Critical
            : ContainsAny(description, HighKeywords)
                ? CrisisSeverity.High
                : ContainsAny(description, MediumKeywords)
                    ? CrisisSeverity.Medium
                    : CrisisSeverity.Low;

        request.Severity = severity;
        _context.AiDecisionAuditLogs.Add(new AiDecisionAuditLog
        {
            AssistanceRequestId = request.Id,
            AiRecommendation = severity.ToString(),
            ConfidenceScore = ConfidenceScore,
            HumanOverrideApplied = false
        });

        await _context.SaveChangesAsync();
        return severity;
    }

    private static bool ContainsAny(string description, IEnumerable<string> keywords) =>
        keywords.Any(keyword => description.Contains(keyword, StringComparison.OrdinalIgnoreCase));
}
