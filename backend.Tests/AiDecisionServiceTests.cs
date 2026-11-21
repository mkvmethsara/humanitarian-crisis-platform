using HumanitarianPlatform.API.Services;
using Xunit;

namespace HumanitarianPlatform.Tests;

public class AiDecisionServiceTests
{
    private readonly AiDecisionService _service = new();

    [Theory]
    [InlineData("People are trapped and urgently need help", "Critical")]
    [InlineData("The caller reports INJURED people", "Medium")]
    [InlineData("Requesting blankets and food", "Low")]
    [InlineData("Need help immediately", "Critical")]
    public async Task AnalyzeRequestUrgencyAsync_ClassifiesByKeywordPriority(string description, string expected)
    {
        var result = await _service.AnalyzeRequestUrgencyAsync(description);

        Assert.Equal(expected, result);
    }
}
