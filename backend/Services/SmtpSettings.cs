namespace HumanitarianPlatform.API.Services;

public sealed class SmtpSettings
{
    public string Host { get; set; } = string.Empty;

    public int Port { get; set; }

    public string Username { get; set; } = string.Empty;

    public string Password { get; set; } = string.Empty;

    public string FromEmail { get; set; } = string.Empty;

    public string FromName { get; set; } = "Human Aid";

    public bool Enabled { get; set; }

    public static SmtpSettings FromConfiguration(IConfiguration configuration, SmtpSettings fallback)
    {
        var emailSmtpHost = configuration["Email:SmtpHost"];
        return new SmtpSettings
        {
            Host = ValueOrFallback(emailSmtpHost, fallback.Host),
            Port = configuration.GetValue<int?>("Email:SmtpPort") ?? fallback.Port,
            Username = ValueOrFallback(configuration["Email:Username"], fallback.Username),
            Password = ValueOrFallback(configuration["Email:Password"], fallback.Password),
            FromEmail = ValueOrFallback(configuration["Email:FromAddress"], fallback.FromEmail),
            FromName = ValueOrFallback(
                configuration["Smtp:FromName"],
                ValueOrFallback(configuration["Email:FromName"], fallback.FromName)),
            Enabled = !string.IsNullOrWhiteSpace(emailSmtpHost) || fallback.Enabled
        };
    }

    private static string ValueOrFallback(string? value, string fallback) =>
        string.IsNullOrWhiteSpace(value) ? fallback : value;
}
