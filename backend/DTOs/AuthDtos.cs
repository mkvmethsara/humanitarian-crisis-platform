using HumanitarianPlatform.API.Enums;

namespace HumanitarianPlatform.API.DTOs;

public record RegisterRequestDto
{
    public string Email { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public UserRole Role { get; set; }
}

public record LoginRequestDto
{
    public string Email { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
}

public record AuthResponseDto(string Token, string Email, UserRole Role);
