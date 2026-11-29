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

/// <summary>Request to send a password-reset code to an account email.</summary>
public sealed record ForgotPasswordRequestDto(string Email);

/// <summary>Request to verify a password-reset code.</summary>
public sealed record VerifyPasswordResetCodeRequestDto(string Email, string Code);

/// <summary>Request to set a new password using a password-reset code.</summary>
public sealed record ResetPasswordRequestDto(string Email, string Code, string NewPassword);

public record AuthResponseDto(string Token, string Email, string Role);
