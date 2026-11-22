using System.Text.RegularExpressions;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.DTOs;
using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Services;

public sealed class DemandForecastingService : IDemandForecastingService
{
    private static readonly Regex QuantityPattern = new(
        @"\b(?:need(?:s)?|request(?:s)?|require(?:s)?|demand(?:s)?|qty|quantity)\s*(?:of)?\s*(\d+)\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private readonly ApplicationDbContext _context;

    public DemandForecastingService(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<DemandForecastResponse> GetForecastAsync(
        string category,
        int days,
        CancellationToken cancellationToken)
    {
        if (days < 1 || days > 90)
        {
            throw new ArgumentOutOfRangeException(nameof(days), "Days must be between 1 and 90.");
        }

        var normalizedCategory = NormalizeCategory(category);
        var cutoff = DateTime.UtcNow.AddDays(-days);
        var recentRequestIds = await _context.AiDecisionAuditLogs
            .AsNoTracking()
            .GroupBy(log => log.AssistanceRequestId)
            .Where(logs => logs.Min(log => log.CreatedAt) >= cutoff)
            .Select(logs => logs.Key)
            .ToListAsync(cancellationToken);

        List<AssistanceRequest> requests = [];
        if (recentRequestIds.Count > 0)
        {
            requests = await _context.AssistanceRequests
                .AsNoTracking()
                .Where(request => recentRequestIds.Contains(request.Id))
                .ToListAsync(cancellationToken);
        }
        var matchingRequests = requests
            .Where(request => RequestMatchesCategory(request, normalizedCategory))
            .ToList();
        var recentDemand = matchingRequests.Sum(EstimateRequestedUnits);
        var averageDailyDemand = recentDemand / days;
        var projected24Hours = averageDailyDemand;
        var projected72Hours = averageDailyDemand * 3m;
        var projected7Days = averageDailyDemand * 7m;

        var allInventoryItems = await _context.InventoryItems
            .AsNoTracking()
            .ToListAsync(cancellationToken);
        var inventoryItems = allInventoryItems
            .Where(item => CategoryMatches($"{item.Category} {item.Name}", normalizedCategory))
            .ToList();
        var currentStock = inventoryItems.Sum(item => Math.Max(0, item.Quantity - item.AllocatedQuantity));
        decimal? estimatedDaysUntilStockOut = averageDailyDemand > 0
            ? decimal.Round(currentStock / averageDailyDemand, 1, MidpointRounding.AwayFromZero)
            : null;
        var stockOutRisk = GetStockOutRisk(estimatedDaysUntilStockOut, averageDailyDemand, currentStock);
        var recommendedRestockQuantity = Math.Ceiling(
            Math.Max(0m, projected7Days - currentStock + inventoryItems.Sum(item => Math.Max(0, item.MinimumThreshold))));

        return new DemandForecastResponse(
            normalizedCategory,
            days,
            matchingRequests.Count,
            Round(recentDemand),
            Round(averageDailyDemand),
            Round(projected24Hours),
            Round(projected72Hours),
            Round(projected7Days),
            currentStock,
            inventoryItems.Count,
            estimatedDaysUntilStockOut,
            stockOutRisk,
            recommendedRestockQuantity);
    }

    private static decimal EstimateRequestedUnits(AssistanceRequest request)
    {
        var text = $"{request.Title} {request.Description}";
        var match = QuantityPattern.Match(text);
        return match.Success && int.TryParse(match.Groups[1].Value, out var quantity)
            ? Math.Max(1, quantity)
            : 1m;
    }

    private static bool RequestMatchesCategory(AssistanceRequest request, string category) =>
        CategoryMatches($"{request.CrisisType} {request.Title} {request.Description}", category);

    private static bool CategoryMatches(string source, string category)
    {
        var terms = category switch
        {
            "Food" => new[] { "food", "meal", "nutrition", "ration" },
            "Water" => new[] { "water", "hydration", "drinking" },
            "Medical" => new[] { "medical", "medicine", "medication", "health", "first aid", "clinic" },
            "Shelter" => new[] { "shelter", "housing", "accommodation", "tent", "bedding", "bed" },
            _ => []
        };
        return terms.Any(term => source.Contains(term, StringComparison.OrdinalIgnoreCase));
    }

    private static string NormalizeCategory(string category)
    {
        var normalizedCategory = category.Trim();
        return normalizedCategory.ToLowerInvariant() switch
        {
            "food" => "Food",
            "water" => "Water",
            "medical" => "Medical",
            "shelter" => "Shelter",
            _ => throw new ArgumentException("Category must be Food, Water, Medical, or Shelter.", nameof(category))
        };
    }

    private static string GetStockOutRisk(decimal? daysUntilStockOut, decimal averageDailyDemand, int currentStock)
    {
        if (averageDailyDemand == 0)
        {
            return currentStock == 0 ? "Unknown" : "Low";
        }

        return daysUntilStockOut switch
        {
            <= 1m => "Critical",
            <= 3m => "High",
            <= 7m => "Moderate",
            _ => "Low"
        };
    }

    private static decimal Round(decimal value) =>
        decimal.Round(value, 1, MidpointRounding.AwayFromZero);
}
