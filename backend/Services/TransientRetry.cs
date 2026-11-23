using System.Net;

namespace HumanitarianPlatform.API.Services;

public sealed class TransientHttpRetryHandler : DelegatingHandler
{
    protected override async Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken)
    {
        return await TransientRetry.ExecuteHttpAsync(
            async attemptToken =>
            {
                var response = await base.SendAsync(request, attemptToken);
                return response;
            },
            cancellationToken);
    }
}

public static class TransientRetry
{
    public static async Task<HttpResponseMessage> ExecuteHttpAsync(
        Func<CancellationToken, Task<HttpResponseMessage>> operation,
        CancellationToken cancellationToken,
        int maxAttempts = 3,
        int delayMilliseconds = 200)
    {
        for (var attempt = 1; attempt <= maxAttempts; attempt++)
        {
            try
            {
                var response = await operation(cancellationToken);
                if (attempt < maxAttempts &&
                    (response.StatusCode >= HttpStatusCode.InternalServerError ||
                     response.StatusCode == HttpStatusCode.TooManyRequests))
                {
                    response.Dispose();
                    await DelayAsync(attempt, delayMilliseconds, cancellationToken);
                    continue;
                }

                return response;
            }
            catch (Exception exception) when (
                exception is HttpRequestException or TimeoutException ||
                (exception is OperationCanceledException &&
                 !cancellationToken.IsCancellationRequested))
            {
                if (attempt >= maxAttempts)
                {
                    throw;
                }

                await DelayAsync(attempt, delayMilliseconds, cancellationToken);
            }
        }

        throw new InvalidOperationException("Transient retry operation did not produce a response.");
    }

    private static async Task DelayAsync(int attempt, int delayMilliseconds, CancellationToken cancellationToken)
    {
        var delay = delayMilliseconds * (1 << (attempt - 1));
        await Task.Delay(delay, cancellationToken);
    }
}

