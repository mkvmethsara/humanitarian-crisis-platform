using HumanitarianPlatform.API.Models;

namespace HumanitarianPlatform.API.Services;

public interface ICrisisClassificationService
{
    Task<CrisisSeverity> ClassifySeverityAsync(AssistanceRequest request);
}
