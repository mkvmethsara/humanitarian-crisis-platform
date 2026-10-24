import { useEffect, useState } from 'react';
import axios from 'axios';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import Sidebar from './Sidebar';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';

interface AssistanceRequest {
  id: number;
  title: string;
  crisisType: string;
  severity: number;
  Location?: string;
  location?: string;
  latitude: number;
  longitude: number;
  contactNumber: string | null;
}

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

const severityColors: Record<number, string> = {
  0: '#475569',
  1: '#2563eb',
  2: '#f97316',
  3: '#dc2626',
};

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
    case 3: return 'bg-red-100 text-red-700 border-red-200';
    case 2: return 'bg-orange-100 text-orange-700 border-orange-200';
    case 1: return 'bg-blue-100 text-blue-700 border-blue-200';
    default: return 'bg-slate-100 text-slate-700 border-slate-200';
  }
};

const getSeverityIcon = (severity: number) =>
  L.divIcon({
    className: 'severity-marker',
    html: `<span style="display:block;width:18px;height:18px;border-radius:9999px;background:${severityColors[severity] ?? severityColors[0]};border:3px solid white;box-shadow:0 1px 4px rgb(15 23 42 / 45%)"></span>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });

export default function RequestsDashboard() {
  const token = localStorage.getItem('jwt');
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [isLoading, setIsLoading] = useState(token !== null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : 'Your session has expired. Please log in to view requests.',
  );

  useEffect(() => {
    const controller = new AbortController();

    if (!token) {
      return () => controller.abort();
    }

    const fetchRequests = async () => {
      try {
        const response = await axiosClient.get<AssistanceRequest[]>(
          '/assistancerequests',
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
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
    };

    void fetchRequests();
    return () => controller.abort();
  }, [token]);

  const handleOverrideSeverity = async (id: number, newSeverity: string) => {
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

  const criticalRequestsCount = requests.filter((request) => request.severity === 3).length;

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 font-sans overflow-hidden">
      <Sidebar activeTab="requests" criticalRequestsCount={criticalRequestsCount} />

      <main className="flex-1 flex flex-col overflow-hidden">
        <header className="bg-white border-b border-slate-200 h-16 flex items-center justify-between px-6 flex-shrink-0">
          <div className="text-sm text-slate-500 font-medium">
            Human Aid <span className="mx-2">&gt;</span> <span className="text-slate-900 font-bold">Assistance Requests</span>
          </div>
          <div className="flex items-center space-x-4">
            <div className="flex items-center border border-slate-200 rounded-md px-3 py-1.5 text-xs font-medium">
              <span className="flex h-2 w-2 relative mr-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              System connected
              <span className="ml-3 pl-3 border-l border-slate-200 text-slate-500">Prototype</span>
            </div>
            <div className="flex items-center space-x-3 pl-4 border-l border-slate-200">
              <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-sm">AN</div>
              <div className="hidden md:block">
                <div className="text-sm font-bold text-slate-900">Anjali Nirmala</div>
                <div className="text-xs text-slate-500">Emergency Coordinator</div>
              </div>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-auto scroll-smooth p-6 lg:p-8">
          <div className="max-w-7xl mx-auto space-y-6">
            <div className="flex justify-between items-end">
              <div>
                <h2 className="text-2xl font-bold text-slate-900">Assistance Requests</h2>
                <p className="text-slate-500 mt-1">Review incoming requests, adjust severity, and view reported locations.</p>
              </div>
            </div>

            {isLoading && <div className="p-4 bg-blue-50 text-blue-700 rounded-lg">Loading assistance requests...</div>}
            {errorMessage && <div className="p-4 bg-red-50 text-red-700 rounded-lg border border-red-200">{errorMessage}</div>}

            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-sm text-slate-500">Total requests</p>
                  <p className="mt-2 text-3xl font-bold text-slate-900">{requests.length}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-sm text-slate-500">Critical requests</p>
                  <p className="mt-2 text-3xl font-bold text-red-600">{criticalRequestsCount}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-sm text-slate-500">Requests on map</p>
                  <p className="mt-2 text-3xl font-bold text-blue-600">{requests.length}</p>
                </div>
              </div>
            )}

            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <section id="requests-table" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h3 className="font-bold text-slate-900">Assistance requests</h3>
                    <p className="text-sm text-slate-500 mt-1">Review incoming requests and adjust their severity.</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          <th scope="col" className="px-5 py-3 font-semibold">Request</th>
                          <th scope="col" className="px-5 py-3 font-semibold">Severity</th>
                          <th scope="col" className="px-5 py-3 font-semibold">Contact</th>
                          <th scope="col" className="px-5 py-3 font-semibold">Override</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {requests.map((request) => (
                          <tr key={request.id}>
                            <td className="px-5 py-4">
                              <p className="font-semibold text-slate-900">{request.title}</p>
                              <p className="text-xs text-slate-500 mt-1">{request.crisisType}</p>
                            </td>
                            <td className="px-5 py-4">
                              <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${getSeverityBadgeColor(request.severity)}`}>
                                {severityLabels[request.severity] ?? request.severity}
                              </span>
                            </td>
                            <td className="px-5 py-4 text-slate-600">{request.contactNumber || 'Not provided'}</td>
                            <td className="px-5 py-4">
                              <label className="sr-only" htmlFor={`severity-${request.id}`}>Override severity for {request.title}</label>
                              <select
                                id={`severity-${request.id}`}
                                value={severityLabels[request.severity] ?? ''}
                                onChange={(event) => void handleOverrideSeverity(request.id, event.target.value)}
                                className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
                              >
                                {Object.keys(severityValues).map((severity) => <option key={severity} value={severity}>{severity}</option>)}
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {requests.length === 0 && <p className="p-5 text-sm text-slate-500">No assistance requests found.</p>}
                  </div>
                </section>

                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h3 className="font-bold text-slate-900">Request locations</h3>
                    <p className="text-sm text-slate-500 mt-1">Severity-coded geographic view of reported assistance needs.</p>
                  </div>
                  <div className="h-[520px]">
                    <MapContainer center={mapCenter} zoom={7} className="h-full w-full">
                      <TileLayer
                        attribution="&copy; OpenStreetMap contributors"
                        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                      />
                      {requests.map((request) => (
                        <Marker key={request.id} position={getRequestPosition(request)} icon={getSeverityIcon(request.severity)}>
                          <Popup>
                            <strong>{request.title}</strong>
                            <br />
                            {severityLabels[request.severity] ?? 'Unknown'} severity
                          </Popup>
                        </Marker>
                      ))}
                    </MapContainer>
                  </div>
                  <div className="flex flex-wrap gap-4 px-5 py-3 text-xs text-slate-600">
                    {Object.entries(severityLabels).reverse().map(([severity, label]) => (
                      <span key={severity} className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: severityColors[Number(severity)] }}></span>
                        {label}
                      </span>
                    ))}
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
