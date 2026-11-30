using System.Security.Cryptography;
using System.Text;

namespace HumanitarianPlatform.API.Services;

internal static class OtpCodeHelper
{
    public static string GenerateSixDigitCode() =>
        RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");

    public static string Hash(string code) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(code)));

    public static DateTime ExpiresAt(DateTime issuedAt) =>
        issuedAt.AddMinutes(2);
}
