import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { CircleMarker, MapContainer, Popup, TileLayer } from 'react-leaflet';
import axiosClient from '../api/axiosClient';
import '../context/useTheme';
import './AnalyticsDashboard.css';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import {
  initialMapLayerVisibility,
  MapLayerToggles,
  OperationalMapOverlays,
  type MapLayerKey,
  type MapLayerVisibility,
  type MapOperationalZone,
  type MapServiceCentre,
  type MapShelter,
} from './OperationalMapLayers';
import 'leaflet/dist/leaflet.css';

interface AssistanceRequest {
  id: number | string;
  severity: number | string;
  status: number | string;
  crisisType?: string | null;
}

interface Shelter {
  id: number | string;
  totalCapacity: number;
  currentOccupancy: number;
}

interface Volunteer {
  id: number | string;
  isAvailable: boolean;
}

interface InventoryItem {
  id: number | string;
  quantity: number;
  minimumThreshold: number;
  status?: string;
}

interface AnalyticsData {
  requests: AssistanceRequest[];
  shelters: Shelter[];
  volunteers: Volunteer[];
  inventory: InventoryItem[];
}

interface OperationalKpis {
  unresolvedCasesCount: number;
  averageResponseTimeMinutes: number;
  resourceUtilisationPercent: number;
  shelterOccupancyPercent: number;
  aiOverrideFrequencyPercent: number;
}

type ForecastCategory = 'Food' | 'Water' | 'Medical' | 'Shelter';

interface DemandForecast {
  category: ForecastCategory;
  daysAnalyzed: number;
  recentRequestCount: number;
  recentDemandUnits: number;
  averageDailyDemand: number;
  projectedDemand24Hours: number;
  projectedDemand72Hours: number;
  projectedDemand7Days: number;
  currentStock: number;
  inventoryItemCount: number;
  estimatedDaysUntilStockOut: number | null;
  stockOutRisk: 'Critical' | 'High' | 'Moderate' | 'Low' | 'Unknown';
  recommendedRestockQuantity: number;
}

interface CoverageRequest {
  assistanceRequestId: string;
  title: string;
  operationalArea: string;
  severity: string;
  latitude: number;
  longitude: number;
  nearestShelterName: string | null;
  distanceToNearestShelterKm: number | null;
  nearestServiceCentreName: string | null;
  distanceToNearestServiceCentreKm: number | null;
  isUnderserved: boolean;
}

interface GeographicalCoverage {
  coverageRadiusKm: number;
  requestDensityClusters: {
    operationalArea: string;
    severity: string;
    latitude: number;
    longitude: number;
    requestCount: number;
  }[];
  serviceCoverageAnalysis: {
    totalOpenRequests: number;
    requestsWithinCoverageRadius: number;
    percentWithinCoverageRadius: number;
    averageDistanceToNearestShelterKm: number | null;
    requests: CoverageRequest[];
    underservedAreas: CoverageRequest[];
  };
  openShelters: MapShelter[];
  openServiceCentres: MapServiceCentre[];
  activeOperationalZones: MapOperationalZone[];
}

interface CrisisBriefing {
  executiveSummary: string;
  keyRisks: string[];
  priorityActions: string[];
  resourceBottlenecks: string[];
  timestamp: string;
  source: string;
}

interface BreakdownItem {
  label: string;
  count: number;
  color: string;
}

const severityBreakdown: BreakdownItem[] = [
  { label: 'Critical', count: 0, color: 'bg-red-400' },
  { label: 'High', count: 0, color: 'bg-orange-400' },
  { label: 'Medium', count: 0, color: 'bg-amber-400' },
  { label: 'Low', count: 0, color: 'bg-teal-400' },
];

const normalizeSeverity = (severity: number | string): string => {
  if (typeof severity === 'number') {
    if (severity >= 3) return 'Critical';
    if (severity === 2) return 'High';
    if (severity === 1) return 'Medium';
    return 'Low';
  }

  const value = severity.trim().toLowerCase();
  if (value === 'critical' || value === '3') return 'Critical';
  if (value === 'high' || value === '2') return 'High';
  if (value === 'medium' || value === '1') return 'Medium';
  return 'Low';
};

const normalizeStatus = (status: number | string): string => {
  if (typeof status === 'number') {
    if (status === 3 || status === 4) return 'Resolved';
    if (status === 0 || status === 1) return 'Open';
    return 'In progress';
  }

  const value = status.toLowerCase().replace(/[\s_-]/g, '');
  if (value === 'resolved' || value === 'closed') return 'Resolved';
  if (value === 'pending' || value === 'verified' || value === 'open') return 'Open';
  if (value === 'inprogress' || value === 'assigned' || value === 'acknowledged' || value === 'enroute') {
    return 'In progress';
  }
  return status || 'Unknown';
};

const normalizeInventoryStatus = (item: InventoryItem): 'In Stock' | 'Low Stock' | 'Depleted' => {
  const status = item.status?.trim().toLowerCase();
  if (status === 'in stock') return 'In Stock';
  if (status === 'low stock') return 'Low Stock';
  if (status === 'depleted') return 'Depleted';
  if (item.quantity <= 0) return 'Depleted';
  return item.quantity < item.minimumThreshold ? 'Low Stock' : 'In Stock';
};

const riskPillClass = (risk: DemandForecast['stockOutRisk']) => {
  switch (risk) {
    case 'Critical':
      return 'pill-red';
    case 'High':
      return 'pill-orange';
    case 'Moderate':
      return 'pill-amber';
    case 'Low':
      return 'pill-green';
    default:
      return 'pill-slate';
  }
};

function BreakdownPanel({
  title,
  description,
  items,
  total,
}: {
  title: string;
  description: string;
  items: BreakdownItem[];
  total: number;
}) {
  return (
    <section className="ha-card rounded-3xl p-6">
      <div className="mb-5">
        <h2 className="tx-head text-[15px] font-semibold">{title}</h2>
        <p className="tx-muted mt-0.5 text-xs">{description}</p>
      </div>
      <div className="space-y-4">
        {items.map((item) => {
          const percentage = total > 0 ? (item.count / total) * 100 : 0;
          return (
            <div key={item.label}>
              <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                <span className="tx-body font-medium">{item.label}</span>
                <span className="tx-muted tabular-nums">
                  {item.count.toLocaleString()} <span className="tx-faint">({percentage.toFixed(0)}%)</span>
                </span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-[var(--surface-2)]"
                role="progressbar"
                aria-label={`${item.label}: ${item.count} of ${total}`}
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={item.count}
              >
                <div className={`${item.color} h-full rounded-full transition-[width] duration-300`} style={{ width: `${percentage}%` }} />
              </div>
            </div>
          );
        })}
        {items.length === 0 && (
          <p className="tx-muted py-4 text-center text-sm">No request data available.</p>
        )}
      </div>
    </section>
  );
}

export default function AnalyticsDashboard() {
  const [data, setData] = useState<AnalyticsData>({
    requests: [],
    shelters: [],
    volunteers: [],
    inventory: [],
  });
  const [operationalKpis, setOperationalKpis] = useState<OperationalKpis | null>(null);
  const [isOperationalKpisLoading, setIsOperationalKpisLoading] = useState(true);
  const [operationalKpisError, setOperationalKpisError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [briefing, setBriefing] = useState<CrisisBriefing | null>(null);
  const [isBriefingLoading, setIsBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);
  const [forecastCategory, setForecastCategory] = useState<ForecastCategory>('Food');
  const [demandForecast, setDemandForecast] = useState<DemandForecast | null>(null);
  const [isForecastLoading, setIsForecastLoading] = useState(true);
  const [forecastError, setForecastError] = useState<string | null>(null);
  const [coverageRadiusKm, setCoverageRadiusKm] = useState(10);
  const [geographicalCoverage, setGeographicalCoverage] = useState<GeographicalCoverage | null>(null);
  const [isCoverageLoading, setIsCoverageLoading] = useState(true);
  const [coverageError, setCoverageError] = useState<string | null>(null);
  const [coverageMapLayers, setCoverageMapLayers] = useState<MapLayerVisibility>({
    ...initialMapLayerVisibility,
    coverageRings: true,
  });

  useEffect(() => {
    const controller = new AbortController();

    const fetchOperationalKpis = async () => {
      setIsOperationalKpisLoading(true);
      setOperationalKpisError(null);
      try {
        const response = await axiosClient.get<OperationalKpis>('/analytics/operational-kpis', {
          signal: controller.signal,
        });
        setOperationalKpis(response.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) return;
        console.error('Unable to load operational KPIs:', error);
        setOperationalKpisError('Unable to load operational KPIs. Please try again.');
      } finally {
        if (!controller.signal.aborted) setIsOperationalKpisLoading(false);
      }
    };

    void fetchOperationalKpis();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    const fetchAnalytics = async () => {
      try {
        setIsLoading(true);
        setErrorMessage(null);
        const [requestsResponse, sheltersResponse, volunteersResponse, inventoryResponse] =
          await Promise.all([
            axiosClient.get<AssistanceRequest[]>('/assistancerequests', { signal: controller.signal }),
            axiosClient.get<Shelter[]>('/shelters', { signal: controller.signal }),
            axiosClient.get<Volunteer[]>('/volunteers', { signal: controller.signal }),
            axiosClient.get<InventoryItem[]>('/inventory', { signal: controller.signal }),
          ]);

        setData({
          requests: requestsResponse.data,
          shelters: sheltersResponse.data,
          volunteers: volunteersResponse.data,
          inventory: inventoryResponse.data,
        });
      } catch (error: unknown) {
        if (axios.isCancel(error)) return;
        console.error('Unable to load analytics data:', error);
        setErrorMessage('Unable to load analytics data. Please try again.');
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    };

    void fetchAnalytics();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const fetchDemandForecast = async () => {
      setIsForecastLoading(true);
      setForecastError(null);
      try {
        const response = await axiosClient.get<DemandForecast>('/analytics/demand-forecast', {
          params: { category: forecastCategory, days: 7 },
          signal: controller.signal,
        });
        setDemandForecast(response.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) return;
        console.error('Unable to load resource demand forecast:', error);
        setForecastError('Unable to load the demand forecast. Please try again.');
      } finally {
        if (!controller.signal.aborted) setIsForecastLoading(false);
      }
    };

    void fetchDemandForecast();
    return () => controller.abort();
  }, [forecastCategory]);

  useEffect(() => {
    const controller = new AbortController();
    const fetchGeographicalCoverage = async () => {
      setIsCoverageLoading(true);
      setCoverageError(null);
      try {
        const response = await axiosClient.get<GeographicalCoverage>(
          '/analytics/geographical-coverage',
          {
            params: { coverageRadiusKm },
            signal: controller.signal,
          },
        );
        setGeographicalCoverage(response.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) return;
        console.error('Unable to load geographical coverage analysis:', error);
        setCoverageError('Unable to load geographical and coverage analysis. Please try again.');
      } finally {
        if (!controller.signal.aborted) setIsCoverageLoading(false);
      }
    };

    void fetchGeographicalCoverage();
    return () => controller.abort();
  }, [coverageRadiusKm]);

  const criticalRequests = data.requests.filter(
    (request) => normalizeSeverity(request.severity) === 'Critical',
  ).length;
  const totalCapacity = data.shelters.reduce((sum, shelter) => sum + Math.max(0, shelter.totalCapacity || 0), 0);
  const currentOccupancy = data.shelters.reduce(
    (sum, shelter) => sum + Math.max(0, shelter.currentOccupancy || 0),
    0,
  );
  const capacityUtilization = totalCapacity > 0 ? (currentOccupancy / totalCapacity) * 100 : 0;
  const availableVolunteers = data.volunteers.filter((volunteer) => volunteer.isAvailable).length;
  const lowStockItems = data.inventory.filter((item) => normalizeInventoryStatus(item) === 'Low Stock').length;
  const depletedItems = data.inventory.filter((item) => normalizeInventoryStatus(item) === 'Depleted').length;
  const inStockItems = Math.max(0, data.inventory.length - lowStockItems - depletedItems);

  const severityItems = severityBreakdown.map((item) => ({
    ...item,
    count: data.requests.filter((request) => normalizeSeverity(request.severity) === item.label).length,
  }));

  const statusItems = useMemo(() => {
    const counts = new Map<string, number>([['Open', 0], ['In progress', 0], ['Resolved', 0]]);
    data.requests.forEach((request) => {
      const status = normalizeStatus(request.status);
      counts.set(status, (counts.get(status) ?? 0) + 1);
    });
    const order = ['Open', 'In progress', 'Resolved'];
    return [...counts.entries()]
      .sort(([first], [second]) => {
        const firstOrder = order.indexOf(first);
        const secondOrder = order.indexOf(second);
        if (firstOrder !== -1 || secondOrder !== -1) {
          return (firstOrder === -1 ? order.length : firstOrder) - (secondOrder === -1 ? order.length : secondOrder);
        }
        return first.localeCompare(second);
      })
      .map(([label, count], index) => ({
        label,
        count,
        color: ['bg-sky-400', 'bg-amber-400', 'bg-teal-400'][index % 3],
      }));
  }, [data.requests]);

  const crisisItems = useMemo(() => {
    const counts = new Map<string, number>();
    data.requests.forEach((request) => {
      const crisisType = request.crisisType?.trim() || 'Unspecified';
      counts.set(crisisType, (counts.get(crisisType) ?? 0) + 1);
    });
    return [...counts.entries()]
      .sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0]))
      .map(([label, count], index) => ({
        label,
        count,
        color: ['bg-teal-400', 'bg-violet-400', 'bg-sky-400', 'bg-amber-400', 'bg-emerald-400'][index % 5],
      }));
  }, [data.requests]);

  const sitRepSummary = `There are ${data.requests.length.toLocaleString()} assistance requests, including ${criticalRequests.toLocaleString()} critical. Shelter capacity is ${capacityUtilization.toFixed(1)}% utilized (${currentOccupancy.toLocaleString()} of ${totalCapacity.toLocaleString()} beds). ${availableVolunteers.toLocaleString()} of ${data.volunteers.length.toLocaleString()} volunteers are available. Inventory includes ${inStockItems.toLocaleString()} in-stock, ${lowStockItems.toLocaleString()} low-stock, and ${depletedItems.toLocaleString()} depleted items.`;

  const generateBriefing = async () => {
    setIsBriefingLoading(true);
    setBriefingError(null);
    try {
      const response = await axiosClient.post<CrisisBriefing>('/ai/crisis-summary');
      setBriefing(response.data);
    } catch (error) {
      console.error('Unable to generate crisis briefing:', error);
      setBriefingError('Unable to generate the AI briefing. Please try again.');
    } finally {
      setIsBriefingLoading(false);
    }
  };

  const toggleCoverageMapLayer = (key: MapLayerKey) =>
    setCoverageMapLayers((current) => ({ ...current, [key]: !current[key] }));

  const executiveKpis = [
    {
      label: 'Unresolved cases',
      value: operationalKpis?.unresolvedCasesCount.toLocaleString() ?? '—',
      detail: 'Awaiting resolution',
      glow: 'bg-red-400/15',
    },
    {
      label: 'Avg response time',
      value: operationalKpis ? `${operationalKpis.averageResponseTimeMinutes.toFixed(1)} min` : '—',
      detail: 'Creation to acceptance',
      glow: 'bg-teal-400/15',
    },
    {
      label: 'Resource utilisation',
      value: operationalKpis ? `${operationalKpis.resourceUtilisationPercent.toFixed(1)}%` : '—',
      detail: 'Allocated inventory',
      glow: 'bg-amber-400/15',
    },
    {
      label: 'Shelter occupancy',
      value: operationalKpis ? `${operationalKpis.shelterOccupancyPercent.toFixed(1)}%` : '—',
      detail: 'Occupied bed capacity',
      glow: 'bg-emerald-400/15',
    },
    {
      label: 'AI override rate',
      value: operationalKpis ? `${operationalKpis.aiOverrideFrequencyPercent.toFixed(1)}%` : '—',
      detail: 'Human overrides of AI',
      glow: 'bg-violet-400/15',
    },
  ];

  const metrics = [
    {
      label: 'Total & critical requests',
      value: data.requests.length.toLocaleString(),
      detail: `${criticalRequests.toLocaleString()} critical`,
      tile: 'tile-red',
      glow: 'bg-red-400/15',
      icon: <path d="M12 9v3m0 4h.01m-6.94 4h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 17c-.77 1.33.19 3 1.72 3Z" />,
    },
    {
      label: 'Shelter capacity',
      value: `${capacityUtilization.toFixed(1)}%`,
      detail: `${currentOccupancy.toLocaleString()} / ${totalCapacity.toLocaleString()} beds occupied`,
      tile: 'tile-teal',
      glow: 'bg-teal-400/15',
      icon: <path d="M3 11.5 12 4l9 7.5M5 10v10h14V10M9 20v-6h6v6" />,
    },
    {
      label: 'Volunteer availability',
      value: availableVolunteers.toLocaleString(),
      detail: `of ${data.volunteers.length.toLocaleString()} volunteers available`,
      tile: 'tile-green',
      glow: 'bg-emerald-400/15',
      icon: <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m6-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm6-7.5a4 4 0 0 1 0 7.75M20 21v-2a4 4 0 0 0-3-3.87" />,
    },
    {
      label: 'Inventory stock',
      value: inStockItems.toLocaleString(),
      detail: `${lowStockItems} low stock · ${depletedItems} depleted`,
      tile: lowStockItems + depletedItems > 0 ? 'tile-amber' : 'tile-violet',
      glow: lowStockItems + depletedItems > 0 ? 'bg-amber-400/15' : 'bg-violet-400/15',
      icon: <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5M12 12v9" />,
    },
  ];

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="analytics" />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Unified Top Header */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Analytics &amp; SitRep</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="ha-card tx-body flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400/60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-teal-400" />
              </span>
              System connected
            </span>
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto px-8 py-7">
          <div className="mx-auto max-w-[1400px] space-y-6">
            {/* Title & Actions */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Analytics &amp; situation reports</h1>
                <p className="tx-muted mt-1 text-sm">
                  Live operational indicators across requests, shelters, volunteers, and inventory.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void generateBriefing()}
                  disabled={isBriefingLoading}
                  className="ha-pill pill-teal rounded-full px-4 py-2.5 text-xs font-medium transition hover:brightness-110 disabled:opacity-55"
                >
                  {isBriefingLoading ? 'Generating briefing...' : 'Generate AI Crisis Briefing'}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="sitrep-print-button btn-teal rounded-full px-5 py-2.5 text-xs font-medium transition-all duration-200"
                >
                  Print / Export SitRep
                </button>
              </div>
            </div>

            {isLoading && (
              <div role="status" className="ha-card flex items-center gap-3 rounded-2xl px-5 py-3.5 text-sm tx-muted">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" aria-hidden="true" />
                Loading analytics data...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-400">
                {errorMessage}
              </div>
            )}

            {/* Operational KPI Strip */}
            <section aria-label="Operational KPI strip" className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="tx-head text-[15px] font-semibold">Operational KPIs</h2>
                  <p className="tx-muted mt-0.5 text-xs">
                    Live executive indicators across response, resources, shelters, and AI decisions.
                  </p>
                </div>
                {isOperationalKpisLoading && (
                  <p role="status" className="tx-muted text-xs">Refreshing...</p>
                )}
              </div>

              {operationalKpisError && (
                <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-400">
                  {operationalKpisError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
                {executiveKpis.map((metric) => (
                  <div
                    key={metric.label}
                    className="ha-card ha-card-lift relative flex min-w-0 flex-col justify-between overflow-hidden rounded-3xl p-5"
                  >
                    <div aria-hidden="true" className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${metric.glow}`} />
                    <p className="relative z-10 truncate text-[11px] font-medium uppercase tracking-wider tx-muted">
                      {metric.label}
                    </p>
                    <p className="tx-head relative z-10 mt-3 text-2xl font-semibold tracking-tight tabular-nums">
                      {metric.value}
                    </p>
                    <p className="tx-muted relative z-10 mt-2 truncate text-xs">{metric.detail}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Operational Summary Cards */}
            <section aria-label="Operational KPI summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {metrics.map((metric) => (
                <div
                  key={metric.label}
                  className="ha-card ha-card-lift relative flex min-w-0 items-center gap-4 overflow-hidden rounded-3xl p-5"
                >
                  <div aria-hidden="true" className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${metric.glow}`} />
                  <span className={`${metric.tile} relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl`}>
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {metric.icon}
                    </svg>
                  </span>
                  <div className="relative z-10 min-w-0">
                    <p className="tx-muted truncate text-[11px] font-medium uppercase tracking-wider">{metric.label}</p>
                    <p className="tx-head mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{metric.value}</p>
                    <p className="tx-muted mt-0.5 truncate text-xs">{metric.detail}</p>
                  </div>
                </div>
              ))}
            </section>

            {/* Resource Demand Forecast */}
            <section className="ha-card rounded-3xl p-6" aria-labelledby="demand-forecast-heading">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 id="demand-forecast-heading" className="tx-head text-[15px] font-semibold">
                    Resource demand forecast
                  </h2>
                  <p className="tx-muted mt-0.5 text-xs">
                    Recent {demandForecast?.daysAnalyzed ?? 7}-day request velocity compared with available inventory stock.
                  </p>
                </div>

                <div className="ha-tabs inline-flex flex-wrap gap-1 rounded-full p-1" role="group" aria-label="Resource category">
                  {(['Food', 'Water', 'Medical', 'Shelter'] as ForecastCategory[]).map((category) => (
                    <button
                      key={category}
                      type="button"
                      onClick={() => setForecastCategory(category)}
                      aria-pressed={forecastCategory === category}
                      className={`ha-tab ${forecastCategory === category ? 'ha-tab-active' : ''} rounded-full px-3.5 py-1 text-xs font-medium transition-all duration-200`}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              </div>

              {isForecastLoading ? (
                <p role="status" className="tx-muted py-8 text-center text-sm">Loading demand forecast...</p>
              ) : forecastError ? (
                <p role="alert" className="mt-5 rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-400">
                  {forecastError}
                </p>
              ) : demandForecast ? (
                <>
                  <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                    <div className="ha-subcard rounded-2xl p-4">
                      <p className="tx-muted text-xs">Current available stock</p>
                      <p className="tx-head mt-1.5 text-xl font-semibold tabular-nums">
                        {demandForecast.currentStock.toLocaleString()} <span className="tx-muted text-xs font-normal">units</span>
                      </p>
                      <p className="tx-muted mt-1 text-[11px]">{demandForecast.inventoryItemCount} inventory items</p>
                    </div>
                    <div className="ha-subcard rounded-2xl p-4">
                      <p className="tx-muted text-xs">Projected demand · 24h</p>
                      <p className="tx-head mt-1.5 text-xl font-semibold tabular-nums">
                        {demandForecast.projectedDemand24Hours.toLocaleString()} <span className="tx-muted text-xs font-normal">units</span>
                      </p>
                      <p className="tx-muted mt-1 text-[11px]">{demandForecast.recentRequestCount} matching requests</p>
                    </div>
                    <div className="ha-subcard rounded-2xl p-4">
                      <p className="tx-muted text-xs">Projected demand · 72h</p>
                      <p className="tx-head mt-1.5 text-xl font-semibold tabular-nums">
                        {demandForecast.projectedDemand72Hours.toLocaleString()} <span className="tx-muted text-xs font-normal">units</span>
                      </p>
                      <p className="tx-muted mt-1 text-[11px]">Avg: {demandForecast.averageDailyDemand.toLocaleString()} units/day</p>
                    </div>
                    <div className="ha-subcard rounded-2xl p-4">
                      <p className="tx-muted text-xs">Projected demand · 7 days</p>
                      <p className="tx-head mt-1.5 text-xl font-semibold tabular-nums">
                        {demandForecast.projectedDemand7Days.toLocaleString()} <span className="tx-muted text-xs font-normal">units</span>
                      </p>
                      <p className="tx-muted mt-1 text-[11px]">From {demandForecast.recentDemandUnits.toLocaleString()} recent units</p>
                    </div>
                    <div className="ha-subcard rounded-2xl p-4">
                      <p className="tx-muted text-xs">Estimated stock-out risk</p>
                      <span className={`ha-pill ${riskPillClass(demandForecast.stockOutRisk)} mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium`}>
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                        {demandForecast.stockOutRisk}
                      </span>
                      <p className="tx-muted mt-2 text-[11px]">
                        {demandForecast.estimatedDaysUntilStockOut === null
                          ? 'No recent demand rate'
                          : `Coverage: ${demandForecast.estimatedDaysUntilStockOut.toFixed(1)} days`}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
                    <div aria-label={`${forecastCategory} projected demand and current stock`}>
                      <div className="mb-2.5 flex items-center justify-between gap-3 text-xs">
                        <span className="tx-body font-medium">7-day demand vs. available stock</span>
                        <span className="tx-muted">Inventory comparison</span>
                      </div>
                      {[
                        { label: 'Projected demand', value: demandForecast.projectedDemand7Days, color: 'bg-amber-400' },
                        { label: 'Available stock', value: demandForecast.currentStock, color: 'bg-teal-400' },
                      ].map((item) => {
                        const scale = Math.max(demandForecast.projectedDemand7Days, demandForecast.currentStock, 1);
                        const percentage = Math.min(100, Math.max(0, (item.value / scale) * 100));
                        return (
                          <div key={item.label} className="mb-3 last:mb-0">
                            <div className="mb-1 flex justify-between text-xs">
                              <span className="tx-muted">{item.label}</span>
                              <span className="tx-head tabular-nums">{item.value.toLocaleString()} units</span>
                            </div>
                            <div
                              className="h-2 overflow-hidden rounded-full bg-[var(--surface-2)]"
                              role="progressbar"
                              aria-label={item.label}
                              aria-valuemin={0}
                              aria-valuenow={item.value}
                              aria-valuemax={scale}
                            >
                              <div className={`${item.color} h-full rounded-full transition-[width] duration-300`} style={{ width: `${percentage}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="ha-subcard rounded-2xl px-5 py-3.5 text-sm">
                      <p className="tx-muted text-xs">Recommended restock</p>
                      <p className="tx-head mt-1 text-lg font-semibold tabular-nums">
                        {demandForecast.recommendedRestockQuantity.toLocaleString()} <span className="tx-muted text-xs font-normal">units</span>
                      </p>
                    </div>
                  </div>
                </>
              ) : null}
            </section>

            {/* Geographical & Coverage Analysis */}
            <section className="ha-card rounded-3xl p-6" aria-labelledby="geographical-coverage-heading">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 id="geographical-coverage-heading" className="tx-head text-[15px] font-semibold">
                    Geographical &amp; coverage analysis
                  </h2>
                  <p className="tx-muted mt-0.5 text-xs">
                    Open request density, operational zones, and distance to response facilities.
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="tx-faint text-[11px] font-medium uppercase tracking-wider">Radius</span>
                  <div className="ha-tabs inline-flex gap-1 rounded-full p-1" role="group" aria-label="Coverage radius">
                    {[5, 10, 20, 50].map((radius) => (
                      <button
                        key={radius}
                        type="button"
                        onClick={() => setCoverageRadiusKm(radius)}
                        aria-pressed={coverageRadiusKm === radius}
                        className={`ha-tab ${coverageRadiusKm === radius ? 'ha-tab-active' : ''} rounded-full px-3 py-1 text-xs font-medium transition-all duration-200`}
                      >
                        {radius} km
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {isCoverageLoading && (
                <p role="status" className="tx-muted py-6 text-center text-sm">Loading geographical coverage...</p>
              )}
              {coverageError && (
                <p role="alert" className="mt-4 rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-400">
                  {coverageError}
                </p>
              )}

              {geographicalCoverage && (
                <>
                  <div className="mt-5 grid gap-3 md:grid-cols-3">
                    <div className="ha-subcard rounded-2xl p-4">
                      <p className="tx-muted text-xs">Within {coverageRadiusKm} km coverage</p>
                      <p className="tx-head mt-1.5 text-2xl font-semibold tabular-nums">
                        {geographicalCoverage.serviceCoverageAnalysis.percentWithinCoverageRadius.toFixed(1)}%
                      </p>
                      <p className="tx-muted mt-1 text-[11px]">
                        {geographicalCoverage.serviceCoverageAnalysis.requestsWithinCoverageRadius} of {geographicalCoverage.serviceCoverageAnalysis.totalOpenRequests} open requests
                      </p>
                    </div>
                    <div className="ha-subcard rounded-2xl p-4">
                      <p className="tx-muted text-xs">Avg distance to nearest shelter</p>
                      <p className="tx-head mt-1.5 text-2xl font-semibold tabular-nums">
                        {geographicalCoverage.serviceCoverageAnalysis.averageDistanceToNearestShelterKm === null
                          ? '—'
                          : `${geographicalCoverage.serviceCoverageAnalysis.averageDistanceToNearestShelterKm.toFixed(1)} km`}
                      </p>
                      <p className="tx-muted mt-1 text-[11px]">Available shelters with remaining capacity</p>
                    </div>
                    <div className="ha-subcard rounded-2xl p-4">
                      <p className="tx-muted text-xs">Underserved areas</p>
                      <p className={`mt-1.5 text-2xl font-semibold tabular-nums ${geographicalCoverage.serviceCoverageAnalysis.underservedAreas.length > 0 ? 'fg-red' : 'fg-teal'}`}>
                        {geographicalCoverage.serviceCoverageAnalysis.underservedAreas.length}
                      </p>
                      <p className="tx-muted mt-1 text-[11px]">Requests beyond nearest shelter radius</p>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.8fr)]">
                    <div className="ops-map overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface-sub)]">
                      <div className="ha-bb space-y-2.5 px-4 py-3.5">
                        <h3 className="tx-head text-sm font-semibold">Request density &amp; coverage map</h3>
                        <MapLayerToggles
                          layers={coverageMapLayers}
                          onToggle={toggleCoverageMapLayer}
                          showCoverageRings
                        />
                      </div>
                      <div className="h-[420px]">
                        <MapContainer
                          center={[7.8731, 80.7718]}
                          zoom={7}
                          scrollWheelZoom
                          className="analytics-map h-full w-full"
                        >
                          <TileLayer
                            attribution="&copy; OpenStreetMap contributors"
                            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                            maxZoom={19}
                          />
                          <OperationalMapOverlays
                            layers={coverageMapLayers}
                            shelters={geographicalCoverage.openShelters}
                            serviceCentres={geographicalCoverage.openServiceCentres}
                            zones={geographicalCoverage.activeOperationalZones}
                            coverageRadiusKm={coverageRadiusKm}
                          />
                          {coverageMapLayers.requests && geographicalCoverage.requestDensityClusters.map((cluster, index) => {
                            const clusterColor = cluster.severity.toLowerCase() === 'critical'
                              ? '#dc2626'
                              : cluster.severity.toLowerCase() === 'high'
                                ? '#f97316'
                                : cluster.severity.toLowerCase() === 'medium'
                                  ? '#eab308'
                                  : '#14b8a6';
                            return (
                              <CircleMarker
                                key={`cluster-${cluster.operationalArea}-${cluster.severity}-${index}`}
                                center={[cluster.latitude, cluster.longitude]}
                                radius={Math.min(24, 8 + Math.sqrt(cluster.requestCount) * 5)}
                                pathOptions={{ color: clusterColor, fillColor: clusterColor, fillOpacity: 0.4, weight: 2 }}
                              >
                                <Popup>
                                  <strong>{cluster.operationalArea}</strong>
                                  <div>{cluster.severity} · {cluster.requestCount} request(s)</div>
                                </Popup>
                              </CircleMarker>
                            );
                          })}
                          {coverageMapLayers.requests && geographicalCoverage.serviceCoverageAnalysis.requests.map((request) => (
                            <CircleMarker
                              key={`coverage-request-${request.assistanceRequestId}`}
                              center={[request.latitude, request.longitude]}
                              radius={request.isUnderserved ? 7 : 5}
                              pathOptions={{
                                color: request.isUnderserved ? '#b91c1c' : '#0f766e',
                                fillColor: request.isUnderserved ? '#ef4444' : '#14b8a6',
                                fillOpacity: 0.95,
                                weight: 2,
                              }}
                            >
                              <Popup>
                                <strong>{request.title}</strong>
                                <div>{request.operationalArea} · {request.severity}</div>
                                <div>
                                  Nearest shelter: {request.distanceToNearestShelterKm === null
                                    ? 'Unavailable'
                                    : `${request.distanceToNearestShelterKm.toFixed(1)} km`}
                                </div>
                                <div>{request.isUnderserved ? 'Underserved' : 'Within shelter coverage'}</div>
                              </Popup>
                            </CircleMarker>
                          ))}
                        </MapContainer>
                      </div>
                    </div>

                    <aside className="ha-subcard flex flex-col rounded-2xl p-5" aria-labelledby="underserved-list-heading">
                      <div className="flex items-center justify-between gap-2">
                        <h3 id="underserved-list-heading" className="tx-head text-sm font-semibold">Underserved areas</h3>
                        <span className={`ha-pill rounded-full px-2.5 py-0.5 text-[11px] font-medium ${geographicalCoverage.serviceCoverageAnalysis.underservedAreas.length > 0 ? 'pill-red' : 'pill-teal'}`}>
                          {geographicalCoverage.serviceCoverageAnalysis.underservedAreas.length}
                        </span>
                      </div>

                      {geographicalCoverage.serviceCoverageAnalysis.underservedAreas.length === 0 ? (
                        <div className="flex flex-1 flex-col items-center justify-center px-4 py-12 text-center">
                          <div className="tile-teal mb-3 flex h-12 w-12 items-center justify-center rounded-full">
                            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                            </svg>
                          </div>
                          <p className="tx-head text-sm font-semibold">Full coverage</p>
                          <p className="tx-muted mt-1 text-xs leading-relaxed">
                            All open requests are within the {coverageRadiusKm} km shelter coverage radius.
                          </p>
                        </div>
                      ) : (
                        <ul className="ops-scroll mt-3 max-h-[380px] space-y-2.5 overflow-y-auto pr-1">
                          {geographicalCoverage.serviceCoverageAnalysis.underservedAreas.map((request) => (
                            <li key={request.assistanceRequestId} className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-2)] p-3.5">
                              <p className="tx-head text-xs font-semibold">{request.title}</p>
                              <p className="tx-muted mt-1 text-[11px]">{request.operationalArea} · {request.severity}</p>
                              <p className="fg-red mt-1 text-xs font-medium">
                                {request.distanceToNearestShelterKm === null
                                  ? 'No open shelter available'
                                  : `${request.distanceToNearestShelterKm.toFixed(1)} km to nearest shelter`}
                              </p>
                              <p className="tx-muted mt-1 text-[11px]">
                                Nearest service centre: {request.distanceToNearestServiceCentreKm === null
                                  ? 'Unavailable'
                                  : `${request.distanceToNearestServiceCentreKm.toFixed(1)} km`}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </aside>
                  </div>
                </>
              )}
            </section>

            {/* Request Breakdowns */}
            <section aria-label="Assistance request breakdowns" className="grid grid-cols-1 gap-4 xl:grid-cols-3">
              <BreakdownPanel
                title="Requests by severity"
                description="Distribution across reported urgency levels."
                items={severityItems}
                total={data.requests.length}
              />
              <BreakdownPanel
                title="Requests by status"
                description="Current progress of reported requests."
                items={statusItems}
                total={data.requests.length}
              />
              <BreakdownPanel
                title="Requests by crisis type"
                description="Most frequently reported crisis categories."
                items={crisisItems}
                total={data.requests.length}
              />
            </section>

            {/* AI Crisis Briefing */}
            {briefingError && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-400">
                {briefingError}
              </div>
            )}
            {briefing && (
              <section className="ha-card rounded-3xl p-6" aria-live="polite">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="tx-head text-[15px] font-semibold">AI executive crisis briefing</h2>
                      <span className="ha-pill pill-teal rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                        {briefing.source === 'fallback' ? 'Deterministic' : 'Gemini'}
                      </span>
                    </div>
                    <p className="tx-muted mt-1 text-xs">
                      Generated {new Date(briefing.timestamp).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(
                        `${briefing.executiveSummary}\n\nKey Risks:\n${briefing.keyRisks.map((item) => `- ${item}`).join('\n')}\n\nPriority Actions:\n${briefing.priorityActions.map((item) => `- ${item}`).join('\n')}\n\nResource Bottlenecks:\n${briefing.resourceBottlenecks.map((item) => `- ${item}`).join('\n')}`,
                      )}
                      className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium"
                    >
                      Copy
                    </button>
                    <button type="button" onClick={() => void generateBriefing()} className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium">
                      Refresh
                    </button>
                  </div>
                </div>
                <p className="tx-body mt-4 text-sm leading-relaxed">{briefing.executiveSummary}</p>
                <div className="mt-5 grid gap-3.5 md:grid-cols-3">
                  {[
                    ['Key Risks', briefing.keyRisks],
                    ['Priority Actions', briefing.priorityActions],
                    ['Resource Bottlenecks', briefing.resourceBottlenecks],
                  ].map(([title, items]) => (
                    <div key={String(title)} className="ha-subcard rounded-2xl p-4">
                      <h3 className="tx-head text-xs font-semibold uppercase tracking-wider">{title}</h3>
                      <ul className="tx-muted mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed">
                        {(items as string[]).map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Situation Report (SitRep) */}
            <section className="sitrep-panel ha-card rounded-3xl p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="tx-head text-[15px] font-semibold">Situation report (SitRep)</h2>
                  <p className="tx-muted mt-0.5 text-xs">Current operational snapshot based on live platform data.</p>
                </div>
                <span className="ha-pill pill-teal inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  Live summary
                </span>
              </div>
              <p className="tx-body mt-4 max-w-5xl text-sm leading-relaxed">{sitRepSummary}</p>
              {!isLoading && !errorMessage && data.requests.length === 0 && (
                <p className="tx-muted mt-3 text-xs">No assistance requests have been reported yet.</p>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}