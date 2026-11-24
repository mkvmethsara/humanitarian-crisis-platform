namespace HumanitarianPlatform.API.Services;

public sealed class SmsSettings
{
    public bool Enabled { get; set; }

    public string GatewayUrl { get; set; } = string.Empty;

    public string ApiKey { get; set; } = string.Empty;

    public string FromNumber { get; set; } = string.Empty;
}
