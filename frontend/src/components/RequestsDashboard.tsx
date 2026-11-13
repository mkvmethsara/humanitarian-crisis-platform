import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import axios from 'axios';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import { Link } from 'react-router-dom';
import Sidebar from './Sidebar';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';

interface AssistanceRequest {
  id: string;
  title: string;
  crisisType: string;
  severity: number | string;
  Location?: string;
  location?: string;
  latitude: number;
  longitude: number;
  contactNumber: string | null;
  description?: string;
  volunteerId?: string | null;
  status?: number | string;
}

interface Volunteer {
  id: number;
  fullName: string;
  isAvailable: boolean;
}

type SeverityFilter = 'all' | number;
type AssignmentStatus = 'Assigned' | 'Acknowledged' | 'En Route' | 'Resolved';
type TaskTab = 'assignments' | 'available';

const mapCenter: [number, number] = [7.8731, 80.7718];

const severityLabels: Record<number, string> = {
  0: 'Low',
  1: 'Medium',
  2: 'High',
  3: 'Critical',
};

const severityValues: Record<string, number> = {
  Low: 0,
  Medium: 1,
  High: 2,
  Critical: 3,
};

const getNumericSeverity = (severity: number | string): number =>
  typeof severity === 'string' ? severityValues[severity] ?? 0 : severity;

const severityColors: Record<number, string> = {
  0: '#94a3b8',
  1: '#6aa9bc',
  2: '#f59e0b',
  3: '#ef4444',
};

const panelClass = 'rounded-xl border border-[#13283d] bg-[#0a1628]/70';
const metricValueClass = 'mt-3 font-sans text-4xl font-bold leading-none tracking-tight tabular-nums';
const metricTagClass = 'font-mono text-[9px] tracking-[0.15em] text-slate-500';
const labelClass = 'font-mono text-[10px] uppercase tracking-[0.2em] text-slate-500';

const mapStyles = `
  .requests-map .leaflet-container { background: #08111f; font-family: inherit; }
  .requests-map .leaflet-tile-pane { filter: grayscale(0.8) brightness(0.5) sepia(0.4) hue-rotate(180deg) saturate(1.5); }
  .requests-map .leaflet-control-attribution { background: rgb(5 11 23 / 75%); color: #64748b; font-size: 10px; }
  .requests-map .leaflet-control-attribution a { color: #94a3b8; }
  .requests-map .leaflet-popup-content-wrapper { background: #0b1729; color: #e2e8f0; border: 1px solid #1a3049; border-radius: 10px; box-shadow: 0 12px 32px rgb(0 0 0 / 45%); }
  .requests-map .leaflet-popup-content { margin: 10px 14px; font-size: 12px; line-height: 1.5; }
  .requests-map .leaflet-popup-tip { background: #0b1729; border: 1px solid #1a3049; }
  .requests-map .leaflet-popup-close-button { color: #64748b !important; }
`;

const parseLocation = (location: string | undefined): [number, number] | null => {
  if (!location) {
    return null;
  }

  const coordinates = location.split(',').map((coordinate) => Number(coordinate.trim()));
  if (coordinates.length !== 2 || coordinates.some((coordinate) => !Number.isFinite(coordinate))) {
    return null;
  }

  return [coordinates[0], coordinates[1]];
};

const getRequestPosition = (request: AssistanceRequest): [number, number] =>
  parseLocation(request.Location ?? request.location) ?? [request.latitude, request.longitude];

const getSeverityBadgeColor = (severity: number) => {
  switch (severity) {
    case 3: return 'bg-red-500/10 text-red-300 border-red-500/25';
    case 2: return 'bg-amber-500/10 text-amber-300 border-amber-500/25';
    case 1: return 'bg-[#6aa9bc]/10 text-[#a9cdd8] border-[#6aa9bc]/25';
    default: return 'bg-slate-500/10 text-slate-300 border-slate-500/25';
  }
};

const formatCoordinates = ([lat, lng]: [number, number]) =>
  `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lng).toFixed(4)}°${lng >= 0 ? 'E' : 'W'}`;

const formatRequestId = (id: string) => `REQ-${id}`;

export default function RequestsDashboard() {
  const { userEmail, userRole } = useAuth();
  const isFieldVolunteer = userRole.toLowerCase() === 'fieldvolunteer';
  const isCoordinator = userRole.toLowerCase() === 'coordinator';
  const token = localStorage.getItem('jwt');
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [isLoading, setIsLoading] = useState(token !== null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : 'Your session has expired. Please log in to view requests.',
  );
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [assignmentStatuses, setAssignmentStatuses] = useState<Record<string, AssignmentStatus>>({});
  const [taskTab, setTaskTab] = useState<TaskTab>('assignments');
  const [isDutyOnline, setIsDutyOnline] = useState(true);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedMission, setSelectedMission] = useState<AssistanceRequest | null>(null);
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [selectedVolunteerIds, setSelectedVolunteerIds] = useState<Record<string, string>>({});
  const [notification, setNotification] = useState<string | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);

  const fetchRequests = useCallback(async (signal?: AbortSignal) => {
    if (!token) {
      return;
    }

    try {
      const response = await axiosClient.get<AssistanceRequest[]>(
        '/assistancerequests',
        {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        },
      );
      setRequests(response.data);
    } catch (error: unknown) {
      if (axios.isCancel(error)) {
        return;
      }

      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data;
        const responseMessage =
          typeof responseData === 'string'
            ? responseData
            : responseData && typeof responseData === 'object' && 'message' in responseData
              ? String(responseData.message)
              : null;
        setErrorMessage(responseMessage || 'Unable to load assistance requests. Please try again.');
      } else {
        setErrorMessage('Unable to load assistance requests. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchRequests(controller.signal);
    return () => controller.abort();
  }, [fetchRequests]);

  useEffect(() => {
    if (!isCoordinator || !token) {
      return;
    }

    const fetchVolunteers = async () => {
      try {
        const response = await axiosClient.get<Volunteer[]>('/volunteers');
        setVolunteers(response.data.filter((volunteer) => volunteer.isAvailable));
      } catch (error: unknown) {
        console.error('Unable to load volunteers:', error);
        setErrorMessage('Unable to load volunteers for dispatch. Please try again.');
      }
    };

    void fetchVolunteers();
  }, [isCoordinator, token]);

  const handleDispatch = async (requestId: string, volunteerId: string) => {
    if (!volunteerId) {
      setNotification('Select a volunteer before dispatching.');
      return;
    }

    try {
      const response = await axiosClient.put(`/coordinator/requests/${requestId}/dispatch`, { volunteerId });
      if (response.status !== 200) {
        throw new Error('Dispatch request did not succeed.');
      }
      setRequests((currentRequests) =>
        currentRequests.map((request) =>
          request.id === requestId
            ? { ...request, volunteerId, status: 'Assigned' }
            : request,
        ),
      );
      setNotification('Volunteer dispatched successfully. Request marked as Assigned.');
      setSelectedVolunteerIds((currentSelections) => {
        const nextSelections = { ...currentSelections };
        delete nextSelections[requestId];
        return nextSelections;
      });
    } catch (error: unknown) {
      console.error('Unable to dispatch volunteer:', error);
      setNotification('Unable to dispatch volunteer. Please try again.');
    }
  };

  const handleOverrideSeverity = async (id: string, newSeverity: string) => {
    if (!token) {
      setErrorMessage('Your session has expired. Please log in to override severity.');
      return;
    }

    try {
      await axiosClient.put(`/assistancerequests/${id}/override-severity`, newSeverity, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      const severity = severityValues[newSeverity];
      setRequests((currentRequests) =>
        currentRequests.map((request) => (request.id === id ? { ...request, severity } : request)),
      );
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data;
        const responseMessage =
          typeof responseData === 'string'
            ? responseData
            : responseData && typeof responseData === 'object' && 'message' in responseData
              ? String(responseData.message)
              : null;
        setErrorMessage(responseMessage || 'Unable to override request severity. Please try again.');
      } else {
        setErrorMessage('Unable to override request severity. Please try again.');
      }
    }
  };

  const criticalRequestsCount = requests.filter((request) => getNumericSeverity(request.severity) === 3).length;

  const severityCounts = useMemo(
    () =>
      [3, 2, 1, 0].map((severity) => ({
        severity,
        count: requests.filter((request) => getNumericSeverity(request.severity) === severity).length,
      })),
    [requests],
  );

  const priorityQueue = useMemo(
    () => [...requests].sort((a, b) => getNumericSeverity(b.severity) - getNumericSeverity(a.severity) || a.id.localeCompare(b.id)).slice(0, 6),
    [requests],
  );

  const filteredRequests =
    severityFilter === 'all' ? requests : requests.filter((request) => getNumericSeverity(request.severity) === severityFilter);

  const isAssignedTask = (request: AssistanceRequest) =>
    Boolean(request.volunteerId) ||
    request.status === 'Assigned' ||
    request.status === 'Resolved' ||
    request.status === 2 ||
    request.status === 3 ||
    Boolean(assignmentStatuses[request.id] && assignmentStatuses[request.id] !== 'Assigned');

  const displayedRequests = isFieldVolunteer
    ? filteredRequests.filter((request) => taskTab === 'assignments' ? isAssignedTask(request) : !isAssignedTask(request))
    : filteredRequests;

  const selectedRequest = requests.find((request) => request.id === selectedRequestId) ?? null;

  const focusRequest = (request: AssistanceRequest) => {
    setSelectedRequestId(request.id);
    map?.flyTo(getRequestPosition(request), Math.max(map.getZoom(), 11), { duration: 0.8 });
  };

  const resetMapView = () => {
    setSelectedRequestId(null);
    map?.flyTo(mapCenter, 7, { duration: 0.8 });
  };

  const handleStatusChange = async (requestId: string, status: AssignmentStatus) => {
    try {
      const response = await axiosClient.put(`/Requests/${requestId}/status`, status);
      if (response.status !== 200) {
        throw new Error(`Status update returned HTTP ${response.status}.`);
      }

      setAssignmentStatuses((currentStatuses) => ({
        ...currentStatuses,
        [requestId]: status,
      }));

      await fetchRequests();
    } catch (error: unknown) {
      console.error(`Unable to update request ${requestId} status to ${status}:`, error);
      setErrorMessage('Unable to update the mission status. Please try again.');
    }
  };

  const getMarkerIcon = (severityNumber: number | string) => {
    const severityLabel = severityLabels[severityNumber as number] ?? severityNumber;
    let outerClasses = 'border-slate-500/80';
    let coreClasses = 'bg-slate-500 shadow-[0_0_6px_#64748b]';

    switch (severityLabel) {
      case 'Critical':
        outerClasses = 'border-red-500/80';
        coreClasses = 'bg-red-500 shadow-[0_0_6px_#ef4444] animate-pulse';
        break;
      case 'High':
        outerClasses = 'border-amber-500/80';
        coreClasses = 'bg-amber-500 shadow-[0_0_6px_#f59e0b]';
        break;
      case 'Medium':
        outerClasses = 'border-cyan-500/80';
        coreClasses = 'bg-cyan-500 shadow-[0_0_6px_#06b6d4]';
        break;
    }

    return L.divIcon({
      className: 'bg-transparent border-none',
      iconSize: [16, 16],
      iconAnchor: [8, 8],
      html: `<div class="relative flex h-4 w-4 items-center justify-center">
           <span class="absolute inline-flex h-full w-full rounded-full border border-solid ${outerClasses}"></span>
           <span class="relative inline-flex h-1.5 w-1.5 rounded-full ${coreClasses}"></span>
         </div>`,
    });
  };

  return (
    <div className="flex h-screen overflow-hidden bg-[#050b17] font-sans text-slate-200">
      <style>{mapStyles}</style>
      <Sidebar activeTab="requests" criticalRequestsCount={criticalRequestsCount} />

      <main className="relative flex flex-1 flex-col overflow-hidden bg-[#050b17]">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]" aria-hidden="true"></div>
        <header className="flex h-16 flex-shrink-0 items-center justify-between border-b border-[#111f33] px-6">
          <nav aria-label="Breadcrumb" className="font-mono text-[11px] uppercase tracking-[0.25em]">
            <span className="text-slate-500">Human Aid</span>
            <span className="mx-3 text-slate-600">/</span>
            <span className="font-semibold text-cyan-400">{isFieldVolunteer ? 'Active Field Missions' : 'Assistance Requests'}</span>
          </nav>
          <div className="flex items-center gap-4">
            <div className="flex items-center rounded-md border border-[#163046] bg-[#0a1628]/70 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.15em]">
              <span className="relative mr-2 flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-50"></span>
                <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-400"></span>
              </span>
              <span className="font-semibold text-cyan-300">System connected</span>
              <span className="ml-3 border-l border-[#1a3049] pl-3 text-slate-500">Prototype</span>
            </div>
            <div className="flex items-center gap-3 border-l border-[#111f33] pl-4">
              <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#1a3049] bg-[#0c1b30] font-mono text-xs font-bold text-cyan-300">
                {userEmail.slice(0, 2).toUpperCase() || 'U'}
              </div>
              <div className="hidden md:block">
                <div className="text-sm font-semibold text-slate-100">{userEmail || 'User'}</div>
                <div className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500">{userRole || 'User'}</div>
              </div>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-auto scroll-smooth p-6 lg:p-8">
          <div className="mx-auto max-w-7xl space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-500/80">{'// Theater: Western Province'}</p>
                <h1 className="mt-2 text-2xl font-medium text-slate-50">
                  {isFieldVolunteer ? 'Active Field Missions' : 'Assistance Requests'}
                </h1>
                <p className="mt-1 text-sm text-slate-400">
                  {isFieldVolunteer
                    ? 'Coordinate and update your assigned field missions.'
                    : 'Review incoming requests, adjust severity, and view reported locations.'}
                </p>
              </div>
              {isFieldVolunteer ? (
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <Link
                    to="/"
                    className="rounded-md border border-cyan-500/50 bg-cyan-400/10 px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.15em] text-cyan-300 transition-colors hover:bg-cyan-400/20"
                  >
                    Report Field Incident
                  </Link>
                  <label className="flex cursor-pointer items-center gap-3 rounded-md border border-[#163046] bg-[#0a1628]/70 px-3 py-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">Duty Status</span>
                    <span className={`font-mono text-[10px] uppercase tracking-[0.15em] ${isDutyOnline ? 'text-emerald-300' : 'text-slate-500'}`}>
                      {isDutyOnline ? 'Online' : 'Offline'}
                    </span>
                    <input
                      type="checkbox"
                      checked={isDutyOnline}
                      onChange={(event) => setIsDutyOnline(event.target.checked)}
                      className="peer sr-only"
                      aria-label="Toggle duty status"
                    />
                    <span
                      aria-hidden="true"
                      className={`relative h-5 w-9 rounded-full transition-colors ${isDutyOnline ? 'bg-emerald-500/70' : 'bg-slate-700'} after:absolute after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-transform ${isDutyOnline ? 'after:translate-x-4' : 'after:translate-x-0.5'}`}
                    ></span>
                  </label>
                </div>
              ) : criticalRequestsCount > 0 ? (
                <div className="flex items-center gap-2 rounded-md border border-red-500/25 bg-red-500/5 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.2em] text-red-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true"></span>
                  {criticalRequestsCount} critical incidents active
                </div>
              ) : null}
            </div>

            {isLoading && (
              <div role="status" className={`${panelClass} flex items-center gap-3 p-4 text-sm text-slate-300`}>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-400/30 border-t-cyan-400" aria-hidden="true"></span>
                Loading assistance requests...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-xl border border-red-500/25 bg-red-500/5 p-4 text-sm text-red-300">
                {errorMessage}
              </div>
            )}
            {isCoordinator && notification && (
              <div role="status" className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 text-sm text-emerald-300">
                {notification}
              </div>
            )}

            {!isFieldVolunteer && !isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className={`${panelClass} p-5`}>
                  <div className="flex items-start justify-between">
                    <p className="text-xs font-medium uppercase tracking-wider text-slate-300">Total requests</p>
                    <span className={metricTagClass}>REQ-ALL</span>
                  </div>
                  <p className={`${metricValueClass} text-slate-50`}>{String(requests.length).padStart(2, '0')}</p>
                  <div className="mt-4 flex h-1 overflow-hidden rounded-full bg-[#13283d]" aria-hidden="true">
                    {severityCounts.map(({ severity, count }) =>
                      count > 0 ? (
                        <span
                          key={severity}
                          style={{ width: `${(count / requests.length) * 100}%`, backgroundColor: severityColors[severity] }}
                        ></span>
                      ) : null,
                    )}
                  </div>
                  <div className="mt-2 flex justify-between font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500">
                    {severityCounts.map(({ severity, count }) => (
                      <span key={severity}>
                        <span style={{ color: severityColors[severity] }}>{severityLabels[severity].charAt(0)}</span> {count}
                      </span>
                    ))}
                  </div>
                </div>
                <div className={`${panelClass} p-5`}>
                  <div className="flex items-start justify-between">
                    <p className="text-xs font-medium uppercase tracking-wider text-slate-300">Critical requests</p>
                    <span className={metricTagClass}>SEV-3</span>
                  </div>
                  <p className={`${metricValueClass} ${criticalRequestsCount > 0 ? 'text-red-300' : 'text-slate-50'}`}>
                    {String(criticalRequestsCount).padStart(2, '0')}
                  </p>
                  <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.15em] text-slate-500">
                    {criticalRequestsCount > 0 ? 'Immediate dispatch required' : 'No critical requests'}
                  </p>
                </div>
                <div className={`${panelClass} p-5`}>
                  <div className="flex items-start justify-between">
                    <p className="text-xs font-medium uppercase tracking-wider text-slate-300">Requests on map</p>
                    <span className={metricTagClass}>GEO-TRK</span>
                  </div>
                  <p className={`${metricValueClass} text-slate-50`}>{String(requests.length).padStart(2, '0')}</p>
                  <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.15em] text-slate-500">
                    <span className="text-amber-300/90">{severityCounts[1].count}</span> high
                    <span className="mx-2 text-slate-600">·</span>
                    <span className="text-[#a9cdd8]">{severityCounts[2].count + severityCounts[3].count}</span> stable
                  </p>
                </div>
              </div>
            )}

            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
                {!isFieldVolunteer && (
                <section aria-labelledby="map-heading" className={`${panelClass} overflow-hidden`}>
                  <div className="flex items-start justify-between border-b border-[#13283d] px-5 py-4">
                    <div>
                      <h2 id="map-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-100">Live Request Map</h2>
                      <p className="mt-1 font-mono text-[11px] text-slate-500">Severity-coded geographic view of reported needs</p>
                    </div>
                    <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true"></span>
                      Live
                    </span>
                  </div>

                  <div className="requests-map relative h-[540px]">
                    <MapContainer
                      ref={setMap}
                      center={mapCenter}
                      zoom={7}
                      zoomControl={false}
                      className="h-full w-full"
                    >
                      <TileLayer
                        attribution="Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors"
                        url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                        maxZoom={16}
                      />
                      <TileLayer
                        url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
                        maxZoom={16}
                      />
                      {requests.map((request) => (
                        <Marker
                          icon={getMarkerIcon(request.severity)}
                          key={request.id}
                          position={[request.latitude, request.longitude]}
                          eventHandlers={{ click: () => setSelectedRequestId(request.id) }}
                        >
                          <Popup>
                            <strong>{request.title}</strong>
                            <br />
                            {severityLabels[getNumericSeverity(request.severity)] ?? request.severity} severity
                          </Popup>
                        </Marker>
                      ))}
                    </MapContainer>

                    <div className="pointer-events-none absolute inset-0 z-[500] p-4">
                      <div className="pointer-events-auto absolute left-4 top-4 w-40 rounded-lg border border-[#1a3049] bg-[#08111f]/85 p-3 backdrop-blur-sm">
                        <p className={labelClass}>Severity level</p>
                        <ul className="mt-2.5 space-y-2">
                          {Object.entries(severityLabels).reverse().map(([severity, label]) => (
                            <li key={severity} className="flex items-center justify-between text-xs text-slate-300">
                              <span className="flex items-center gap-2">
                                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: severityColors[Number(severity)] }}></span>
                                {label}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                {severityCounts.find((entry) => entry.severity === Number(severity))?.count ?? 0}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="pointer-events-auto absolute right-4 top-4 flex flex-col gap-2">
                        <MapControlButton label="Zoom in" onClick={() => map?.zoomIn()}>
                          <path d="M12 5v14M5 12h14" />
                        </MapControlButton>
                        <MapControlButton label="Zoom out" onClick={() => map?.zoomOut()}>
                          <path d="M5 12h14" />
                        </MapControlButton>
                        <MapControlButton label="Reset map view" onClick={resetMapView}>
                          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                          <path d="M3 3v5h5" />
                        </MapControlButton>
                      </div>

                      {selectedRequest && (
                        <div className="pointer-events-auto absolute bottom-8 left-4 w-72 rounded-lg border border-[#1a3049] bg-[#08111f]/90 p-4 backdrop-blur-sm">
                          <div className="flex items-start justify-between gap-3">
                            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-400">
                              {formatRequestId(selectedRequest.id)}
                            </p>
                            <button
                              type="button"
                              onClick={() => setSelectedRequestId(null)}
                              className="-mr-1 -mt-1 rounded p-1 text-slate-500 transition-colors hover:bg-white/5 hover:text-slate-300"
                              aria-label="Close request details"
                            >
                              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                <path d="M18 6 6 18M6 6l12 12" />
                              </svg>
                            </button>
                          </div>
                          <p className="mt-1.5 text-sm font-semibold text-slate-100">{selectedRequest.title}</p>
                          <dl className="mt-3 space-y-1.5 text-xs">
                            <DetailRow label="Type" value={selectedRequest.crisisType} />
                            <DetailRow
                              label="Severity"
                              value={severityLabels[getNumericSeverity(selectedRequest.severity)] ?? String(selectedRequest.severity)}
                              color={severityColors[getNumericSeverity(selectedRequest.severity)]}
                            />
                            <DetailRow label="Contact" value={selectedRequest.contactNumber || 'Not provided'} />
                            <DetailRow label="Position" value={formatCoordinates(getRequestPosition(selectedRequest))} mono />
                          </dl>
                        </div>
                      )}
                    </div>
                  </div>
                </section>
                )}

                {!isFieldVolunteer && (
                  <section aria-labelledby="queue-heading" className={`${panelClass} flex flex-col overflow-hidden`}>
                    <div className="border-b border-[#13283d] px-5 py-4">
                      <h2 id="queue-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-100">Priority Queue</h2>
                      <p className="mt-1 font-mono text-[11px] text-slate-500">Highest severity first</p>
                    </div>
                    <ul className="flex-1 divide-y divide-[#102236]">
                      {priorityQueue.map((request) => {
                        const isSelected = request.id === selectedRequestId;
                        return (
                          <li key={request.id}>
                            <button
                              type="button"
                              onClick={() => focusRequest(request)}
                              aria-pressed={isSelected}
                              className={`flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors ${
                                isSelected ? 'bg-cyan-400/[0.06]' : 'hover:bg-white/[0.02]'
                              }`}
                            >
                              <span
                                className="h-8 w-1 flex-shrink-0 rounded-full"
                                style={{ backgroundColor: severityColors[getNumericSeverity(request.severity)] ?? severityColors[0] }}
                                aria-hidden="true"
                              ></span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-slate-200">{request.title}</span>
                                <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">
                                  {formatRequestId(request.id)} · {request.crisisType}
                                </span>
                              </span>
                              <SeverityBadge severity={request.severity} />
                            </button>
                          </li>
                        );
                      })}
                      {priorityQueue.length === 0 && <li className="px-5 py-4 text-sm text-slate-500">No requests in queue.</li>}
                    </ul>
                  </section>
                )}
              </div>
            )}

            {!isLoading && !errorMessage && (
              <section id="requests-table" aria-labelledby="table-heading" className={`${panelClass} overflow-hidden`}>
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#13283d] px-5 py-4">
                  <div>
                    <h2 id="table-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-100">
                      {isFieldVolunteer ? (taskTab === 'assignments' ? 'My Assignments' : 'Available Tasks') : 'Assistance Requests'}
                    </h2>
                    <p className="mt-1 font-mono text-[11px] text-slate-500">
                      {isFieldVolunteer
                        ? taskTab === 'assignments'
                          ? 'Track and update your assigned field missions.'
                          : 'Review tasks available for field response.'
                        : 'Review incoming requests and adjust their severity'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-3">
                    {isFieldVolunteer && (
                      <div role="tablist" aria-label="Task views" className="flex gap-1 rounded-lg border border-[#13283d] bg-[#08111f] p-1">
                        {([
                          ['assignments', 'My Assignments'],
                          ['available', 'Available Tasks'],
                        ] as const).map(([tab, label]) => {
                          const isActive = taskTab === tab;
                          return (
                            <button
                              key={tab}
                              type="button"
                              role="tab"
                              aria-selected={isActive}
                              onClick={() => setTaskTab(tab)}
                              className={`rounded-md px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors ${
                                isActive ? 'bg-[#13283d] text-cyan-300' : 'text-slate-500 hover:text-slate-300'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div role="group" aria-label="Filter by severity" className="flex flex-wrap gap-1 rounded-lg border border-[#13283d] bg-[#08111f] p-1">
                      {(['all', 3, 2, 1, 0] as SeverityFilter[]).map((filter) => {
                        const isActive = severityFilter === filter;
                        return (
                          <button
                            key={filter}
                            type="button"
                            onClick={() => setSeverityFilter(filter)}
                            aria-pressed={isActive}
                            className={`rounded-md px-3 py-1 font-mono text-[10px] uppercase tracking-[0.15em] transition-colors ${
                              isActive ? 'bg-[#13283d] text-slate-100' : 'text-slate-500 hover:text-slate-300'
                            }`}
                          >
                            {filter === 'all' ? 'All' : severityLabels[filter]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#13283d] bg-[#08111f]/60">
                      <tr>
                        <th scope="col" className={`px-5 py-3 font-medium ${labelClass}`}>Request</th>
                        <th scope="col" className={`px-5 py-3 font-medium ${labelClass}`}>Severity</th>
                        <th scope="col" className={`px-5 py-3 font-medium ${labelClass}`}>Location</th>
                        <th scope="col" className={`px-5 py-3 font-medium ${labelClass}`}>Contact</th>
                        <th scope="col" className={`px-5 py-3 font-medium ${labelClass}`}>
                          {isFieldVolunteer ? 'Status' : 'Override'}
                        </th>
                        {isFieldVolunteer && (
                          <th scope="col" className={`px-5 py-3 font-medium ${labelClass}`}>Actions</th>
                        )}
                        {isCoordinator && (
                          <th scope="col" className={`px-5 py-3 font-medium ${labelClass}`}>Dispatch</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#102236]">
                      {displayedRequests.map((request) => {
                        const isSelected = request.id === selectedRequestId;
                        return (
                          <tr
                            key={request.id}
                            className={`transition-colors ${isSelected ? 'bg-cyan-400/[0.05]' : 'hover:bg-white/[0.02]'}`}
                          >
                            <td className="px-5 py-3.5">
                              <button
                                type="button"
                                onClick={() => focusRequest(request)}
                                className="group text-left"
                              >
                                <span className="block font-medium text-slate-100 group-hover:text-cyan-300">{request.title}</span>
                                <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">
                                  {formatRequestId(request.id)} · {request.crisisType}
                                </span>
                              </button>
                            </td>
                            <td className="px-5 py-3.5">
                              <SeverityBadge severity={request.severity} />
                            </td>
                            <td className="whitespace-nowrap px-5 py-3.5 font-mono text-xs text-slate-400">
                              {formatCoordinates(getRequestPosition(request))}
                            </td>
                            <td className="whitespace-nowrap px-5 py-3.5 text-slate-300">
                              {request.contactNumber ? (
                                <a href={`tel:${request.contactNumber}`} className="font-mono text-xs hover:text-cyan-300">
                                  {request.contactNumber}
                                </a>
                              ) : (
                                <span className="text-xs text-slate-500">Not provided</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5">
                              {isFieldVolunteer ? (
                                <>
                                  <label className="sr-only" htmlFor={`status-${request.id}`}>Status for {request.title}</label>
                                  <div className="flex items-center gap-2">
                                    <select
                                      id={`status-${request.id}`}
                                      value={assignmentStatuses[request.id] ?? 'Assigned'}
                                      onChange={(event) =>
                                        setAssignmentStatuses((currentStatuses) => ({
                                          ...currentStatuses,
                                          [request.id]: event.target.value as AssignmentStatus,
                                        }))
                                      }
                                      className="rounded-md border border-[#1a3049] bg-[#08111f] px-2.5 py-1.5 text-xs text-slate-200 transition-colors hover:border-[#24405e] focus:border-cyan-500/50 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
                                    >
                                      <option value="Assigned">Assigned</option>
                                      <option value="Acknowledged">Acknowledged</option>
                                      <option value="En Route">En Route</option>
                                      <option value="Resolved">Resolved</option>
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedMission(request);
                                        setIsOpen(true);
                                      }}
                                      className="rounded-md border border-[#1a3049] px-2.5 py-1.5 text-xs text-cyan-300 transition-colors hover:border-cyan-500/50 hover:bg-cyan-400/5"
                                    >
                                      Details
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <label className="sr-only" htmlFor={`severity-${request.id}`}>Override severity for {request.title}</label>
                                  <select
                                    id={`severity-${request.id}`}
                                    value={severityLabels[getNumericSeverity(request.severity)] ?? ''}
                                    onChange={(event) => void handleOverrideSeverity(request.id, event.target.value)}
                                    className="rounded-md border border-[#1a3049] bg-[#08111f] px-2.5 py-1.5 text-xs text-slate-200 transition-colors hover:border-[#24405e] focus:border-cyan-500/50 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
                                  >
                                    {Object.keys(severityValues).map((severity) => <option key={severity} value={severity}>{severity}</option>)}
                                  </select>
                                </>
                              )}
                            </td>
                            {isFieldVolunteer && (
                              <td className="px-5 py-3.5">
                                <div className="flex flex-wrap gap-1.5">
                                  {([
                                    ['Acknowledged', 'Acknowledge'],
                                    ['En Route', 'En Route'],
                                    ['Resolved', 'Resolved'],
                                  ] as const).map(([status, label]) => {
                                    const isActive = assignmentStatuses[request.id] === status;
                                    return (
                                      <button
                                        key={status}
                                        type="button"
                                        onClick={() => void handleStatusChange(request.id, status)}
                                        aria-pressed={isActive}
                                        className={`rounded-md border px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] transition-colors ${
                                          isActive
                                            ? status === 'Resolved'
                                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                                              : 'border-cyan-500/50 bg-cyan-400/10 text-cyan-300'
                                            : 'border-[#1a3049] text-slate-500 hover:border-cyan-500/40 hover:text-cyan-300'
                                        }`}
                                      >
                                        {label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </td>
                            )}
                            {isCoordinator && (
                              <td className="px-5 py-3.5">
                                {request.volunteerId || request.status === 'Assigned' || request.status === 2 ? (
                                  <span className="font-mono text-xs text-emerald-300">Assigned</span>
                                ) : (
                                  <div className="flex items-center gap-2">
                                    <label className="sr-only" htmlFor={`volunteer-${request.id}`}>
                                      Select volunteer for {request.title}
                                    </label>
                                    <select
                                      id={`volunteer-${request.id}`}
                                      value={selectedVolunteerIds[request.id] ?? ''}
                                      onChange={(event) =>
                                        setSelectedVolunteerIds((currentSelections) => ({
                                          ...currentSelections,
                                          [request.id]: event.target.value,
                                        }))
                                      }
                                      className="max-w-40 rounded-md border border-[#1a3049] bg-[#08111f] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500/50 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
                                    >
                                      <option value="">Select volunteer</option>
                                      {volunteers.map((volunteer) => (
                                        <option key={volunteer.id} value={String(volunteer.id)}>
                                          {volunteer.fullName}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={!selectedVolunteerIds[request.id]}
                                      onClick={() => void handleDispatch(request.id, selectedVolunteerIds[request.id] ?? '')}
                                      className="rounded-md border border-cyan-500/40 bg-cyan-400/10 px-2.5 py-1.5 text-xs text-cyan-300 transition-colors hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                      Dispatch
                                    </button>
                                  </div>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {displayedRequests.length === 0 && (
                    <p className="p-5 text-sm text-slate-500">
                      {requests.length === 0
                        ? 'No assistance requests found.'
                        : isFieldVolunteer && taskTab === 'available'
                          ? 'No available tasks match this severity.'
                          : isFieldVolunteer
                            ? 'No assignments match this severity.'
                            : 'No requests match this severity.'}
                    </p>
                  )}
                </div>
              </section>
            )}
            {isFieldVolunteer && isOpen && selectedMission && (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/75 p-6 backdrop-blur-sm">
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="mission-details-heading"
                  className={`${panelClass} w-full max-w-lg p-6 shadow-2xl`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className={labelClass}>Mission details</p>
                      <h2 id="mission-details-heading" className="mt-2 text-lg font-semibold text-slate-100">
                        {selectedMission.title}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        setSelectedMission(null);
                      }}
                      className="rounded p-1 text-slate-500 transition-colors hover:bg-white/5 hover:text-slate-300"
                      aria-label="Close mission details"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                  <dl className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <DetailRow label="Request ID" value={formatRequestId(selectedMission.id)} mono />
                    <DetailRow
                      label="Severity"
                      value={severityLabels[getNumericSeverity(selectedMission.severity)] ?? String(selectedMission.severity)}
                      color={severityColors[getNumericSeverity(selectedMission.severity)]}
                    />
                    <DetailRow label="Latitude" value={getRequestPosition(selectedMission)[0].toFixed(6)} mono />
                    <DetailRow label="Longitude" value={getRequestPosition(selectedMission)[1].toFixed(6)} mono />
                    <DetailRow label="Caller / victim contact" value={selectedMission.contactNumber || 'Not provided'} mono />
                  </dl>
                  <div className="mt-5">
                    <label htmlFor="mission-notes" className={labelClass}>Mission Notes</label>
                    <textarea
                      id="mission-notes"
                      readOnly
                      value={selectedMission.description || 'No emergency context provided.'}
                      rows={4}
                      className="mt-2 w-full resize-none rounded-md border border-[#1a3049] bg-[#08111f] p-3 text-sm leading-relaxed text-slate-300 focus:border-cyan-500/50 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
                    />
                  </div>
                  <div className="mt-6 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        setSelectedMission(null);
                      }}
                      className="rounded-md border border-cyan-500/40 bg-cyan-400/10 px-4 py-2 text-xs font-medium uppercase tracking-[0.15em] text-cyan-300 transition-colors hover:bg-cyan-400/20"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <footer className="flex h-9 flex-shrink-0 items-center justify-between border-t border-[#111f33] px-6 font-mono text-[9px] uppercase tracking-[0.2em] text-slate-600">
          <span>Data source: Assistance requests API</span>
          <span className="flex items-center gap-2">
            Realtime feed
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" aria-hidden="true"></span>
            <span className="text-cyan-400">On</span>
          </span>
        </footer>
      </main>
    </div>
  );
}

function SeverityBadge({ severity }: { severity: number | string }) {
  const numericSeverity = typeof severity === 'string' ? severityValues[severity] : severity;

  return (
    <span className={`inline-flex flex-shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${getSeverityBadgeColor(numericSeverity)}`}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: severityColors[numericSeverity] ?? severityColors[0] }} aria-hidden="true"></span>
      {severityLabels[numericSeverity] ?? severity}
    </span>
  );
}

function MapControlButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1a3049] bg-[#08111f]/85 text-slate-300 backdrop-blur-sm transition-colors hover:bg-[#0f1f35] hover:text-slate-100"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}

function DetailRow({ label, value, color, mono }: { label: string; value: string; color?: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className={`truncate text-right ${mono ? 'font-mono text-[11px]' : ''} text-slate-200`} style={color ? { color } : undefined}>
        {value}
      </dd>
    </div>
  );
}
