using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using System.Text;
using System.Text.Json;

namespace HumanitarianPlatform.API.Services;

public class CrisisClassificationService : ICrisisClassificationService
{
    private const double ConfidenceScore = 0.85;
    private const int GeminiTimeoutSeconds = 5;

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
    private readonly HttpClient _httpClient;
    private readonly IConfiguration _configuration;
    private readonly ILogger<CrisisClassificationService> _logger;

    public CrisisClassificationService(
        ApplicationDbContext context,
        HttpClient httpClient,
        IConfiguration configuration,
        ILogger<CrisisClassificationService> logger)
    {
        _context = context;
        _httpClient = httpClient;
        _configuration = configuration;
        _logger = logger;
    }

    public async Task<CrisisSeverity> ClassifySeverityAsync(AssistanceRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);

        var (severity, confidenceScore) = await GetClassificationAsync(request);

        request.Severity = severity;
        _context.AiDecisionAuditLogs.Add(new AiDecisionAuditLog
        {
            AssistanceRequestId = request.Id,
            AiRecommendation = severity.ToString(),
            ConfidenceScore = confidenceScore,
            HumanOverrideApplied = false
        });

        await _context.SaveChangesAsync();
        return severity;
    }

    private async Task<(CrisisSeverity Severity, double ConfidenceScore)> GetClassificationAsync(
        AssistanceRequest request)
    {
        var apiKey = _configuration["Gemini:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            _logger.LogWarning("Gemini API key is not configured. Falling back to keyword heuristic.");
            return (GetHeuristicSeverity(request.Description), ConfidenceScore);
        }

        var model = _configuration["Gemini:Model"];
        if (string.IsNullOrWhiteSpace(model))
        {
            model = "gemini-3.5-flash-lite";
        }

        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(GeminiTimeoutSeconds));
            var prompt = $$"""
                Classify the following crisis request into exactly one of these severity levels:
                Low, Medium, High, or Critical.

                Return strict JSON only, with no markdown code fences:
                {"severity":"<Low|Medium|High|Critical>","confidenceScore":<number from 0.0 to 1.0>}

                Title: {{request.Title}}
                Description: {{request.Description}}
                CrisisType: {{request.CrisisType}}
                """;

            var payload = JsonSerializer.Serialize(new
            {
                contents = new[]
                {
                    new
                    {
                        parts = new[]
                        {
                            new { text = prompt }
                        }
                    }
                }
            });

            var endpoint =
                $"https://generativelanguage.googleapis.com/v1beta/models/{Uri.EscapeDataString(model)}:generateContent?key={Uri.EscapeDataString(apiKey)}";

            using var content = new StringContent(payload, Encoding.UTF8, "application/json");
            using var response = await TransientRetry.ExecuteHttpAsync(
                attemptToken =>
                {
                    var attemptContent = new StringContent(payload, Encoding.UTF8, "application/json");
                    return _httpClient.PostAsync(endpoint, attemptContent, attemptToken);
                },
                timeout.Token);
            response.EnsureSuccessStatusCode();

            await using var responseStream = await response.Content.ReadAsStreamAsync(timeout.Token);
            using var responseJson = await JsonDocument.ParseAsync(responseStream, cancellationToken: timeout.Token);

            var candidates = responseJson.RootElement.GetProperty("candidates");
            var text = candidates[0]
                .GetProperty("content")
                .GetProperty("parts")[0]
                .GetProperty("text")
                .GetString();

            if (string.IsNullOrWhiteSpace(text))
            {
                throw new JsonException("Gemini returned an empty response text.");
            }

            var normalizedText = text.Trim();
            if (normalizedText.StartsWith("```", StringComparison.Ordinal))
            {
                var firstNewLine = normalizedText.IndexOf('\n');
                if (firstNewLine >= 0)
                {
                    normalizedText = normalizedText[(firstNewLine + 1)..].Trim();
                }

                if (normalizedText.EndsWith("```", StringComparison.Ordinal))
                {
                    normalizedText = normalizedText[..^3].Trim();
                }
            }

            using var classificationJson = JsonDocument.Parse(normalizedText);
            var root = classificationJson.RootElement;
            var severityText = root.GetProperty("severity").GetString();
            var confidenceScore = root.GetProperty("confidenceScore").GetDouble();

            if (!Enum.TryParse<CrisisSeverity>(severityText, ignoreCase: true, out var severity) ||
                !Enum.IsDefined(severity) ||
                double.IsNaN(confidenceScore) ||
                double.IsInfinity(confidenceScore))
            {
                throw new JsonException("Gemini returned invalid classification data.");
            }

            confidenceScore = Math.Clamp(confidenceScore, 0.0, 1.0);
            return (severity, confidenceScore);
        }
        catch (Exception exception)
        {
            _logger.LogWarning(
                exception,
                "Gemini classification failed. Falling back to keyword heuristic.");
            return (GetHeuristicSeverity(request.Description), ConfidenceScore);
        }
    }

    private static CrisisSeverity GetHeuristicSeverity(string description)
    {
        return ContainsAny(description, CriticalKeywords)
            ? CrisisSeverity.Critical
            : ContainsAny(description, HighKeywords)
                ? CrisisSeverity.High
                : ContainsAny(description, MediumKeywords)
                    ? CrisisSeverity.Medium
                    : CrisisSeverity.Low;
    }

    private static bool ContainsAny(string description, IEnumerable<string> keywords) =>
        keywords.Any(keyword => description.Contains(keyword, StringComparison.OrdinalIgnoreCase));
}
