namespace HumanitarianPlatform.API.Services;

public interface INotificationTemplateService
{
    NotificationTemplate Generate(
        string language,
        string eventType,
        string requestTitle,
        Guid requestId,
        string? status = null,
        string? volunteerName = null);
}

public sealed record NotificationTemplate(string Subject, string Body);

public sealed class NotificationTemplateService : INotificationTemplateService
{
    public NotificationTemplate Generate(
        string language,
        string eventType,
        string requestTitle,
        Guid requestId,
        string? status = null,
        string? volunteerName = null)
    {
        var normalizedLanguage = language?.Trim().ToLowerInvariant() switch
        {
            "si" => "si",
            "ta" => "ta",
            _ => "en"
        };

        return normalizedLanguage switch
        {
            "si" => GenerateSinhala(eventType, requestTitle, requestId, status),
            "ta" => GenerateTamil(eventType, requestTitle, requestId, status),
            _ => GenerateEnglish(eventType, requestTitle, requestId, status)
        };
    }

    private static NotificationTemplate GenerateEnglish(string eventType, string title, Guid id, string? status) =>
        NormalizeEvent(eventType) switch
        {
            "requestreceived" => new("Request received", $"Your assistance request \"{title}\" ({id}) has been received. The coordination team will review it shortly."),
            "volunteerdispatched" => new("Volunteer dispatched", $"A volunteer has been dispatched for your assistance request \"{title}\" ({id})."),
            "volunteerassignment" => new("New volunteer assignment", $"You have been assigned to the assistance request \"{title}\" ({id})."),
            "statusupdated" => new("Request status updated", $"The status of your request \"{title}\" ({id}) is now {status ?? "updated"}."),
            "requestresolved" => new("Request resolved", $"Your assistance request \"{title}\" ({id}) has been resolved."),
            "shelterallocation" => new("Shelter allocation update", $"{title}: {status ?? "A household has been allocated."}"),
            "shelterupdate" => new("Shelter update", $"{title}: {status ?? "Shelter details have changed."}"),
            "emergencyalert" => new("Emergency announcement", $"{title}: {status ?? "Please follow local safety guidance."}"),
            _ => new("Assistance request update", $"There is a new update for your assistance request \"{title}\" ({id}).")
        };

    private static NotificationTemplate GenerateSinhala(string eventType, string title, Guid id, string? status) =>
        NormalizeEvent(eventType) switch
        {
            "requestreceived" => new("ඉල්ලීම ලැබුණි", $"ඔබගේ \"{title}\" සහයෝගිතා ඉල්ලීම ({id}) ලැබී ඇත. සම්බන්ධීකරණ කණ්ඩායම එය ඉක්මනින් සමාලෝචනය කරනු ඇත."),
            "volunteerdispatched" => new("ස්වේච්ඡාවරය නියම කරන ලදි", $"ඔබගේ \"{title}\" සහයෝගිතා ඉල්ලීමට ({id}) ස්වේච්ඡාවරයෙකු යොමු කර ඇත."),
            "volunteerassignment" => new("නව ස්වේච්ඡා පැවරුමක්", $"ඔබට \"{title}\" සහයෝගිතා ඉල්ලීම ({id}) පවරා ඇත."),
            "statusupdated" => new("ඉල්ලීමේ තත්ත්වය යාවත්කාලීනයි", $"ඔබගේ \"{title}\" ඉල්ලීමේ ({id}) තත්ත්වය දැන් {status ?? "යාවත්කාලීන"} වී ඇත."),
            "requestresolved" => new("ඉල්ලීම විසඳා ඇත", $"ඔබගේ \"{title}\" සහයෝගිතා ඉල්ලීම ({id}) විසඳා ඇත."),
            "shelterallocation" => new("නවාතැන් වෙන්කිරීමේ යාවත්කාලීනය", $"{title}: {status ?? "පවුලක් නවාතැන් ගත කර ඇත."}"),
            "shelterupdate" => new("නවාතැන් යාවත්කාලීනය", $"{title}: {status ?? "නවාතැන් විස්තර වෙනස් කර ඇත."}"),
            "emergencyalert" => new("හදිසි නිවේදනය", $"{title}: {status ?? "දේශීය ආරක්ෂක උපදෙස් අනුගමනය කරන්න."}"),
            _ => new("සහයෝගිතා ඉල්ලීමේ යාවත්කාලීන ලිපිය", $"ඔබගේ \"{title}\" ඉල්ලීම ({id}) සඳහා නව යාවත්කාලීනයක් තිබේ.")
        };

    private static NotificationTemplate GenerateTamil(string eventType, string title, Guid id, string? status) =>
        NormalizeEvent(eventType) switch
        {
            "requestreceived" => new("கோரிக்கை பெறப்பட்டது", $"உங்கள் \"{title}\" உதவி கோரிக்கை ({id}) பெறப்பட்டுள்ளது. ஒருங்கிணைப்புக் குழு விரைவில் மதிப்பாய்வு செய்யும்."),
            "volunteerdispatched" => new("தன்னார்வலர் அனுப்பப்பட்டார்", $"உங்கள் \"{title}\" உதவி கோரிக்கைக்கு ({id}) ஒரு தன்னார்வலர் அனுப்பப்பட்டுள்ளார்."),
            "volunteerassignment" => new("புதிய தன்னார்வப் பணி", $"உங்களுக்கு \"{title}\" உதவி கோரிக்கை ({id}) ஒதுக்கப்பட்டுள்ளது."),
            "statusupdated" => new("கோரிக்கை நிலை புதுப்பிக்கப்பட்டது", $"உங்கள் \"{title}\" கோரிக்கை ({id}) நிலை இப்போது {status ?? "புதுப்பிக்கப்பட்டுள்ளது"}."),
            "requestresolved" => new("கோரிக்கை தீர்க்கப்பட்டது", $"உங்கள் \"{title}\" உதவி கோரிக்கை ({id}) தீர்க்கப்பட்டது."),
            "shelterallocation" => new("தங்குமிட ஒதுக்கீட்டு புதுப்பிப்பு", $"{title}: {status ?? "ஒரு குடும்பத்திற்கு தங்குமிடம் ஒதுக்கப்பட்டுள்ளது."}"),
            "shelterupdate" => new("தங்குமிட புதுப்பிப்பு", $"{title}: {status ?? "தங்குமிட விவரங்கள் மாற்றப்பட்டுள்ளன."}"),
            "emergencyalert" => new("அவசர அறிவிப்பு", $"{title}: {status ?? "உள்ளூர் பாதுகாப்பு வழிகாட்டுதல்களைப் பின்பற்றவும்."}"),
            _ => new("உதவி கோரிக்கை புதுப்பிப்பு", $"உங்கள் \"{title}\" கோரிக்கைக்கு ({id}) புதிய புதுப்பிப்பு உள்ளது.")
        };

    private static string NormalizeEvent(string eventType) =>
        (eventType ?? string.Empty).Trim().Replace(" ", string.Empty).Replace("_", string.Empty).ToLowerInvariant() switch
        {
            "requeststatuschanged" or "statusupdate" or "statusupdated" => "statusupdated",
            "volunteerdispatch" or "volunteerdispatched" => "volunteerdispatched",
            "volunteerassignment" or "assignment" => "volunteerassignment",
            "shelterallocation" or "allocation" => "shelterallocation",
            "shelterupdate" => "shelterupdate",
            "emergencyalert" or "publicalert" => "emergencyalert",
            "requestreceived" or "received" => "requestreceived",
            "requestresolved" or "resolved" or "closed" => "requestresolved",
            var value => value
        };
}
