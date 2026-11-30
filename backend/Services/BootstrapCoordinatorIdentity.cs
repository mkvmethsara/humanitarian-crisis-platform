using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;

namespace HumanitarianPlatform.API.Services;

public static class BootstrapCoordinatorIdentity
{
    private const string DevelopmentFallbackEmail = "coordinator@humanaid.local";

    public static string? GetEmail(IConfiguration configuration, IWebHostEnvironment environment)
    {
        var email = configuration["BootstrapCoordinator:Email"];
        if (string.IsNullOrWhiteSpace(email) && environment.IsDevelopment())
        {
            email = DevelopmentFallbackEmail;
        }

        return string.IsNullOrWhiteSpace(email) ? null : email.Trim();
    }

    public static bool IsPrimaryCoordinator(
        string? email,
        IConfiguration configuration,
        IWebHostEnvironment environment)
    {
        var primaryEmail = GetEmail(configuration, environment);
        return !string.IsNullOrWhiteSpace(email) &&
            !string.IsNullOrWhiteSpace(primaryEmail) &&
            string.Equals(email.Trim(), primaryEmail, StringComparison.OrdinalIgnoreCase);
    }
}
