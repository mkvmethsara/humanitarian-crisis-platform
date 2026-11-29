using System.ComponentModel.DataAnnotations;
using HumanitarianPlatform.API.Enums;
using Microsoft.AspNetCore.Identity;

namespace HumanitarianPlatform.API.Models;

public class User : IdentityUser<Guid>
{
    [Required]
    public UserRole Role { get; set; }

    public bool IsActive { get; set; } = true;
    
    public bool IsAvailable { get; set; } = false;

    public string? EmailVerificationCodeHash { get; set; }

    public DateTime? EmailVerificationCodeExpiresAt { get; set; }

    public DateTime? EmailVerificationLastSentAt { get; set; }

    public string? PasswordResetCodeHash { get; set; }

    public DateTime? PasswordResetCodeExpiresAt { get; set; }

    public DateTime? PasswordResetSentAt { get; set; }
}