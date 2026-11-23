using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Services;

public class CrisisClassificationService : ICrisisClassificationService
{
    private const double DefaultConfidence = 0.85;
    private const int GeminiTimeoutSeconds = 5;

    private static readonly string[] CriticalKeywords = ["fire", "casualty", "casualties", "trapped", "not breathing", "cardiac", "bleeding heavily"];
    private static readonly string[] HighKeywords = ["flood", "flooding", "collapse", "collapsed", "landslide", "tsunami", "injured"];
    private static readonly string[] MediumKeywords = ["urgent", "emergency", "help", "shelter", "food", "water", "evacuate", "stranded"];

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

        var result = await GetClassificationAsync(request);
        request.Severity = result.Severity;
        request.PredictedCategory = result.Category;
        request.Confidence = result.Confidence;
        request.Rationale = result.Rationale;
        request.PriorityScore = await ComputePriorityScoreAsync(request, result.Severity);

        _context.AiDecisionAuditLogs.Add(new AiDecisionAuditLog
        {
            AssistanceRequestId = request.Id,
            AiRecommendation = result.Severity.ToString(),
            ConfidenceScore = result.Confidence,
            Rationale = result.Rationale,
            HumanOverrideApplied = false
        });

        await _context.SaveChangesAsync();
        return result.Severity;
    }

    private async Task<(CrisisSeverity Severity, double Confidence, string Category, string Rationale)> GetClassificationAsync(
        AssistanceRequest request)
    {
        var apiKey = _configuration["Gemini:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            _logger.LogWarning("Gemini API key is not configured. Falling back to keyword heuristic.");
            return GetFallbackClassification(request);
        }

        var model = _configuration["Gemini:Model"];
        if (string.IsNullOrWhiteSpace(model)) model = "gemini-3.5-flash-lite";

        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(GeminiTimeoutSeconds));
            var prompt = $$"""
                Classify the crisis request. Severity must be Low, Medium, High, or Critical.
                PredictedCategory must be exactly one of: Medical, Food/Water, Shelter, Evacuation, Accessibility.
                Return strict JSON only. The rationale must be concise (1-2 sentences), explain the supporting evidence
                in the request, and state the selected severity and confidence as a percentage.
                {"severity":"<Low|Medium|High|Critical>","confidenceScore":<0.0-1.0>,"predictedCategory":"<category>","rationale":"<1-2 sentence supporting rationale>"}

                Title: {{request.Title}}
                Description: {{request.Description}}
                CrisisType: {{request.CrisisType}}
                """;

            var payload = JsonSerializer.Serialize(new
            {
                contents = new[] { new { parts = new[] { new { text = prompt } } } }
            });
            var endpoint = $"https://generativelanguage.googleapis.com/v1beta/models/{Uri.EscapeDataString(model)}:generateContent?key={Uri.EscapeDataString(apiKey)}";

            using var content = new StringContent(payload, Encoding.UTF8, "application/json");
            using var response = await TransientRetry.ExecuteHttpAsync(
                attemptToken =>
                {
                    using var attemptContent = new StringContent(payload, Encoding.UTF8, "application/json");
                    return _httpClient.PostAsync(endpoint, attemptContent, attemptToken);
                },
                timeout.Token);
            response.EnsureSuccessStatusCode();

            await using var responseStream = await response.Content.ReadAsStreamAsync(timeout.Token);
            using var responseJson = await JsonDocument.ParseAsync(responseStream, cancellationToken: timeout.Token);
            var text = responseJson.RootElement.GetProperty("candidates")[0]
                .GetProperty("content").GetProperty("parts")[0].GetProperty("text").GetString();
            if (string.IsNullOrWhiteSpace(text)) throw new JsonException("Gemini returned an empty response.");

            var normalized = StripMarkdown(text);
            using var classificationJson = JsonDocument.Parse(normalized);
            var root = classificationJson.RootElement;
            var severityText = root.TryGetProperty("severity", out var severityElement) ? severityElement.GetString() : null;
            var categoryText = root.TryGetProperty("predictedCategory", out var categoryElement) ? categoryElement.GetString() : null;
            var confidence = root.TryGetProperty("confidenceScore", out var confidenceElement) ? confidenceElement.GetDouble() : DefaultConfidence;
            var rationale = root.TryGetProperty("rationale", out var rationaleElement) ? rationaleElement.GetString() : null;

            if (!Enum.TryParse<CrisisSeverity>(severityText, true, out var severity) ||
                !Enum.IsDefined(severity) ||
                !IsValidCategory(categoryText) ||
                double.IsNaN(confidence) || double.IsInfinity(confidence))
            {
                throw new JsonException("Gemini returned invalid classification data.");
            }

            confidence = Math.Clamp(confidence, 0, 1);
            rationale = string.IsNullOrWhiteSpace(rationale)
                ? $"Classified as {severity} ({confidence:P0}) based on the reported crisis details."
                : rationale.Trim();
            return (severity, confidence, NormalizeCategory(categoryText!), rationale);
        }
        catch (Exception exception)
        {
            _logger.LogWarning(exception, "Gemini classification failed. Falling back to keyword heuristic.");
            return GetFallbackClassification(request);
        }
    }

    private static (CrisisSeverity Severity, double Confidence, string Category, string Rationale) GetFallbackClassification(
        AssistanceRequest request)
    {
        var text = request.Description;
        var severity = ContainsAny(text, CriticalKeywords) ? CrisisSeverity.Critical :
                       ContainsAny(text, HighKeywords) ? CrisisSeverity.High :
                       ContainsAny(text, MediumKeywords) ? CrisisSeverity.Medium : CrisisSeverity.Low;
        var categoryText = $"{request.Title} {request.Description} {request.CrisisType}";
        var category = ContainsAny(categoryText, ["injur", "medical", "bleeding", "patient", "doctor", "hospital", "breathing"])
            ? "Medical"
            : ContainsAny(text, ["evacuat", "stranded", "trapped", "flood"])
                ? "Evacuation"
                : ContainsAny(text, ["shelter", "roof", "collapsed", "housing"])
                    ? "Shelter"
                    : ContainsAny(text, ["wheelchair", "disabled", "accessibility", "mobility"])
                        ? "Accessibility"
                        : "Food/Water";
        var severityKeywords = severity switch
        {
            CrisisSeverity.Critical => CriticalKeywords,
            CrisisSeverity.High => HighKeywords,
            CrisisSeverity.Medium => MediumKeywords,
            _ => Array.Empty<string>()
        };
        var matchedKeywords = severityKeywords
            .Where(keyword => text.Contains(keyword, StringComparison.OrdinalIgnoreCase))
            .ToArray();
        var evidence = matchedKeywords.Length > 0
            ? $"the description mentions {string.Join(" and ", matchedKeywords.Take(2))}"
            : "no urgent danger keywords were detected in the description";
        var rationale = $"Classified as {severity} ({DefaultConfidence:P0}) because {evidence}.";
        return (severity, DefaultConfidence, category, rationale);
    }

    private async Task<int> ComputePriorityScoreAsync(AssistanceRequest request, CrisisSeverity severity)
    {
        var score = severity switch
        {
            CrisisSeverity.Critical => 75,
            CrisisSeverity.High => 58,
            CrisisSeverity.Medium => 38,
            _ => 18
        };
        var text = $"{request.Title} {request.Description}";
        if (ContainsAny(text, ["life", "dying", "not breathing", "trapped", "bleeding", "fire", "casualty"])) score += 16;
        if (request.RequesterId.HasValue)
        {
            var profile = await _context.HouseholdProfiles
                .AsNoTracking()
                .SingleOrDefaultAsync(profile => profile.UserId == request.RequesterId.Value);
            if (profile is not null)
            {
                if (profile.HouseholdSize >= 5) score += 5;
                if (profile.HasElderlyOrChildren) score += 5;
                if (!string.IsNullOrWhiteSpace(profile.AccessibilityNeeds) || !string.IsNullOrWhiteSpace(profile.MedicalNotes)) score += 5;
            }
        }
        return Math.Clamp(score, 0, 100);
    }

    private static string StripMarkdown(string text)
    {
        var normalized = text.Trim();
        if (!normalized.StartsWith("```", StringComparison.Ordinal)) return normalized;
        var firstNewLine = normalized.IndexOf('\n');
        if (firstNewLine >= 0) normalized = normalized[(firstNewLine + 1)..].Trim();
        if (normalized.EndsWith("```", StringComparison.Ordinal)) normalized = normalized[..^3].Trim();
        return normalized;
    }

    private static bool IsValidCategory(string? category) =>
        category is "Medical" or "Food/Water" or "Shelter" or "Evacuation" or "Accessibility";

    private static string NormalizeCategory(string category) => category.Trim();
    private static bool ContainsAny(string text, IEnumerable<string> keywords) =>
        keywords.Any(keyword => text.Contains(keyword, StringComparison.OrdinalIgnoreCase));
}
