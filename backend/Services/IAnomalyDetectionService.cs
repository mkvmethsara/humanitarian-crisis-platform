using HumanitarianPlatform.API.Models;

namespace HumanitarianPlatform.API.Services;

public interface IAnomalyDetectionService
{
    Task<AnomalyDetectionResult> DetectAsync(
        AssistanceRequest request,
        string? ipAddress,
        CancellationToken cancellationToken = default);
}

public sealed record AnomalyDetectionResult(bool IsSuspicious, string? Reason);
