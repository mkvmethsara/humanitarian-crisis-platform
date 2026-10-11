namespace HumanitarianPlatform.API.Services;

public interface IAiDecisionService
{
    Task<string> AnalyzeRequestUrgencyAsync(string description);
}

public class AiDecisionService : IAiDecisionService
{
    private static readonly string[] CriticalKeywords =
    [
        "trapped",
        "blood",
        "immediate"
    ];

    private static readonly string[] MediumKeywords =
    [
        "urgent",
        "injured",
        "emergency",
        "help"
    ];

    public Task<string> AnalyzeRequestUrgencyAsync(string description)
    {
        ArgumentNullException.ThrowIfNull(description);

        var normalizedDescription = description.Trim();

        if (CriticalKeywords.Any(keyword => normalizedDescription.Contains(keyword, StringComparison.OrdinalIgnoreCase)))
        {
            return Task.FromResult("Critical");
        }

        if (MediumKeywords.Any(keyword => normalizedDescription.Contains(keyword, StringComparison.OrdinalIgnoreCase)))
        {
            return Task.FromResult("Medium");
        }

        return Task.FromResult("Low");
    }
}