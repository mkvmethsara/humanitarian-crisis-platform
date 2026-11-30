import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import axios from 'axios';
import { MapContainer, Marker, Popup, TileLayer, ZoomControl, useMap } from 'react-leaflet';
import { Link, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import { countUnresolvedCriticalRequests, normalizeRequestStatus } from '../utils/requestStatus';
import axiosClient from '../api/axiosClient';
import { useSignalR } from '../hooks/useSignalR';
import {
  initialMapLayerVisibility,
  MapLayerToggles,
  OperationalMapOverlays,
  getActiveDeploymentUserIds,
  getRequestMarkerIcon,
  isMappableVolunteer,
  type MapLayerKey,
  type MapLayerVisibility,
  type MapOperationalZone,
  type MapServiceCentre,
  type MapShelter,
  type MapVolunteer,
} from './OperationalMapLayers';
import '../context/useTheme'; // loads the shared theme tokens (theme.css)
import 'leaflet/dist/leaflet.css';

/* -------------------------------------------------------------------------- */
/*  Icons                                                                     */
/* -------------------------------------------------------------------------- */

const Svg = ({ children, className = 'h-[18px] w-[18px]' }: { children: ReactNode; className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

const Icons = {
  Alert: <Svg><path d="M12 9v3.5m0 3.5h.01M10.3 4.2 2.7 17.5A2 2 0 0 0 4.4 20.5h15.2a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" /></Svg>,
  Bulb: <Svg><path d="M9 18h6m-5 3h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z" /></Svg>,
  Wind: <Svg><path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7" /></Svg>,
  Trash: <Svg><path d="M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></Svg>,
  Sign: <Svg><path d="M12 3v18M5 6h11l3 3-3 3H5V6Z" /></Svg>,
  Clock: <Svg><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>,
  ClockSm: <Svg className="h-3.5 w-3.5"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>,
  Users: <Svg><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0M16 5.2a3 3 0 0 1 0 5.6M18 14.5A6 6 0 0 1 21 20" /></Svg>,
  Inbox: <Svg><path d="M4 13V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7M4 13l2 6h12l2-6M4 13h5l1 2h4l1-2h5" /></Svg>,
  Bolt: <Svg><path d="M13 3 5 13h6l-1 8 8-10h-6l1-8Z" /></Svg>,
  Check: <Svg><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></Svg>,
  CheckLg: <Svg className="h-6 w-6"><path d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></Svg>,
  Calendar: <Svg><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M8 3v4m8-4v4M3.5 10h17" /></Svg>,
  Chevron: <Svg className="h-3.5 w-3.5"><path d="m6 9 6 6 6-6" /></Svg>,
  More: <Svg><circle cx="12" cy="5.5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="18.5" r="1" /></Svg>,
  Arrow: <Svg className="h-3.5 w-3.5"><path d="M5 12h14m-5-5 5 5-5 5" /></Svg>,
};

/* -------------------------------------------------------------------------- */
/*  Data                                                                      */
/* -------------------------------------------------------------------------- */

type Priority = 'High' | 'Medium' | 'Low';
type Status = 'OPEN' | 'IN PROGRESS' | 'RESOLVED';

interface AssistanceRequest {
  id: string;
  title: string;
  crisisType: string;
  severity: number | string;
  latitude: number;
  longitude: number;
  status: number | string;
  volunteerId?: string | null;
  createdAt?: string;
}

interface Issue {
  id: string;
  icon: ReactNode;
  title: string;
  coordinates: string;
  priority: Priority;
  time: string;
  status: Status;
  latitude: number;
  longitude: number;
}

interface ReportRow {
  id: string;
  issue: string;
  location: string;
  category: string;
  status: Status;
  priority: Priority;
  reported: string;
  age: string;
}

/* -------------------------------------------------------------------------- */
/*  Style helpers                                                             */
/* -------------------------------------------------------------------------- */

const statusPill: Record<Status, string> = { OPEN: 'pill-red', 'IN PROGRESS': 'pill-amber', RESOLVED: 'pill-green' };
const statusLabel: Record<Status, string> = { OPEN: 'Open', 'IN PROGRESS': 'In progress', RESOLVED: 'Resolved' };
const priorityFg: Record<Priority, string> = { High: 'fg-red', Medium: 'fg-amber', Low: 'fg-slate' };
const priorityTile: Record<Priority, string> = { High: 'tile-red', Medium: 'tile-amber', Low: 'tile-violet' };
const linkClass = 'ha-link inline-flex items-center gap-1 text-xs font-medium transition-colors';

const StatusPill = ({ status }: { status: Status }) => (
  <span className={`ha-pill ${statusPill[status]} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium`}>
    <span className="h-1.5 w-1.5 rounded-full bg-current" />
    {statusLabel[status]}
  </span>
);

const PriorityTag = ({ priority }: { priority: Priority }) => (
  <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${priorityFg[priority]}`}>
    <span className="h-1.5 w-1.5 rounded-full bg-current" />
    {priority}
  </span>
);

const normalizePriority = (severity: number | string): Priority => {
  if (typeof severity === 'string') {
    const normalized = severity.toLowerCase();
    if (normalized === 'critical' || normalized === 'high') return 'High';
    if (normalized === 'medium') return 'Medium';
    return 'Low';
  }
  if (severity >= 2) return 'High';
  if (severity === 1) return 'Medium';
  return 'Low';
};

const normalizeStatus = (status: number | string): Status => {
  const normalized = normalizeRequestStatus(status);
  if (normalized === 'PENDING' || normalized === 'VERIFIED') return 'OPEN';
  if (normalized === 'RESOLVED' || normalized === 'CLOSED') return 'RESOLVED';
  return 'IN PROGRESS';
};

const formatReportedDate = (createdAt?: string) => {
  if (!createdAt || !Number.isFinite(Date.parse(createdAt))) return 'Unknown';
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(createdAt));
};

const formatAge = (createdAt: string | undefined, status: Status) => {
  if (status === 'RESOLVED') return 'Resolved';
  if (!createdAt || !Number.isFinite(Date.parse(createdAt))) return 'Unknown';

  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - Date.parse(createdAt)) / 60000));
  if (elapsedMinutes < 60) return `${elapsedMinutes}m`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours}h`;
  return `${Math.floor(elapsedHours / 24)}d`;
};

/** Re-measures the container and fits all markers (fixes the zoomed-out map). */
function FitToMarkers({ points }: { points: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.invalidateSize();
      if (points.length > 0) {
        map.fitBounds(points, { padding: [56, 56], maxZoom: 14 });
      }
    };
    const t = setTimeout(fit, 120);
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => {
      clearTimeout(t);
      ro.disconnect();
    };
  }, [map, points]);
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function Overview() {
  const navigate = useNavigate();
  useSignalR();
  const [activeTab, setActiveTab] = useState<'ALL' | Status>('ALL');
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [mapShelters, setMapShelters] = useState<MapShelter[]>([]);
  const [mapServiceCentres, setMapServiceCentres] = useState<MapServiceCentre[]>([]);
  const [mapVolunteers, setMapVolunteers] = useState<MapVolunteer[]>([]);
  const [operationalZones, setOperationalZones] = useState<MapOperationalZone[]>([]);
  const [mapLayers, setMapLayers] = useState<MapLayerVisibility>(initialMapLayerVisibility);
  const [mapDataError, setMapDataError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchRequests = useCallback(async (signal?: AbortSignal, silent = false) => {
    try {
      if (!silent) {
        setLoading(true);
        setErrorMessage(null);
      }
      const response = await axiosClient.get<AssistanceRequest[]>('/assistancerequests', {
        signal,
      });
      setRequests(response.data);
    } catch (error: unknown) {
      if ((error as { code?: string }).code === 'ERR_CANCELED') {
        return;
      }
      if (!silent) {
        setErrorMessage('Unable to load live assistance requests. Please try again.');
      }
    } finally {
      if (!silent && (!signal || !signal.aborted)) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchRequests(controller.signal);
    return () => controller.abort();
  }, [fetchRequests]);

  useEffect(() => {
    const handleRequestUpdate = () => {
      void fetchRequests(undefined, true);
    };
    window.addEventListener('ha:request-updated', handleRequestUpdate);
    return () => window.removeEventListener('ha:request-updated', handleRequestUpdate);
  }, [fetchRequests]);

  useEffect(() => {
    const controller = new AbortController();
    const fetchMapLayers = async () => {
      try {
        const [sheltersResponse, centresResponse, zonesResponse] = await Promise.all([
          axiosClient.get<MapShelter[]>('/shelters', { signal: controller.signal }),
          axiosClient.get<MapServiceCentre[]>('/servicecentres', { signal: controller.signal }),
          axiosClient.get<MapOperationalZone[]>('/admin/crisis-events/map', { signal: controller.signal }),
        ]);
        if (controller.signal.aborted) return;
        setMapShelters(sheltersResponse.data);
        setMapServiceCentres(centresResponse.data);
        setOperationalZones(zonesResponse.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) return;
        console.error('Unable to load operational map layers:', error);
        setMapDataError('Some operational map layers could not be loaded.');
      }
    };

    void fetchMapLayers();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const fetchMapVolunteers = async () => {
      try {
        const response = await axiosClient.get<MapVolunteer[]>('/volunteers', {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setMapVolunteers(Array.isArray(response.data) ? response.data : []);
        }
      } catch (error: unknown) {
        if (axios.isCancel(error)) return;
        setMapVolunteers([]);
        if (!(axios.isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0))) {
          console.error('Unable to load volunteers for the live map:', error);
        }
      }
    };

    void fetchMapVolunteers();
    return () => controller.abort();
  }, []);

  const issues = useMemo<Issue[]>(
    () => requests
      .filter((request) => {
        const status = normalizeStatus(request.status);
        const priority = normalizePriority(request.severity);
        return status !== 'RESOLVED' && priority === 'High';
      })
      .slice(0, 5)
      .map((request) => {
        const priority = normalizePriority(request.severity);
        return {
          id: request.id,
          icon: priority === 'High' ? Icons.Alert : Icons.Sign,
          title: request.title,
          coordinates: `${request.latitude.toFixed(4)}, ${request.longitude.toFixed(4)}`,
          priority,
          time: formatAge(request.createdAt, normalizeStatus(request.status)),
          status: normalizeStatus(request.status),
          latitude: request.latitude,
          longitude: request.longitude,
        };
      }),
    [requests],
  );

  const reportRows = useMemo<ReportRow[]>(
    () => requests.map((request) => ({
      id: request.id,
      issue: request.title,
      location: `${request.latitude.toFixed(4)}, ${request.longitude.toFixed(4)}`,
      category: request.crisisType,
      status: normalizeStatus(request.status),
      priority: normalizePriority(request.severity),
      reported: formatReportedDate(request.createdAt),
      age: formatAge(request.createdAt, normalizeStatus(request.status)),
    })),
    [requests],
  );

  const rows = useMemo(
    () => (activeTab === 'ALL' ? reportRows : reportRows.filter((row) => row.status === activeTab)),
    [activeTab, reportRows],
  );

  const activeRequests = requests.filter((request) => normalizeStatus(request.status) !== 'RESOLVED');
  const openIssues = activeRequests.length;
  const highPriorityRequests = activeRequests.filter((request) =>
    normalizePriority(request.severity) === 'High'
  );
  const highPriorityCount = highPriorityRequests.length;
  const unassignedRequests = activeRequests.filter((request) => !request.volunteerId);
  const unassigned = unassignedRequests.length;
  const needsAttentionCount = activeRequests.filter((request) =>
    normalizePriority(request.severity) === 'High' || !request.volunteerId
  ).length;
  const isAllClear = needsAttentionCount === 0;

  const tabs = [
    { key: 'ALL' as const, label: 'All', count: requests.length },
    { key: 'OPEN' as const, label: 'Open', count: reportRows.filter((row) => row.status === 'OPEN').length },
    { key: 'IN PROGRESS' as const, label: 'In progress', count: reportRows.filter((row) => row.status === 'IN PROGRESS').length },
    { key: 'RESOLVED' as const, label: 'Resolved', count: reportRows.filter((row) => row.status === 'RESOLVED').length },
  ];

  const metrics = [
    { label: 'Open issues', value: openIssues.toLocaleString(), delta: 'Current', tile: 'tile-teal', trend: 'fg-teal', glow: 'bg-teal-400/15', icon: Icons.Inbox },
    { label: 'High priority', value: highPriorityCount.toLocaleString(), delta: 'Current', tile: 'tile-red', trend: 'fg-red', glow: 'bg-red-400/15', icon: Icons.Alert },
    { label: 'Unassigned', value: unassigned.toLocaleString(), delta: 'Current', tile: 'tile-orange', trend: 'fg-orange', glow: 'bg-orange-400/15', icon: Icons.Users },
  ];

  const toggleMapLayer = (key: MapLayerKey) =>
    setMapLayers((current) => ({ ...current, [key]: !current[key] }));
  const mapRequests = useMemo(
    () => requests.filter((request) => normalizeStatus(request.status) !== 'RESOLVED'),
    [requests],
  );
  const activeDeploymentUserIds = useMemo(() => getActiveDeploymentUserIds(requests), [requests]);
  const points = useMemo<[number, number][]>(
    () => [
      ...(mapLayers.requests ? mapRequests.map((request) => [request.latitude, request.longitude] as [number, number]) : []),
      ...(mapLayers.shelters ? mapShelters.map((shelter) => [shelter.latitude, shelter.longitude] as [number, number]) : []),
      ...(mapLayers.serviceCentres ? mapServiceCentres.map((centre) => [centre.latitude, centre.longitude] as [number, number]) : []),
      ...(mapLayers.volunteers ? mapVolunteers.filter(isMappableVolunteer)
        .map((volunteer) => [volunteer.latitude, volunteer.longitude] as [number, number]) : []),
      ...(mapLayers.operationalZones ? operationalZones
        .filter((zone) => zone.centerLatitude !== null && zone.centerLongitude !== null)
        .map((zone) => [zone.centerLatitude!, zone.centerLongitude!] as [number, number]) : []),
    ],
    [mapLayers, mapRequests, mapShelters, mapServiceCentres, mapVolunteers, operationalZones],
  );

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar
        activeTab="dashboard"
        criticalRequestsCount={countUnresolvedCriticalRequests(requests)}
      />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top bar */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Operations center</span>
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
            {/* Title */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Operations center</h1>
                <p className="tx-muted mt-1 text-sm">Monitor response activity and coordinate emergency assistance.</p>
              </div>
              <div className="ha-card tx-body flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium">
                {Icons.Calendar}
                {today}
              </div>
            </div>

            {loading && (
              <div role="status" className="ha-card tx-muted rounded-2xl px-5 py-3.5 text-sm">
                Loading live assistance requests...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-700 dark:text-red-400">
                {errorMessage}
              </div>
            )}

            {/* Needs attention / All clear */}
            <section className={`${isAllClear ? 'ha-attn-calm' : 'ha-attn'} rounded-3xl p-5 sm:p-6`}>
              <div className="mb-4 flex items-center gap-3.5">
                <span className={`${isAllClear ? 'tile-teal' : 'tile-orange-strong'} flex h-10 w-10 items-center justify-center rounded-2xl`}>
                  {isAllClear ? Icons.Check : Icons.Alert}
                </span>
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="tx-head text-[15px] font-semibold">
                      {isAllClear ? 'Response status' : 'Needs attention'}
                    </h2>
                    {isAllClear ? (
                      <span className="ha-pill pill-teal inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                        All clear
                      </span>
                    ) : (
                      <span className="badge-orange rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                        Action required
                      </span>
                    )}
                  </div>
                  <p className="tx-muted mt-0.5 text-xs">
                    {isAllClear
                      ? '0 items need action right now — all active queues are clear.'
                      : `${needsAttentionCount} ${needsAttentionCount === 1 ? 'item needs' : 'items need'} action right now`}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
                {[
                  {
                    icon: Icons.Alert,
                    tile: 'tile-red',
                    title: `${highPriorityCount} unresolved high-priority`,
                    body: 'Live requests that require priority response.',
                    cta: 'Resolve now',
                    btn: 'btn-red',
                    navigationState: {
                      filter: 'high-priority',
                      requestIds: highPriorityRequests.map((request) => request.id),
                    },
                  },
                  {
                    icon: Icons.Users,
                    tile: 'tile-orange',
                    title: `${unassigned} unassigned requests`,
                    body: 'Active requests without an assigned volunteer.',
                    cta: 'Assign now',
                    btn: 'btn-orange',
                    navigationState: {
                      filter: 'unassigned',
                      requestIds: unassignedRequests.map((request) => request.id),
                    },
                  },
                  {
                    icon: Icons.Clock,
                    tile: 'tile-amber',
                    title: `${openIssues} open requests`,
                    body: 'Requests that are not resolved or closed.',
                    cta: 'Review now',
                    btn: 'btn-amber',
                    navigationState: {
                      filter: 'unresolved',
                      requestIds: activeRequests.map((request) => request.id),
                    },
                  },
                ].map((item) => (
                  <div key={item.title} className="ha-subcard flex items-start gap-3.5 rounded-2xl p-4">
                    <span className={`${item.tile} flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl`}>{item.icon}</span>
                    <div className="min-w-0 flex-1">
                      <h3 className="tx-head text-sm font-semibold">{item.title}</h3>
                      <p className="tx-muted mt-0.5 text-xs leading-relaxed">{item.body}</p>
                      <button
                        type="button"
                        onClick={() => navigate('/requests', { state: item.navigationState })}
                        className={`${item.btn} mt-3.5 rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-200`}
                      >
                        {item.cta}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Metrics */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {metrics.map((m) => (
                <div key={m.label} className="ha-card ha-card-lift relative flex items-center gap-4 overflow-hidden rounded-3xl p-5">
                  <div aria-hidden="true" className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${m.glow}`} />
                  <span className={`${m.tile} relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl`}>{m.icon}</span>
                  <div className="relative z-10 min-w-0">
                    <p className="tx-muted truncate text-[11px] font-medium uppercase tracking-wider">{m.label}</p>
                    <p className="tx-head mt-0.5 text-[26px] font-semibold leading-tight tracking-tight">{m.value}</p>
                    <p className={`mt-0.5 text-xs font-medium ${m.trend}`}>
                      <span className="tx-muted font-normal">{m.delta} data</span>
                    </p>
                  </div>
                </div>
              ))}
            </section>

            {/* Issues + map */}
            <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <div className="ha-card flex flex-col overflow-hidden rounded-3xl">
                <div className="flex items-center justify-between px-6 py-4">
                  <div className="flex items-center gap-2.5">
                    <h2 className="tx-head text-[15px] font-semibold">High-priority issues</h2>
                    <span className="ha-pill pill-red inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />High
                    </span>
                  </div>
                  <Link to="/requests" className={linkClass}>View all {Icons.Arrow}</Link>
                </div>

                <div className="ha-divide ha-bt flex-1">
                  {issues.length > 0 ? (
                    issues.map((issue) => (
                      <div key={issue.id} className="ha-row flex items-center gap-3 px-6 py-3.5 transition-colors duration-150">
                        <span className={`${priorityTile[issue.priority]} flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl`}>{issue.icon}</span>
                        <div className="min-w-0 flex-1">
                          <p className="tx-head text-sm font-medium leading-snug">{issue.title}</p>
                          <p className="tx-muted mt-0.5 text-xs">{issue.coordinates}</p>
                        </div>
                        <div className="hidden w-[60px] shrink-0 md:block"><PriorityTag priority={issue.priority} /></div>
                        <span className="tx-muted hidden w-[64px] shrink-0 items-center gap-1.5 whitespace-nowrap text-xs md:flex">
                          {Icons.ClockSm}{issue.time}
                        </span>
                        <div className="hidden w-[96px] shrink-0 md:block"><StatusPill status={issue.status} /></div>
                        <button
                          type="button"
                          onClick={() => navigate('/requests', {
                            state: { filter: 'request', selectedRequestId: issue.id, action: 'assign' },
                          })}
                          className="btn-ghost flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200"
                        >
                          Assign {Icons.Chevron}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('/requests')}
                          className="ha-kebab shrink-0 transition"
                          aria-label="More"
                        >
                          {Icons.More}
                        </button>
                      </div>
                    ))
                  ) : (
                    <div className="flex h-full min-h-[320px] flex-col items-center justify-center px-6 py-12 text-center">
                      <div className="tile-teal mb-4 flex h-14 w-14 items-center justify-center rounded-full shadow-lg shadow-teal-500/10">
                        {Icons.CheckLg}
                      </div>
                      <h3 className="tx-head text-sm font-semibold">No high-priority issues</h3>
                      <p className="tx-muted mt-1 max-w-xs text-xs leading-relaxed">
                        All critical and high-severity assistance requests are currently resolved.
                      </p>
                      <Link
                        to="/requests"
                        className="btn-ghost mt-5 inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-200"
                      >
                        Browse all requests {Icons.Arrow}
                      </Link>
                    </div>
                  )}
                </div>

                <div className="ha-bt tx-muted px-6 py-3.5 text-xs">
                  Showing {issues.length} of {highPriorityCount} unresolved high-priority requests
                </div>
              </div>

              <div className="ha-card ops-map flex flex-col overflow-hidden rounded-3xl">
                <div className="space-y-3 px-6 py-4">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="tx-head text-[15px] font-semibold">Live map</h2>
                    <Link to="/requests" className={linkClass}>View full map {Icons.Arrow}</Link>
                  </div>
                  <MapLayerToggles
                    layers={mapLayers}
                    onToggle={toggleMapLayer}
                    showVolunteers
                  />
                </div>
                <div className="ha-bt ha-bb relative z-0 min-h-[380px] flex-1">
                  <MapContainer center={[6.9271, 79.8612]} zoom={12} zoomControl={false} className="absolute inset-0 h-full w-full">
                    <TileLayer
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                      maxZoom={19}
                      attribution="&copy; OpenStreetMap contributors"
                    />
                    <ZoomControl position="bottomright" />
                    <FitToMarkers points={points} />
                    {mapLayers.requests && mapRequests.map((request) => (
                      <Marker
                        key={request.id}
                        position={[request.latitude, request.longitude]}
                        icon={getRequestMarkerIcon(request.severity)}
                      >
                        <Popup>
                          <div className="font-semibold">{request.title}</div>
                          <div className="ha-popup-sub">
                            {normalizePriority(request.severity)} priority · {statusLabel[normalizeStatus(request.status)]}
                          </div>
                        </Popup>
                      </Marker>
                    ))}
                    <OperationalMapOverlays
                      layers={mapLayers}
                      shelters={mapShelters}
                      serviceCentres={mapServiceCentres}
                      volunteers={mapVolunteers}
                      activeDeploymentUserIds={activeDeploymentUserIds}
                      zones={operationalZones}
                    />
                  </MapContainer>
                </div>
                {mapDataError && (
                  <p role="status" className="tx-muted ha-bt px-6 py-2 text-[11px]">{mapDataError}</p>
                )}
                <div className="tx-body flex flex-wrap items-center justify-center gap-x-7 gap-y-2 px-6 py-3.5 text-xs">
                  {[
                    ['bg-red-400', `${highPriorityCount} High-priority incidents`],
                    ['bg-amber-400', `${requests.filter((request) => normalizeStatus(request.status) === 'IN PROGRESS').length} In progress`],
                    ['bg-teal-400', `${openIssues} Open requests`],
                  ].map(([color, text]) => (
                    <span key={text} className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${color}`} /> {text}
                    </span>
                  ))}
                </div>
              </div>
            </section>

            {/* Recent reports */}
            <section className="ha-card overflow-hidden rounded-3xl">
              <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
                <div className="flex flex-wrap items-center gap-5">
                  <h2 className="tx-head text-[15px] font-semibold">Recent reports</h2>
                  <div className="ha-tabs flex gap-1 rounded-full p-1">
                    {tabs.map((tab) => (
                      <button
                        key={tab.key}
                        onClick={() => setActiveTab(tab.key)}
                        className={`ha-tab ${activeTab === tab.key ? 'ha-tab-active' : ''} flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200`}
                      >
                        {tab.label}
                        <span className="ha-tab-count rounded-full px-1.5 text-[10px]">{tab.count}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <Link to="/requests" className={linkClass}>View all {Icons.Arrow}</Link>
              </div>

              <div className="ops-scroll ha-bt overflow-x-auto">
                <table className="w-full min-w-[900px] text-left">
                  <thead>
                    <tr className="ha-thead">
                      {['Issue', 'Location', 'Category', 'Status', 'Priority', 'Reported', 'Age'].map((h) => (
                        <th key={h} className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="ha-divide">
                    {rows.map((row) => (
                      <tr key={row.id} className="ha-row transition-colors duration-150">
                        <td className="tx-head px-6 py-4 text-sm font-medium">{row.issue}</td>
                        <td className="tx-body px-6 py-4 text-sm">{row.location}</td>
                        <td className="tx-body px-6 py-4 text-sm">{row.category}</td>
                        <td className="px-6 py-4"><StatusPill status={row.status} /></td>
                        <td className="px-6 py-4"><PriorityTag priority={row.priority} /></td>
                        <td className="tx-muted px-6 py-4 text-sm">{row.reported}</td>
                        <td className="tx-muted px-6 py-4 text-sm">{row.age}</td>
                      </tr>
                    ))}
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="tx-muted px-6 py-10 text-center text-sm">No reports in this view.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}