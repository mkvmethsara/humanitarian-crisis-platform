namespace HumanitarianPlatform.API.DTOs;

/// <summary>Projected demand and stock risk for one resource category.</summary>
public sealed record DemandForecastResponse(
    string Category,
    int DaysAnalyzed,
    int RecentRequestCount,
    decimal RecentDemandUnits,
    decimal AverageDailyDemand,
    decimal ProjectedDemand24Hours,
    decimal ProjectedDemand72Hours,
    decimal ProjectedDemand7Days,
    int CurrentStock,
    int InventoryItemCount,
    decimal? EstimatedDaysUntilStockOut,
    string StockOutRisk,
    decimal RecommendedRestockQuantity);
