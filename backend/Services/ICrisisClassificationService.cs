using HumanitarianPlatform.API.Models;

namespace HumanitarianPlatform.API.Services;

public interface ICrisisClassificationService
{
    Task ClassifySeverityAsync(AssistanceRequest request);
}
