using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Enums;

namespace HumanitarianPlatform.API.Services;

public interface IAdminUserOnboardingService
{
    Task<AdminUserOnboardingResponse?> OnboardAsync(
        CreateAdminUserRequest request,
        UserRole role,
        string actorEmail,
        string frontendOrigin,
        CancellationToken cancellationToken);
}
