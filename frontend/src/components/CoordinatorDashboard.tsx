import { useEffect, useState, type ReactNode } from 'react';
import axios from 'axios';
import L from 'leaflet';
import { MapContainer, Marker, TileLayer } from 'react-leaflet';
import { useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';
import { useSignalR } from '../hooks/useSignalR';
import { useAuth } from '../context/AuthContext';

interface AssistanceRequest {
  id: number;
  title: string;
  description: string;
  severity: number;
  crisisType: string;
  latitude: number;
  longitude: number;
  contactNumber?: string;
  status: number | string;
  volunteerId?: string | null;
}

interface Volunteer {
  id: string;
  fullName: string;
  contactNumber: string;
  isAvailable: boolean;
}

type AlertLevel = 'critical' | 'warning' | 'stable';

const CRITICAL_PATTERN = /critical|severe|sos|evacuat|collapse|fail|casualt|trapped/i;
const WARNING_PATTERN = /warn|rising|delay|blocked|low|shortage|moderate|degraded/i;

function classifyAlert(message: string): AlertLevel {
  if (CRITICAL_PATTERN.test(message)) return 'critical';
  if (WARNING_PATTERN.test(message)) return 'warning';
  return 'stable';
}

const ALERT_STYLES: Record<
  AlertLevel,
  { label: string; dot: string; text: string; row: string }
> = {
  critical: {
    label: 'CRIT',
    dot: 'bg-red-500 shadow-[0_0_10px_2px_rgba(239,68,68,0.8)]',
    text: 'text-red-400',
    row: 'border-red-500/30 bg-red-500/[0.06]',
  },
  warning: {
    label: 'WARN',
    dot: 'bg-amber-400 shadow-[0_0_10px_2px_rgba(251,191,36,0.6)]',
    text: 'text-amber-300',
    row: 'border-amber-400/25 bg-amber-400/[0.05]',
  },
  stable: {
    label: 'INFO',
    dot: 'bg-cyan-400 shadow-[0_0_10px_2px_rgba(34,211,238,0.6)]',
    text: 'text-cyan-300',
    row: 'border-cyan-400/20 bg-cyan-400/[0.04]',
  },
};

const MAP_HOTSPOTS: [number, number][] = [
  [6.9271, 79.8612],
  [6.9147, 79.8737],
  [6.8941, 79.9022],
  [6.8518, 79.8656],
  [6.773, 79.882],
];

const MAP_WATCHPOINTS: [number, number][] = [
  [6.9894, 79.8919],
  [6.8751, 79.8612],
  [6.9368, 79.9653],
];

const getTacticalIcon = (type: 'critical' | 'warning') =>
  L.divIcon({
    className: 'coordinator-tactical-marker',
    html:
      type === 'critical'
        ? '<span class="coordinator-hotspot"><span class="coordinator-hotspot-halo"></span><span class="coordinator-hotspot-pulse"></span><span class="coordinator-hotspot-dot"></span></span>'
        : '<span class="coordinator-watchpoint">!</span>',
    iconSize: type === 'critical' ? [12, 12] : [16, 16],
    iconAnchor: type === 'critical' ? [6, 6] : [8, 8],
  });

export default function CoordinatorDashboard() {
  const { userEmail, userRole } = useAuth();
  const token = localStorage.getItem('jwt');
  const navigate = useNavigate();
  const connection = useSignalR();
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [alerts, setAlerts] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(token !== null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : 'Your session has expired. Please log in to view requests.',
  );

  const [selectedRequest, setSelectedRequest] = useState<AssistanceRequest | null>(null);
  const [selectedVolunteerId, setSelectedVolunteerId] = useState<string>('');
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatchSuccess, setDispatchSuccess] = useState<string | null>(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    if (!token) {
      return () => controller.abort();
    }

    const fetchData = async () => {
      try {
        const [requestsRes, volunteersRes] = await Promise.all([
          axios.get<AssistanceRequest[]>('http://localhost:5129/api/assistancerequests', {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }),
          axios.get<Volunteer[]>('http://localhost:5129/api/volunteers', {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }).catch(() => ({ data: [] as Volunteer[] })),
        ]);

        setRequests(requestsRes.data);
        setVolunteers(volunteersRes.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }

        setErrorMessage('Unable to load assistance requests. Please try again.');
      } finally {
        setIsLoading(false);
      }
    };

    void fetchData();
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (!connection) {
      return;
    }

    connection.on('ReceiveEmergencyUpdate', (message: string) => {
      console.log('Live Update:', message);
      setAlerts((currentAlerts) => [...currentAlerts, message]);
    });

    return () => {
      connection.off('ReceiveEmergencyUpdate');
    };
  }, [connection]);

  const handleOpenDispatchModal = (request: AssistanceRequest) => {
    setSelectedRequest(request);
    setSelectedVolunteerId(request.volunteerId || '');
    setDispatchError(null);
    setDispatchSuccess(null);
  };

  const handleCloseDispatchModal = () => {
    setSelectedRequest(null);
    setSelectedVolunteerId('');
    setDispatchError(null);
    setDispatchSuccess(null);
  };

  const handleDispatch = async () => {
    if (!selectedRequest || !selectedVolunteerId) {
      setDispatchError('Please select or enter a volunteer ID.');
      return;
    }

    setIsDispatching(true);
    setDispatchError(null);
    setDispatchSuccess(null);

    try {
      await axios.put(
        `http://localhost:5129/api/assistancerequests/${selectedRequest.id}/dispatch`,
        { volunteerId: selectedVolunteerId },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      setRequests((prev) =>
        prev.map((req) =>
          req.id === selectedRequest.id
            ? { ...req, volunteerId: selectedVolunteerId }
            : req
        )
      );

      setDispatchSuccess('Volunteer dispatched successfully!');
      setTimeout(() => {
        handleCloseDispatchModal();
      }, 1500);
    } catch (error: unknown) {
      setDispatchError('Failed to dispatch volunteer. Please try again.');
    } finally {
      setIsDispatching(false);
    }
  };

  const criticalRequestsCount = requests.filter((request) => request.severity === 3).length;
  const warningRequestsCount = requests.filter((request) => request.severity === 2).length;
  const stableRequestsCount = requests.length - criticalRequestsCount - warningRequestsCount;
  const hasCritical = criticalRequestsCount > 0;

  return (
    <div className="relative flex h-screen overflow-hidden bg-slate-950 font-sans text-slate-200">
      <style>{`
        .coordinator-map .leaflet-container {
          background: #08111f;
          font-family: inherit;
        }
        .coordinator-map .leaflet-tile-pane {
          filter: grayscale(0.8) brightness(0.5) sepia(0.4) hue-rotate(180deg) saturate(1.5);
        }
        .coordinator-map .leaflet-control-attribution {
          background: rgb(5 11 23 / 75%);
          color: #64748b;
          font-size: 10px;
        }
        .coordinator-map .leaflet-control-attribution a {
          color: #94a3b8;
        }
        .coordinator-tactical-marker {
          background: transparent;
          border: 0;
        }
        .coordinator-hotspot {
          position: relative;
          display: block;
          width: 12px;
          height: 12px;
        }
        .coordinator-hotspot-halo {
          position: absolute;
          inset: -12px;
          border-radius: 9999px;
          background: rgb(239 68 68 / 20%);
          filter: blur(6px);
        }
        .coordinator-hotspot-pulse {
          position: absolute;
          inset: -8px;
          border: 1px solid rgb(239 68 68 / 60%);
          border-radius: 9999px;
          animation: coordinator-hotspot-pulse 1.8s ease-out infinite;
        }
        .coordinator-hotspot-dot {
          position: relative;
          display: block;
          width: 10px;
          height: 10px;
          border-radius: 9999px;
          background: #ef4444;
          box-shadow: 0 0 12px 3px rgb(239 68 68 / 90%);
        }
        .coordinator-watchpoint {
          display: grid;
          width: 16px;
          height: 16px;
          place-items: center;
          border: 1px solid rgb(251 191 36 / 70%);
          border-radius: 3px;
          background: rgb(251 191 36 / 20%);
          color: #fcd34d;
          font: 700 9px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
          box-shadow: 0 0 10px rgb(251 191 36 / 60%);
        }
        @keyframes coordinator-hotspot-pulse {
          0% { opacity: 0.8; transform: scale(0.75); }
          100% { opacity: 0; transform: scale(1.5); }
        }
      `}</style>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 right-0 h-96 w-96 rounded-full bg-red-600/10 blur-3xl"
      />

      <Sidebar activeTab="dashboard" criticalRequestsCount={criticalRequestsCount} />

      <main className="relative flex flex-1 flex-col overflow-hidden bg-[#050b17]">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]" aria-hidden="true"></div>
        <header className="flex h-16 flex-shrink-0 items-center justify-between border-b border-white/10 bg-slate-950/60 px-6 backdrop-blur-md">
          <nav aria-label="Breadcrumb" className="font-mono text-xs uppercase tracking-[0.2em] text-slate-500">
            Human Aid <span className="mx-2 text-cyan-500/60">/</span>
            <span className="font-semibold text-cyan-300">Response Command</span>
          </nav>
          <div className="flex items-center gap-4">
            <div className="flex items-center rounded-md border border-cyan-400/20 bg-cyan-400/5 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-cyan-200">
              <span className="relative mr-2 flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
              </span>
              System connected
              <span className="ml-3 border-l border-cyan-400/20 pl-3 text-slate-500">Prototype</span>
            </div>
            <div className="flex items-center gap-3 border-l border-white/10 pl-4">
              <div className="flex h-8 w-8 items-center justify-center rounded-md border border-cyan-400/30 bg-cyan-400/10 font-mono text-xs font-bold text-cyan-300">
                {userEmail.slice(0, 2).toUpperCase() || 'U'}
              </div>
              <div className="hidden md:block">
                <div className="text-sm font-semibold text-slate-100">{userEmail || 'User'}</div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">{userRole || 'User'}</div>
              </div>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-auto p-6 lg:p-8">
          <div className="mx-auto max-w-7xl space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.3em] text-cyan-400/70">
                  {'// Theater: Western Province'}
                </p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-50 text-balance">
                  Operations Overview
                </h1>
                <p className="mt-1 text-sm text-slate-400">
                  A concise view of current response activity across the Western Province.
                </p>
              </div>
              {hasCritical && !isLoading && !errorMessage && (
                <div
                  role="status"
                  className="flex animate-pulse items-center gap-2 rounded-md border border-red-500/50 bg-red-500/10 px-3 py-2 font-mono text-xs uppercase tracking-widest text-red-300 shadow-[0_0_24px_rgba(239,68,68,0.35)]"
                >
                  <span className="h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,1)]" />
                  Critical incidents active
                </div>
              )}
            </div>

            {isLoading && (
              <div
                role="status"
                className="relative overflow-hidden rounded-lg border border-cyan-400/25 bg-cyan-400/5 p-4 font-mono text-xs uppercase tracking-widest text-cyan-300 backdrop-blur-md"
              >
                <span className="absolute inset-y-0 left-0 w-1/3 animate-pulse bg-gradient-to-r from-transparent via-cyan-400/15 to-transparent" />
                <span className="relative">Loading assistance requests...</span>
              </div>
            )}
            {errorMessage && (
              <div
                role="alert"
                className="flex items-center gap-3 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200 shadow-[0_0_24px_rgba(239,68,68,0.2)] backdrop-blur-md"
              >
                <span className="h-2 w-2 flex-shrink-0 animate-pulse rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,1)]" />
                {errorMessage}
              </div>
            )}

            {!isLoading && !errorMessage && (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <StatPanel label="Total requests" code="REQ-ALL" tone="cyan" value={requests.length}>
                    <SeverityBar
                      critical={criticalRequestsCount}
                      warning={warningRequestsCount}
                      stable={stableRequestsCount}
                    />
                  </StatPanel>
                  <StatPanel
                    label="Critical requests"
                    code="SEV-3"
                    tone="red"
                    value={criticalRequestsCount}
                    pulse={hasCritical}
                  >
                    <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
                      {hasCritical ? 'Immediate dispatch required' : 'No critical incidents'}
                    </p>
                  </StatPanel>
                  <StatPanel label="Requests on map" code="GEO-TRK" tone="cyan" value={requests.length}>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
                      <span className="text-amber-300">{warningRequestsCount}</span> elevated ·{' '}
                      <span className="text-cyan-300">{stableRequestsCount}</span> stable
                    </p>
                  </StatPanel>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm text-slate-900">
                  <h3 className="font-bold text-slate-900 mb-4 text-lg">Active Emergency Requests</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 font-semibold bg-slate-50">
                          <th className="p-3">ID</th>
                          <th className="p-3">Title</th>
                          <th className="p-3">Crisis Type</th>
                          <th className="p-3">Severity</th>
                          <th className="p-3">Assigned Volunteer</th>
                          <th className="p-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {requests.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="p-4 text-center text-slate-500">No requests available.</td>
                          </tr>
                        ) : (
                          requests.map((req) => (
                            <tr key={req.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                              <td className="p-3 font-medium">#{req.id}</td>
                              <td className="p-3 font-semibold text-slate-900">{req.title}</td>
                              <td className="p-3">{req.crisisType}</td>
                              <td className="p-3">
                                <span className={`px-2 py-1 text-xs font-bold rounded-full ${
                                  req.severity === 3 ? 'bg-red-100 text-red-700' :
                                  req.severity === 2 ? 'bg-orange-100 text-orange-700' :
                                  'bg-blue-100 text-blue-700'
                                }`}>
                                  {req.severity === 3 ? 'Critical' : req.severity === 2 ? 'High' : 'Normal'}
                                </span>
                              </td>
                              <td className="p-3">
                                {req.volunteerId ? (
                                  <span className="text-xs font-semibold bg-emerald-100 text-emerald-800 px-2 py-1 rounded-md">
                                    Assigned
                                  </span>
                                ) : (
                                  <span className="text-xs font-medium text-slate-400">Unassigned</span>
                                )}
                              </td>
                              <td className="p-3 text-right">
                                <button
                                  onClick={() => handleOpenDispatchModal(req)}
                                  className="px-3 py-1.5 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-sm"
                                >
                                  {req.volunteerId ? 'Re-assign' : 'Dispatch Volunteer'}
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                  <GlassPanel>
                    <PanelHeader
                      title="System Alerts & Global Health"
                      subtitle="Live SignalR feed · ReceiveEmergencyUpdate"
                      meta={
                        <span className="font-mono text-xs text-slate-400">
                          <span className="text-slate-100">{String(alerts.length).padStart(3, '0')}</span> RX
                        </span>
                      }
                    />
                    <div aria-live="polite" className="mt-5 max-h-72 space-y-2 overflow-y-auto pr-1">
                      {alerts.length === 0 ? (
                        <div className="flex items-center gap-3 rounded-md border border-cyan-400/20 bg-cyan-400/[0.04] p-4 font-mono text-xs uppercase tracking-widest text-cyan-300/80">
                          <span className="h-2 w-2 animate-pulse rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
                          All systems nominal · monitoring channel
                        </div>
                      ) : (
                        alerts.map((alert, index) => {
                          const level = classifyAlert(alert);
                          const style = ALERT_STYLES[level];
                          return (
                            <div
                              key={`${alert}-${index}`}
                              className={`flex items-start gap-3 rounded-md border px-3 py-2.5 ${style.row}`}
                            >
                              <span className="relative mt-1.5 flex h-2 w-2 flex-shrink-0">
                                {level === 'critical' && (
                                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
                                )}
                                <span className={`relative inline-flex h-2 w-2 rounded-full ${style.dot}`} />
                              </span>
                              <span className={`mt-0.5 w-10 flex-shrink-0 font-mono text-[10px] font-bold tracking-widest ${style.text}`}>
                                {style.label}
                              </span>
                              <p className="flex-1 text-sm leading-relaxed text-slate-200">{alert}</p>
                              <span className="mt-0.5 flex-shrink-0 font-mono text-[10px] text-slate-500">
                                #{String(index + 1).padStart(3, '0')}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </GlassPanel>

                  <GlassPanel>
                    <PanelHeader
                      title="Macro Trends · Regional Heatmap"
                      subtitle="Regional trend visualization · Western Province"
                      meta={<span className="font-mono text-xs text-slate-400">LIVE</span>}
                    />
                    <div
                      className="coordinator-map relative mt-5 h-72 overflow-hidden rounded-md border border-white/10 bg-slate-950"
                    >
                      <div
                        className="relative group cursor-pointer overflow-hidden rounded-md"
                        onClick={() => navigate('/requests')}
                      >
                        <MapContainer
                          center={[6.9271, 79.8612]}
                          zoom={11}
                          zoomControl={false}
                          scrollWheelZoom={false}
                          dragging={false}
                          doubleClickZoom={false}
                          touchZoom={false}
                          className="h-72 w-full"
                        >
                          <TileLayer
                            attribution='&copy; <a href="https://www.esri.com/">Esri</a>'
                            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                          />
                          {MAP_HOTSPOTS.slice(0, Math.min(criticalRequestsCount, MAP_HOTSPOTS.length)).map((position, i) => (
                            <Marker key={`hot-${i}`} position={position} icon={getTacticalIcon('critical')} />
                          ))}
                          {MAP_WATCHPOINTS.slice(0, Math.min(warningRequestsCount, MAP_WATCHPOINTS.length)).map((position, i) => (
                            <Marker key={`warn-${i}`} position={position} icon={getTacticalIcon('warning')} />
                          ))}
                        </MapContainer>
                        <div className="absolute inset-0 z-[500] flex items-center justify-center bg-slate-950/60 opacity-0 backdrop-blur-sm transition-opacity duration-300 group-hover:opacity-100">
                          <span className="font-mono text-xs font-semibold tracking-widest text-cyan-300">
                            [ ACCESS TACTICAL GEO-GRID ]
                          </span>
                        </div>
                      </div>
                      <div className="absolute bottom-3 left-3 flex gap-3 rounded border border-white/10 bg-slate-950/70 px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider backdrop-blur-md">
                        <LegendItem className="bg-red-500" label="Critical" />
                        <LegendItem className="bg-amber-400" label="Elevated" />
                        <LegendItem className="bg-cyan-400" label="Stable" />
                      </div>
                      <div className="absolute right-3 top-3 font-mono text-[10px] tracking-widest text-cyan-300/70">
                        6.9271°N 79.8612°E
                      </div>
                    </div>
                  </GlassPanel>
                </div>
              </>
            )}
          </div>
        </div>

        <footer className="flex h-9 flex-shrink-0 items-center justify-between border-t border-white/10 bg-slate-950/70 px-6 font-mono text-[10px] uppercase tracking-widest text-slate-500 backdrop-blur-md">
          <span>Data source: Assistance Requests API</span>
          <span className="flex items-center gap-2">
            Realtime feed
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connection ? 'bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,1)]' : 'bg-slate-600'
              }`}
            />
            <span className={connection ? 'text-cyan-300' : 'text-slate-500'}>{connection ? 'On' : 'Off'}</span>
          </span>
        </footer>
      </main>

      {selectedRequest && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">Dispatch Volunteer</h3>
              <button
                onClick={handleCloseDispatchModal}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 text-sm text-slate-600">
              <p><strong className="text-slate-900">Request ID:</strong> #{selectedRequest.id}</p>
              <p><strong className="text-slate-900">Title:</strong> {selectedRequest.title}</p>
              <p><strong className="text-slate-900">Description:</strong> {selectedRequest.description}</p>
            </div>

            <div className="space-y-2">
              <label htmlFor="volunteer-select" className="block text-sm font-semibold text-slate-700">
                Select Available Volunteer
              </label>
              {volunteers.length > 0 ? (
                <select
                  id="volunteer-select"
                  value={selectedVolunteerId}
                  onChange={(e) => setSelectedVolunteerId(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none text-slate-900"
                >
                  <option value="">-- Choose a Volunteer --</option>
                  {volunteers.map((vol) => (
                    <option key={vol.id} value={vol.id}>
                      {vol.fullName} {vol.isAvailable ? '(Available)' : '(Busy)'}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  placeholder="Enter Volunteer GUID"
                  value={selectedVolunteerId}
                  onChange={(e) => setSelectedVolunteerId(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none text-slate-900"
                />
              )}
            </div>

            {dispatchError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs font-medium">
                {dispatchError}
              </div>
            )}

            {dispatchSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-medium">
                {dispatchSuccess}
              </div>
            )}

            <div className="flex justify-end space-x-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleCloseDispatchModal}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDispatching}
                onClick={handleDispatch}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-sm disabled:opacity-50"
              >
                {isDispatching ? 'Dispatching...' : 'Confirm Dispatch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function GlassPanel({ children }: { children: ReactNode }) {
  return (
    <section className="relative rounded-xl border border-white/10 bg-slate-900/40 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-xl">
      <CornerBrackets className="border-cyan-400/40" />
      {children}
    </section>
  );
}

function PanelHeader({ title, subtitle, meta }: { title: string; subtitle: string; meta?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/5 pb-4">
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100">{title}</h2>
        <p className="mt-1 font-mono text-[11px] text-slate-500">{subtitle}</p>
      </div>
      {meta}
    </div>
  );
}

const TONE_STYLES = {
  cyan: {
    value: 'text-cyan-300 [text-shadow:0_0_18px_rgba(34,211,238,0.55)]',
    border: 'border-cyan-400/20',
    bracket: 'border-cyan-400/50',
    code: 'text-cyan-400/70',
  },
  red: {
    value: 'text-red-400 [text-shadow:0_0_18px_rgba(239,68,68,0.7)]',
    border: 'border-red-500/30',
    bracket: 'border-red-500/60',
    code: 'text-red-400/80',
  },
} as const;

function StatPanel({
  label,
  code,
  value,
  tone,
  pulse = false,
  children,
}: {
  label: string;
  code: string;
  value: number;
  tone: keyof typeof TONE_STYLES;
  pulse?: boolean;
  children?: ReactNode;
}) {
  const style = TONE_STYLES[tone];
  return (
    <div
      className={`relative overflow-hidden rounded-xl border bg-slate-900/40 p-5 backdrop-blur-xl ${style.border} ${
        pulse ? 'shadow-[0_0_32px_rgba(239,68,68,0.25)]' : ''
      }`}
    >
      {pulse && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 animate-pulse rounded-xl bg-red-500/[0.06]" />
      )}
      <CornerBrackets className={style.bracket} />
      <div className="relative flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wider text-slate-400">{label}</p>
        <span className={`font-mono text-[10px] tracking-widest ${style.code}`}>{code}</span>
      </div>
      <p className={`relative mt-3 font-mono text-4xl font-semibold tabular-nums ${style.value}`}>
        {String(value).padStart(2, '0')}
      </p>
      {children && <div className="relative mt-3">{children}</div>}
    </div>
  );
}

function SeverityBar({ critical, warning, stable }: { critical: number; warning: number; stable: number }) {
  const total = critical + warning + stable || 1;
  return (
    <div>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-white/5">
        <span className="bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.9)]" style={{ width: `${(critical / total) * 100}%` }} />
        <span className="bg-amber-400" style={{ width: `${(warning / total) * 100}%` }} />
        <span className="bg-cyan-400" style={{ width: `${(stable / total) * 100}%` }} />
      </div>
      <div className="mt-2 flex justify-between font-mono text-[10px] tabular-nums tracking-wider">
        <span className="text-red-400">C {critical}</span>
        <span className="text-amber-300">W {warning}</span>
        <span className="text-cyan-300">S {stable}</span>
      </div>
    </div>
  );
}

function LegendItem({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-slate-300">
      <span className={`h-1.5 w-1.5 rounded-full ${className}`} />
      {label}
    </span>
  );
}

function CornerBrackets({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      <span className={`absolute left-0 top-0 h-3 w-3 rounded-tl-xl border-l border-t ${className}`} />
      <span className={`absolute right-0 top-0 h-3 w-3 rounded-tr-xl border-r border-t ${className}`} />
      <span className={`absolute bottom-0 left-0 h-3 w-3 rounded-bl-xl border-b border-l ${className}`} />
      <span className={`absolute bottom-0 right-0 h-3 w-3 rounded-br-xl border-b border-r ${className}`} />
    </span>
  );
}