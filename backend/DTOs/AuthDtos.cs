using HumanitarianPlatform.API.Enums;

namespace HumanitarianPlatform.API.DTOs;

public record RegisterRequestDto
{
    public string FullName { get; set; } = string.Empty;
    public string ContactNumber { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string Role { get; set; } = string.Empty;
}

public record LoginRequestDto
{
    public string Email { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
}

public record AuthResponseDto(string Token, string Email, string Role);
