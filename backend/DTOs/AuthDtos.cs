using HumanitarianPlatform.API.Enums;

namespace HumanitarianPlatform.API.DTOs;

public record RegisterRequestDto
{
    public string FullName { get; set; } = string.Empty;
    public string ContactNumber { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string Role { get; set; } = string.Empty;
    public string? Skills { get; set; }
    public string? Certifications { get; set; }
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public string? AvailableShift { get; set; }
    public string? ProfilePhotoUrl { get; set; }
}

public record LoginRequestDto
{
    public string Email { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
}

public record VerifyEmailRequestDto(string Email, string Code);

public record ResendVerificationCodeRequestDto(string Email);

public record AuthResponseDto(string Token, string Email, string Role);
