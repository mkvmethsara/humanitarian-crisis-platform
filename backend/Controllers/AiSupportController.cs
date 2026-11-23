using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.RateLimiting;

namespace HumanitarianPlatform.API.Controllers;

[ApiController]
[Route("api/ai/support")]
public class AiSupportController : ControllerBase
{
    private const int GeminiTimeoutSeconds = 5;
    private readonly IConfiguration _configuration;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly ILogger<AiSupportController> _logger;
    private readonly ApplicationDbContext _context;

    public AiSupportController(
        IConfiguration configuration,
        IHttpClientFactory httpClientFactory,
        ILogger<AiSupportController> logger,
        ApplicationDbContext context)
    {
        _configuration = configuration;
        _httpClientFactory = httpClientFactory;
        _logger = logger;
        _context = context;
    }

    [Authorize(Roles = "Coordinator")]
    [HttpPost("/api/ai/crisis-summary")]
    public async Task<ActionResult<CrisisBriefingResponse>> GenerateCrisisSummary(
        CancellationToken cancellationToken)
    {
        var activeEvents = await _context.CrisisEvents
            .AsNoTracking()
            .Where(crisisEvent => crisisEvent.IsActive)
            .OrderByDescending(crisisEvent => crisisEvent.CreatedAt)
            .Take(20)
            .ToListAsync(cancellationToken);

        var openRequests = await _context.AssistanceRequests
            .AsNoTracking()
            .Where(request =>
                request.Status != RequestStatus.Resolved &&
                request.Status != RequestStatus.Closed)
            .ToListAsync(cancellationToken);

        var criticalRequestCount = openRequests.Count(request => request.Severity == CrisisSeverity.Critical);
        var escalatedRequestCount = openRequests.Count(request =>
            request.Severity is CrisisSeverity.High or CrisisSeverity.Critical);

        var topAffectedAreas = activeEvents
            .Where(crisisEvent => !string.IsNullOrWhiteSpace(crisisEvent.OperationalArea))
            .GroupBy(crisisEvent => crisisEvent.OperationalArea.Trim(), StringComparer.OrdinalIgnoreCase)
            .OrderByDescending(group => group.Count())
            .Take(5)
            .Select(group => group.Key)
            .ToArray();

        var lowStockItems = await _context.InventoryItems
            .AsNoTracking()
            .Where(item => item.Quantity - item.AllocatedQuantity <= item.MinimumThreshold)
            .OrderBy(item => item.Quantity - item.AllocatedQuantity)
            .Take(10)
            .Select(item => new LowStockItem(item.Name, item.Quantity - item.AllocatedQuantity, item.Unit, item.Location))
            .ToListAsync(cancellationToken);

        var context = new CrisisBriefingData(
            activeEvents.Select(crisisEvent => crisisEvent.Name).ToArray(),
            topAffectedAreas,
            openRequests.Count,
            criticalRequestCount,
            escalatedRequestCount,
            lowStockItems);

        var generated = await GetGeminiCrisisBriefingAsync(context, cancellationToken);
        var fallback = generated ?? CreateDeterministicFallback(context);
        return Ok(new CrisisBriefingResponse(
            fallback.ExecutiveSummary,
            fallback.KeyRisks ?? [],
            fallback.PriorityActions ?? [],
            fallback.ResourceBottlenecks ?? [],
            DateTime.UtcNow,
            generated is null ? "fallback" : "gemini",
            activeEvents.Count,
            openRequests.Count,
            criticalRequestCount,
            escalatedRequestCount,
            topAffectedAreas,
            lowStockItems));
    }

    [AllowAnonymous]
    [EnableRateLimiting("FixedWindowPerIp")]
    [HttpPost]
    public async Task<ActionResult<AiSupportResponse>> Post(
        [FromBody] AiSupportRequest request,
        CancellationToken cancellationToken)
    {
        var language = NormalizeLanguage(request?.Language);
        if (request is null || string.IsNullOrWhiteSpace(request.Message))
        {
            return BadRequest(new AiSupportResponse(
                GetPromptFallback(language, "help"),
                language,
                "offline",
                GetFallbackSteps(language, "help"),
                GetEmergencyReminder(language)));
        }

        var geminiReply = await GetGeminiReplyAsync(request.Message, request.CrisisContext, language, cancellationToken);
        if (!string.IsNullOrWhiteSpace(geminiReply))
        {
            return Ok(new AiSupportResponse(
                geminiReply,
                language,
                "gemini",
                ExtractImmediateSteps(geminiReply),
                GetEmergencyReminder(language)));
        }

        var keyword = GetKeyword(request.Message);
        return Ok(new AiSupportResponse(
            GetPromptFallback(language, keyword),
            language,
            "offline",
            GetFallbackSteps(language, keyword),
            GetEmergencyReminder(language)));
    }

    private async Task<CrisisBriefingText?> GetGeminiCrisisBriefingAsync(
        CrisisBriefingData context,
        CancellationToken cancellationToken)
    {
        var apiKey = _configuration["Gemini:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey)) return null;

        var model = _configuration["Gemini:Model"];
        if (string.IsNullOrWhiteSpace(model)) model = "gemini-3.5-flash-lite";

        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(GeminiTimeoutSeconds));
            var dataJson = JsonSerializer.Serialize(context);
            var prompt = $$"""
                Generate a concise executive humanitarian crisis situation report.
                Use this operational data only: {{dataJson}}
                Return strict JSON with exactly these keys:
                executiveSummary (string), keyRisks (string array), priorityActions (string array), resourceBottlenecks (string array).
                The response must be valid JSON and contain actionable, non-alarmist language.
                """;
            var payload = JsonSerializer.Serialize(new
            {
                systemInstruction = new { parts = new[] { new { text = "You are a crisis operations analyst. Output JSON only." } } },
                contents = new[] { new { role = "user", parts = new[] { new { text = prompt } } } }
            });
            var endpoint =
                $"https://generativelanguage.googleapis.com/v1beta/models/{Uri.EscapeDataString(model)}:generateContent?key={Uri.EscapeDataString(apiKey)}";
            var client = _httpClientFactory.CreateClient("Gemini");
            using var content = new StringContent(payload, Encoding.UTF8, "application/json");
            using var response = await TransientRetry.ExecuteHttpAsync(
                attemptToken =>
                {
                    var attemptContent = new StringContent(payload, Encoding.UTF8, "application/json");
                    return client.PostAsync(endpoint, attemptContent, attemptToken);
                },
                timeout.Token);
            response.EnsureSuccessStatusCode();
            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            using var json = await JsonDocument.ParseAsync(stream, cancellationToken: timeout.Token);
            var text = json.RootElement.GetProperty("candidates")[0].GetProperty("content").GetProperty("parts")[0].GetProperty("text").GetString();
            if (string.IsNullOrWhiteSpace(text)) return null;

            var cleaned = text.Trim();
            if (cleaned.StartsWith("```", StringComparison.Ordinal))
            {
                var firstNewLine = cleaned.IndexOf('\n');
                if (firstNewLine >= 0) cleaned = cleaned[(firstNewLine + 1)..];
                if (cleaned.EndsWith("```", StringComparison.Ordinal)) cleaned = cleaned[..^3].Trim();
            }
            var briefing = JsonSerializer.Deserialize<CrisisBriefingText>(
                cleaned,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            if (briefing is null || string.IsNullOrWhiteSpace(briefing.ExecutiveSummary)) return null;
            return new CrisisBriefingText(
                briefing.ExecutiveSummary,
                briefing.KeyRisks ?? [],
                briefing.PriorityActions ?? [],
                briefing.ResourceBottlenecks ?? []);
        }
        catch (Exception exception)
        {
            _logger.LogWarning(exception, "Gemini crisis briefing failed; using deterministic fallback.");
            return null;
        }
    }

    private static CrisisBriefingText CreateDeterministicFallback(CrisisBriefingData context)
    {
        var areas = context.TopAffectedAreas.Count > 0
            ? string.Join(", ", context.TopAffectedAreas)
            : "no area concentration identified";
        var summary =
            $"{context.ActiveCrisisNames.Count} active crisis event(s) affect {areas}. " +
            $"{context.OpenRequestCount} open requests include {context.CriticalRequestCount} critical and " +
            $"{context.EscalatedRequestCount} high/critical requests.";
        var risks = new List<string>
        {
            $"{context.CriticalRequestCount} critical assistance request(s) require immediate coordination.",
            $"{context.EscalatedRequestCount} high or critical request(s) may exceed current response capacity."
        };
        if (context.TopAffectedAreas.Count > 0)
            risks.Add($"Operational pressure is concentrated in: {string.Join(", ", context.TopAffectedAreas)}.");
        var actions = new List<string>
        {
            "Prioritize critical and high-severity requests for dispatch.",
            "Assign field coordination coverage to the top affected areas.",
            "Recheck volunteer availability and shelter capacity before the next dispatch cycle."
        };
        var bottlenecks = context.LowStockItems.Count == 0
            ? ["No inventory items are currently below their configured threshold."]
            : context.LowStockItems.Select(item =>
                $"{item.Name}: {item.AvailableQuantity} {item.Unit} available at {item.Location}").ToList();
        return new CrisisBriefingText(summary, risks, actions, bottlenecks);
    }

    private async Task<string?> GetGeminiReplyAsync(
        string message,
        string? crisisContext,
        string language,
        CancellationToken cancellationToken)
    {
        var apiKey = _configuration["Gemini:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            return null;
        }

        var model = _configuration["Gemini:Model"];
        if (string.IsNullOrWhiteSpace(model))
        {
            model = "gemini-3.5-flash-lite";
        }

        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(GeminiTimeoutSeconds));

            var languageName = language switch
            {
                "si" => "Sinhala",
                "ta" => "Tamil",
                _ => "English"
            };
            var prompt = $$"""
                You are a strict humanitarian crisis safety assistant for citizens.
                Reply only in {{languageName}}.
                Prioritize life safety. Give clear, immediate, practical steps.
                Do not diagnose or promise rescue. Never ask the citizen to enter a dangerous area.
                Remind them to call Sri Lanka local emergency services: 119 for police/emergency and 1990 for ambulance.
                For flood, move to higher ground and avoid floodwater. For medical help, move away from danger and apply first aid only within your ability.
                For trapped people, avoid unstable structures and signal for help. For shelter or food/water, direct them to approved centres and conservation guidance.

                Citizen message: {{message}}
                Crisis context: {{crisisContext ?? "Not provided"}}
                """;

            var payload = JsonSerializer.Serialize(new
            {
                systemInstruction = new
                {
                    parts = new[] { new { text = "Follow the humanitarian safety rules exactly. Keep the answer concise, calm, and actionable." } }
                },
                contents = new[]
                {
                    new
                    {
                        role = "user",
                        parts = new[] { new { text = prompt } }
                    }
                }
            });

            var endpoint =
                $"https://generativelanguage.googleapis.com/v1beta/models/{Uri.EscapeDataString(model)}:generateContent?key={Uri.EscapeDataString(apiKey)}";
            var client = _httpClientFactory.CreateClient("Gemini");
            using var content = new StringContent(payload, Encoding.UTF8, "application/json");
            using var response = await TransientRetry.ExecuteHttpAsync(
                attemptToken =>
                {
                    var attemptContent = new StringContent(payload, Encoding.UTF8, "application/json");
                    return client.PostAsync(endpoint, attemptContent, attemptToken);
                },
                timeout.Token);
            response.EnsureSuccessStatusCode();

            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            using var json = await JsonDocument.ParseAsync(stream, cancellationToken: timeout.Token);
            var text = json.RootElement
                .GetProperty("candidates")[0]
                .GetProperty("content")
                .GetProperty("parts")[0]
                .GetProperty("text")
                .GetString();

            return string.IsNullOrWhiteSpace(text) ? null : text.Trim();
        }
        catch (Exception exception)
        {
            _logger.LogWarning(exception, "Gemini citizen support failed; using offline safety guidance.");
            return null;
        }
    }

    private static string NormalizeLanguage(string? language) =>
        language?.Trim().ToLowerInvariant() switch
        {
            "si" => "si",
            "ta" => "ta",
            _ => "en"
        };

    private static string GetKeyword(string message)
    {
        var text = message.ToLowerInvariant();
        if (text.Contains("flood") || text.Contains("වතුර") || text.Contains("வெள்ள"))
            return "flood";
        if (text.Contains("medical") || text.Contains("injur") || text.Contains("රෝග") || text.Contains("மருத்துவ"))
            return "medical";
        if (text.Contains("trapped") || text.Contains("trap") || text.Contains("සිර") || text.Contains("சிக்க"))
            return "trapped";
        if (text.Contains("shelter") || text.Contains("නවාතැ") || text.Contains("தங்க"))
            return "shelter";
        if (text.Contains("food") || text.Contains("water") || text.Contains("ආහාර") || text.Contains("உணவு") || text.Contains("தண்ணீர்"))
            return "food";
        return "help";
    }

    private static string[] GetFallbackSteps(string language, string keyword) =>
        (language, keyword) switch
        {
            ("si", "flood") => ["ඉක්මනින් ඉහළ、安全 ස්ථානයකට යන්න.", "ගංවතුර වතුර හෝ ගලා යන වතුරෙන් away වන්න.", "රිය හරහා ජලය නොවදින; පළාත් බලධාරීන්ගේ උපදෙස් අනුගමනය කරන්න."],
            ("si", "medical") => ["අවදානමෙන් away හිඳ ඉන්න; රුධිර ගැලීමක් නම් clean cloth මගින් pressure දමන්න.", "ඔබට secure ලෙස සලසා ගත හැකි සරල first aid පමණක් කරන්න.", "වත්මන් තත්ත්වය නරක නම් 1990 වෙත call කරන්න."],
            ("si", "trapped") => ["අස්ථාවර ගොඩනැගිලි සහ විදුලි wires වෙතින් away වන්න.", "වැඩි ශබ්ද නැති; නමුත් WhatsApp/location හෝ flash light මගින් location පවසන්න.", "119 හෝ 1990 වෙත call කර ඔබගේ location කියන්න."],
            ("si", "shelter") => ["ආසන්නම නිල shelter හෝ service centre තෝරන්න.", "අගය කරන ලද දුර/මාර්ග guidance සඳහා බලධාරීන් අනුගමනය කරන්න.", "ID, මත් ද්රව්‍ය සහ ප්‍රධාන මත්පැන් පමණක් ගෙන යන්න."],
            ("si", "food") => ["සාමාන්‍යව උපදෙස් සහ සෞඛ්‍යය අනුව safe drinking water තෝරාගන්න.", "ආහාරය ration කර, ඔබේ කණ්ඩායමට හොඳින් බෙදන්න.", "නිල food/water distribution centre සොයන්න."],
            ("si", _) => ["ආරක්ෂිත, ස්ථායි ස්ථානයකට යන්න.", "ඔබේ location සහ අවශ්‍යතා සරලව share කරන්න.", "119/1990 emergency services වෙත call කරන්න."],

            ("ta", "flood") => ["விரைவாக உயரமான, பாதுகாப்பான இடத்திற்கு செல்லுங்கள்.", "வெள்ளநீர் அல்லது வேகமாக ஓடும் நீரிலிருந்து விலகுங்கள்.", "கார்/மிதிப்பாதை மூலம் நீரில் செல்வதை தவிர்த்து அதிகாரிகளின் அறிவுறுத்தலைப் பின்பற்றுங்கள்."],
            ("ta", "medical") => ["விசனமின்றி பாதுகாப்பான இடத்தில் இருந்துகொண்டு இரத்தப்போக்கு இருந்தால் சுத்தமான துணியால் அழுத்துங்கள்.", "நீங்கள் பாதுகாப்பாக செய்யக்கூடிய அடிப்படை முதலுதவியை மட்டும் செய்யுங்கள்.", "மருத்துவ அவசரத்திற்கு 1990 என்ற எண்ணில் அழைக்கவும்."],
            ("ta", "trapped") => ["அஸ்திரங்கமான கட்டிடங்கள் மற்றும் மின்கம்பங்களில் இருந்து விலகுங்கள்.", "ஒலி கொடுக்காமல் இருக்க வேண்டியதில்லை; ஒளி, செய்தி அல்லது இருப்பிடத்தை அனுப்பி உதவி கோருங்கள்.", "119 அல்லது 1990 உடன் உங்கள் இருப்பிடத்தை பகிருங்கள்."],
            ("ta", "shelter") => ["அருகிலுள்ள அதிகாரப்பூர்வ தங்குமிடம் அல்லது சேவை மையத்தை கண்டறியுங்கள்.", "உள்ளூர் அதிகாரிகளின் பாதை மற்றும் நுழைவு அறிவுறுத்தல்களை பின்பற்றுங்கள்.", "அடையாளம், மருந்து மற்றும் தேவையான பொருட்கள் மட்டும் கொண்டு செல்லுங்கள்."],
            ("ta", "food") => ["பாதுகாப்பான குடிநீர் மற்றும் கொந்தளிப்பு இல்லாத உணவைப் பின்பற்றுங்கள்.", "உணவு மற்றும் தண்ணீரை கவனமாக பகிர்ந்து பயன்படுத்துங்கள்.", "அங்கீகரிக்கப்பட்ட food/water distribution point ஐ அணுகுங்கள்."],
            ("ta", _) => ["பாதுகாப்பான நிலையான இடத்திற்கு செல்லுங்கள்.", "உங்கள் இருப்பிடம் மற்றும் தேவைகளை தெளிவாக பகிருங்கள்.", "அவசர காலத்திற்கு 119/1990 என்ற வழியில் அழைக்கவும்."],

            ("en", "flood") => ["Move immediately to higher, safer ground.", "Avoid floodwater, fast-moving water, and walking or driving through submerged roads.", "Follow local authority instructions and do not return until officials say it is safe."],
            ("en", "medical") => ["Move away from immediate danger and call 1990 for medical emergency support.", "Apply only simple first aid you are able to do safely; for severe bleeding, use firm pressure with clean cloth.", "Do not move a seriously injured person unless they are in immediate danger."],
            ("en", "trapped") => ["Do not enter unstable buildings or approach damaged electrical lines.", "Send your location and a clear contact number by message if possible.", "Call 119 or 1990 and clearly state your location and the number of people with you."],
            ("en", "shelter") => ["Go to the nearest approved public shelter or service centre.", "Follow official evacuation routes and local authority guidance.", "Take identification, essential medicines, and a charged phone if it is safe to do so."],
            ("en", "food") => ["Use safe drinking water and avoid contaminated or spoiled food.", "Ration supplies for the people with you and keep emergency supplies dry.", "Contact an approved food and water distribution point or local authority."],
            _ => ["Move to a safe, stable location away from immediate danger.", "Share your location and essential needs clearly.", "Call local emergency services: 119 or 1990 for life-threatening danger."]
        };

    private static string GetPromptFallback(string language, string keyword)
    {
        var steps = GetFallbackSteps(language, keyword);
        return string.Join(" ", steps);
    }

    private static string GetEmergencyReminder(string language) =>
        language switch
        {
            "si" => "ජීවිතයට තර්ජන ඇති නම් 119 හෝ 1990 වෙත කෙලින්ම call කරන්න.",
            "ta" => "உயிருக்கு ஆபத்து இருந்தால் உடனே 119 அல்லது 1990 என்ற எண்ணில் அழைக்கவும்.",
            _ => "For life-threatening danger, call local emergency services: 119 or 1990."
        };

    private static string[] ExtractImmediateSteps(string reply)
    {
        return reply.Split(['\n', '\r'], StringSplitOptions.RemoveEmptyEntries)
            .Select(line => line.Trim().TrimStart('-', '*', '1', '2', '3', '4', '5', '.', ' '))
            .Where(line => line.Length > 0)
            .Take(4)
            .ToArray();
    }
}

public sealed record AiSupportRequest(string Message, string Language, string? CrisisContext);

public sealed record AiSupportResponse(
    string Reply,
    string Language,
    string Source,
    IReadOnlyList<string> ImmediateSteps,
    string EmergencyReminder);

public sealed record LowStockItem(string Name, int AvailableQuantity, string Unit, string Location);

public sealed record CrisisBriefingData(
    IReadOnlyList<string> ActiveCrisisNames,
    IReadOnlyList<string> TopAffectedAreas,
    int OpenRequestCount,
    int CriticalRequestCount,
    int EscalatedRequestCount,
    IReadOnlyList<LowStockItem> LowStockItems);

public sealed record CrisisBriefingText(
    string ExecutiveSummary,
    IReadOnlyList<string>? KeyRisks,
    IReadOnlyList<string>? PriorityActions,
    IReadOnlyList<string>? ResourceBottlenecks);

public sealed record CrisisBriefingResponse(
    string ExecutiveSummary,
    IReadOnlyList<string> KeyRisks,
    IReadOnlyList<string> PriorityActions,
    IReadOnlyList<string> ResourceBottlenecks,
    DateTime Timestamp,
    string Source,
    int ActiveCrisisEventCount,
    int OpenRequestCount,
    int CriticalRequestCount,
    int EscalatedRequestCount,
    IReadOnlyList<string> TopAffectedAreas,
    IReadOnlyList<LowStockItem> LowStockItems);
