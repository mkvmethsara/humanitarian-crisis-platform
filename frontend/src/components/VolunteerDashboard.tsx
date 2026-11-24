import { useCallback, useEffect, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';
import { countUnresolvedCriticalRequests } from '../utils/requestStatus';
import '../context/useTheme';

interface Volunteer {
  id: number;
  fullName: string;
  contactNumber: string;
  skills: string;
  certifications: string | null;
  isVerified: boolean;
  isAvailable: boolean;
  latitude: number;
  longitude: number;
}

interface CriticalRequest {
  severity: number;
  status?: number | string;
}

interface VolunteerActivity {
  volunteerId: number;
  volunteerName: string;
  totalMissionsCompleted: number;
  totalHoursLogged: number;
  completedMissions: {
    id: string;
    title: string;
    completionNotes: string | null;
    completedAt: string;
    hoursLogged: number | null;
  }[];
}

const volunteersEndpoint = '/volunteers';

export default function VolunteerDashboard() {
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [criticalRequestsCount, setCriticalRequestsCount] = useState(0);
  const [selectedVolunteer, setSelectedVolunteer] = useState<Volunteer | null>(null);
  const [isVerifyingId, setIsVerifyingId] = useState<number | null>(null);
  const [activityVolunteer, setActivityVolunteer] = useState<Volunteer | null>(null);
  const [volunteerActivity, setVolunteerActivity] = useState<VolunteerActivity | null>(null);
  const [isLoadingActivity, setIsLoadingActivity] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);

  const fetchVolunteers = useCallback(async () => {
    try {
      const response = await axiosClient.get<Volunteer[]>(volunteersEndpoint);
      setVolunteers(response.data);
      setErrorMessage(null);
    } catch (error: unknown) {
      console.error('Unable to load volunteers:', error);
      setErrorMessage('Unable to load volunteers. Please try again later.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void fetchVolunteers();
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [fetchVolunteers]);

  useEffect(() => {
    const fetchCriticalRequests = async () => {
      try {
        const response = await axiosClient.get<CriticalRequest[]>('/assistancerequests');
        setCriticalRequestsCount(countUnresolvedCriticalRequests(response.data));
      } catch (error: unknown) {
        console.error('Unable to load critical request count:', error);
      }
    };

    void fetchCriticalRequests();
  }, []);

  const handleViewDetails = (volunteer: Volunteer) => {
    setSelectedVolunteer(volunteer);
  };

  const handleViewActivityHistory = async (volunteer: Volunteer) => {
    setActivityVolunteer(volunteer);
    setVolunteerActivity(null);
    setActivityError(null);
    setIsLoadingActivity(true);
    try {
      const response = await axiosClient.get<VolunteerActivity>(
        `${volunteersEndpoint}/${volunteer.id}/activity`,
      );
      setVolunteerActivity(response.data);
    } catch (error: unknown) {
      console.error('Unable to load volunteer activity history:', error);
      setActivityError('Unable to load activity history. Please try again.');
    } finally {
      setIsLoadingActivity(false);
    }
  };

  const handleToggleVerification = async (volunteer: Volunteer) => {
    setIsVerifyingId(volunteer.id);
    setErrorMessage(null);
    try {
      const isVerified = !volunteer.isVerified;
      const response = await axiosClient.put<Pick<Volunteer, 'id' | 'isVerified' | 'certifications'>>(
        `${volunteersEndpoint}/${volunteer.id}/verify`,
        { isVerified },
      );
      setVolunteers((previous) =>
        previous.map((entry) =>
          entry.id === volunteer.id
            ? { ...entry, isVerified: response.data.isVerified }
            : entry,
        ),
      );
      setSelectedVolunteer((previous) =>
        previous?.id === volunteer.id
          ? { ...previous, isVerified: response.data.isVerified }
          : previous,
      );
    } catch (error: unknown) {
      console.error('Unable to update volunteer verification:', error);
      setErrorMessage('Unable to update volunteer verification. Please try again.');
    } finally {
      setIsVerifyingId(null);
    }
  };

  const totalVolunteers = volunteers.length;
  const availableNow = volunteers.filter((v) => v.isAvailable).length;
  const currentlyAssigned = totalVolunteers - availableNow;
  const specialistCount = volunteers.filter(
    (v) =>
      v.skills.toLowerCase().includes('medical') ||
      v.skills.toLowerCase().includes('rescue') ||
      v.skills.toLowerCase().includes('technical'),
  ).length;

  const getVolunteerIcon = (volunteer: Volunteer) => {
      const markerColor = volunteer.isAvailable ? '#10b981' : '#f59e0b';

      return L.divIcon({
        className: 'volunteer-tactical-marker',
        html: `<span class="volunteer-marker-ring" style="--marker-color: ${markerColor}"><span class="volunteer-marker-dot"></span></span>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
        popupAnchor: [0, -16],
      });
  };

  return (
    <div className="ha-page volunteer-command-center flex h-screen overflow-hidden font-sans antialiased">
      <style>{`
        .volunteer-command-center {
          --primary: #10b981;
          --primary-hover: #059669;
          --primary-soft: rgba(16, 185, 129, 0.12);
        }
        :root[data-theme="light"] .volunteer-command-center {
          --page: linear-gradient(135deg, #f8fafc 0%, #eefbf7 58%, #f1f5f9 100%);
          --surface: rgba(255, 255, 255, 0.96);
          --surface-2: #f1f7f5;
          --line: rgba(13, 148, 136, 0.16);
          --line-soft: rgba(148, 163, 184, 0.18);
          --line-btn: rgba(148, 163, 184, 0.38);
          --shadow: 0 16px 40px rgba(15, 23, 42, 0.08);
        }
        :root[data-theme="dark"] .volunteer-command-center {
          --page: #060d14;
          --header-bg: rgba(6, 13, 20, 0.88);
          --surface: #0b141e;
          --surface-2: #101a25;
          --line: rgba(52, 211, 153, 0.12);
          --line-soft: rgba(148, 163, 184, 0.09);
          --line-btn: rgba(52, 211, 153, 0.16);
          --shadow: 0 18px 44px rgba(2, 44, 44, 0.2), 0 0 0 1px rgba(52, 211, 153, 0.025);
        }
        .volunteer-command-center {
          background:
            radial-gradient(circle at 92% 8%, rgba(16, 185, 129, 0.075), transparent 26rem),
            radial-gradient(circle at 8% 82%, rgba(20, 184, 166, 0.05), transparent 22rem),
            var(--page);
        }
        .volunteer-command-center .ha-header {
          border-bottom-color: var(--line);
        }
        .volunteer-command-center .ha-card {
          background: var(--surface);
          border-color: var(--line);
          box-shadow: var(--shadow);
        }
        .volunteer-command-center .ha-row:hover {
          background: rgba(16, 185, 129, 0.035);
        }
        .volunteer-command-center .ha-thead {
          background: var(--surface-2);
        }
        .volunteer-command-center .btn-ghost,
        .volunteer-command-center button[class*="rounded-lg"] {
          transition: border-color 180ms ease, background-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
        }
        .volunteer-command-center button.bg-\[var\(--primary\)\] {
          border-radius: 9999px;
          background: linear-gradient(90deg, #059669, #10b981);
          color: #07111a;
          box-shadow: 0 10px 24px rgba(16, 185, 129, 0.18);
        }
        .volunteer-command-center button.bg-\[var\(--primary\)\]:hover {
          background: linear-gradient(90deg, #10b981, #34d399);
          box-shadow: 0 12px 28px rgba(52, 211, 153, 0.25);
        }
        .volunteer-command-center input,
        .volunteer-command-center select {
          border-radius: 0.75rem;
        }
        .volunteer-command-center input:focus,
        .volunteer-command-center select:focus {
          border-color: rgba(52, 211, 153, 0.78) !important;
          box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.14);
          outline: none;
        }
        .volunteers-map .leaflet-container { background: var(--map-bg); font-family: inherit; }
        .volunteers-map .leaflet-tile-pane { filter: grayscale(0.2) saturate(0.8); }
        :root[data-theme="dark"] .volunteers-map .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(0.9) contrast(0.88) saturate(0.6); }
        
        .volunteers-map .leaflet-control-attribution { display: none; }
        .volunteers-map .leaflet-popup-content-wrapper { background: var(--surface); color: var(--tx-head); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--popup-shadow); }
        .volunteers-map .leaflet-popup-tip { background: var(--surface); }
        .volunteers-map .leaflet-popup-content { margin: 10px 14px; font-size: 12px; line-height: 1.5; }
        .volunteers-map .leaflet-popup-close-button { color: var(--tx-muted) !important; }
        
        .volunteer-tactical-marker { background: transparent; border: 0; }
        .volunteer-marker-ring {
          position: relative;
          display: grid;
          width: 30px;
          height: 30px;
          place-items: center;
          border: 1px solid color-mix(in srgb, var(--marker-color) 55%, transparent);
          border-radius: 9999px;
          background: color-mix(in srgb, var(--marker-color) 14%, transparent);
          box-shadow: 0 0 12px color-mix(in srgb, var(--marker-color) 45%, transparent);
        }
        .volunteer-marker-ring::before {
          position: absolute;
          inset: -5px;
          border: 1px solid color-mix(in srgb, var(--marker-color) 30%, transparent);
          border-radius: 9999px;
          content: "";
        }
        .volunteer-marker-dot {
          position: relative;
          z-index: 1;
          width: 10px;
          height: 10px;
          border-radius: 9999px;
          background: var(--marker-color);
          box-shadow: 0 0 0 2px var(--map-bg);
        }
      `}</style>

      <Sidebar activeTab="volunteers" criticalRequestsCount={criticalRequestsCount} />

      <main className="relative flex flex-1 flex-col overflow-hidden">
        {/* Identical Header Structure */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8 backdrop-blur">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Volunteer operations</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="ha-card tx-body flex items-center gap-2 rounded-full px-3 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              System connected
            </span>
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto p-6 lg:p-8">
          <div className="mx-auto max-w-[1400px] space-y-6">
            
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Volunteer operations</h1>
                <p className="tx-muted mt-1 text-sm">
                  Coordinate volunteer availability, skills, and indicative deployment locations.
                </p>
              </div>

              <div className="flex items-center gap-3">
                {availableNow > 0 && (
                  <div className="ha-card flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm text-emerald-500">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true"></span>
                    {availableNow} field ready
                  </div>
                )}
              </div>
            </div>

            {isLoading && (
              <div className="ha-card flex items-center gap-3 rounded-2xl p-5 text-sm tx-body">
                <span className="animate-spin inline-block w-4 h-4 border-2 border-[var(--primary)] border-t-transparent rounded-full" />
                Querying database records...
              </div>
            )}
            {errorMessage && (
              <div className="ha-card rounded-2xl border-l-4 border-l-red-500 bg-[var(--tile-red-bg)] p-5 text-sm tx-head">
                {errorMessage}
              </div>
            )}

            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide tx-muted">
                    <span>Total Volunteers</span>
                  </div>
                  <div className="tx-head mt-1 text-[22px] font-semibold tracking-tight">
                    {String(totalVolunteers).padStart(2, '0')}
                  </div>
                  <div className="mt-2 text-xs font-medium tx-muted">
                    Verified roster size
                  </div>
                </div>

                <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide tx-muted">
                    <span>Available / Standby</span>
                  </div>
                  <div className="tx-head mt-1 text-[22px] font-semibold tracking-tight text-emerald-500">
                    {String(availableNow).padStart(2, '0')}
                  </div>
                  <div className="mt-2 text-xs font-medium text-emerald-500">
                    Ready for deployment
                  </div>
                </div>

                <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide tx-muted">
                    <span>Active Deployments</span>
                  </div>
                  <div className="tx-head mt-1 text-[22px] font-semibold tracking-tight text-amber-500">
                    {String(currentlyAssigned).padStart(2, '0')}
                  </div>
                  <div className="mt-2 text-xs font-medium text-amber-500">
                    Assigned to field
                  </div>
                </div>

                <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide tx-muted">
                    <span>Specialist Personnel</span>
                  </div>
                  <div className="tx-head mt-1 text-[22px] font-semibold tracking-tight text-[var(--primary)]">
                    {String(specialistCount).padStart(2, '0')}
                  </div>
                  <div className="mt-2 text-xs font-medium text-[var(--primary)]">
                    Medical & Rescue
                  </div>
                </div>
              </div>
            )}

            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="ha-card volunteers-map flex h-[500px] flex-col overflow-hidden rounded-2xl lg:col-span-2">
                  <div className="flex items-center justify-between ha-bb px-6 py-4">
                    <div>
                      <h2 className="text-[15px] font-semibold tx-head">
                        Indicative Deployment Map
                      </h2>
                      <p className="mt-0.5 text-xs tx-muted">Geographic coordinates from verified registry</p>
                    </div>
                  </div>

                  <div className="flex-1 w-full relative z-0">
                    <MapContainer
                      center={[6.8412, 80.0034]}
                      zoom={10}
                      style={{ height: '100%', width: '100%' }}
                    >
                      <TileLayer
                        attribution="&copy; OpenStreetMap contributors"
                        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                        maxZoom={19}
                      />
                      {volunteers
                        .filter(
                          (volunteer) =>
                            Number.isFinite(volunteer.latitude) &&
                            Number.isFinite(volunteer.longitude) &&
                            volunteer.latitude !== 0 &&
                            volunteer.longitude !== 0,
                        )
                        .map((volunteer) => (
                          <Marker
                            key={volunteer.id}
                            position={[volunteer.latitude, volunteer.longitude]}
                            icon={getVolunteerIcon(volunteer)}
                          >
                            <Popup>
                              <div className="p-1 text-xs tx-body">
                                <div className="mb-2 font-bold text-sm text-[var(--primary)]">{volunteer.fullName}</div>
                                <div className="mb-1">
                                  <span className="font-medium tx-strong">Tel: </span>
                                  {volunteer.contactNumber}
                                </div>
                                <div className="mb-2">
                                  <span className="font-medium tx-strong">Skills: </span>
                                  {volunteer.skills}
                                </div>
                                <div>
                                  <span
                                    className={`ha-pill inline-block px-2.5 py-1 text-[10px] font-medium rounded-full ${
                                      volunteer.isAvailable
                                        ? 'pill-green'
                                        : 'pill-amber'
                                    }`}
                                  >
                                    <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 ${volunteer.isAvailable ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                                    {volunteer.isAvailable ? 'AVAILABLE' : 'DEPLOYED'}
                                  </span>
                                </div>
                              </div>
                            </Popup>
                          </Marker>
                        ))}
                    </MapContainer>
                  </div>
                </div>

                <div className="ha-card flex h-[500px] flex-col overflow-hidden rounded-2xl">
                  <div className="flex items-center justify-between ha-bb px-6 py-4">
                    <div>
                      <h2 className="text-[15px] font-semibold tx-head">Readiness Queue</h2>
                      <p className="mt-0.5 text-xs tx-muted">Fast dispatch prioritization</p>
                    </div>
                  </div>

                  <div className="ops-scroll flex-1 overflow-y-auto p-4 space-y-3">
                    {volunteers.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-sm tx-faint">
                        No volunteer records active.
                      </div>
                    ) : (
                      volunteers.map((v) => (
                        <div
                          key={v.id}
                          className="ha-card flex items-center justify-between rounded-xl p-4 transition-colors hover:bg-[var(--hover)]"
                        >
                          <div className="min-w-0 pr-3">
                            <div className="flex items-center space-x-2">
                              <span className="text-sm font-semibold tx-head truncate">{v.fullName}</span>
                              <span className="text-[10px] font-medium tx-faint">#{v.id.toString().padStart(4, '0')}</span>
                            </div>
                            <div className="text-xs tx-muted truncate mt-1">{v.skills}</div>
                          </div>
                          <div>
                            {v.isAvailable ? (
                              <span className="ha-pill pill-green inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-medium whitespace-nowrap">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 mr-1.5" />
                                Standby
                              </span>
                            ) : (
                              <span className="ha-pill pill-amber inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-medium whitespace-nowrap">
                                <span className="h-1.5 w-1.5 rounded-full bg-amber-500 mr-1.5" />
                                Deployed
                              </span>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {!isLoading && !errorMessage && (
              <div className="ha-card overflow-hidden rounded-2xl">
                <div className="flex flex-col items-start justify-between gap-3 ha-bb px-6 py-5 sm:flex-row sm:items-center bg-[var(--surface-2)]">
                  <div>
                    <h2 className="text-[15px] font-semibold tx-head">Volunteer Registry & Roster</h2>
                    <p className="mt-0.5 text-xs tx-muted">
                      Showing {totalVolunteers} authorized operational field personnel
                    </p>
                  </div>
                </div>

                <div className="ops-scroll overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="ha-bb ha-thead">
                      <tr>
                        <th className="px-6 py-4 text-xs font-medium tx-muted">Volunteer Name & Contact</th>
                        <th className="px-6 py-4 text-xs font-medium tx-muted">Specialized Skills</th>
                        <th className="px-6 py-4 text-xs font-medium tx-muted">Verification</th>
                        <th className="px-6 py-4 text-xs font-medium tx-muted">Deployment Status</th>
                        <th className="px-6 py-4 text-xs font-medium tx-muted">Indicative Coordinates</th>
                        <th className="px-6 py-4 text-xs font-medium tx-muted text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="ha-divide">
                      {volunteers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-6 py-10 text-center text-sm tx-faint">
                            No volunteers currently registered.
                          </td>
                        </tr>
                      ) : (
                        volunteers.map((volunteer) => (
                          <tr key={volunteer.id} className="ha-row transition-colors group">
                            <td className="px-6 py-4">
                              <p className="text-sm font-semibold tx-head group-hover:text-[var(--primary)] transition-colors">{volunteer.fullName}</p>
                              <p className="text-xs tx-muted mt-1">
                                {volunteer.contactNumber}
                              </p>
                            </td>

                            <td className="px-6 py-4">
                              <div className="flex flex-wrap gap-1.5 max-w-[280px]">
                                {volunteer.skills.split(',').map((skill, index) => (
                                  <span
                                    key={index}
                                    className="inline-flex items-center rounded-md ha-card px-2.5 py-1 text-[11px] font-medium tx-body"
                                  >
                                    {skill.trim()}
                                  </span>
                                ))}
                              </div>
                            </td>

                            <td className="px-6 py-4">
                              <span className={`ha-pill inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${volunteer.isVerified ? 'pill-green' : 'pill-amber'}`}>
                                {volunteer.isVerified ? 'Verified' : 'Pending Verification'}
                              </span>
                            </td>

                            <td className="px-6 py-4">
                              {volunteer.isAvailable ? (
                                <span className="ha-pill pill-green inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-2" />
                                  Standby (Available)
                                </span>
                              ) : (
                                <span className="ha-pill pill-amber inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mr-2" />
                                  Active (Deployed)
                                </span>
                              )}
                            </td>

                            <td className="px-6 py-4">
                              <div className="text-sm font-medium tx-strong">
                                {volunteer.isAvailable ? 'Unassigned' : 'Theater En Route'}
                              </div>
                              <div className="text-xs tx-muted mt-1">
                                {volunteer.latitude.toFixed(4)}, {volunteer.longitude.toFixed(4)}
                              </div>
                            </td>

                            <td className="px-6 py-4 text-right">
                              <div className="inline-flex flex-col items-end gap-2">
                                <button
                                  type="button"
                                  disabled={isVerifyingId === volunteer.id}
                                  onClick={() => void handleToggleVerification(volunteer)}
                                  className="text-xs font-medium text-[var(--primary)] transition-colors hover:text-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {isVerifyingId === volunteer.id
                                    ? 'Updating...'
                                    : volunteer.isVerified ? 'Revoke Verification' : 'Verify Volunteer'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleViewDetails(volunteer)}
                                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--primary)] transition-colors hover:text-[var(--primary-hover)]"
                                >
                                  <span>Details</span>
                                  <span aria-hidden="true">&rarr;</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleViewActivityHistory(volunteer)}
                                  className="text-xs font-medium text-[var(--primary)] transition-colors hover:text-[var(--primary-hover)]"
                                >
                                  View Activity History
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          </div>
        </div>
        {selectedVolunteer && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="volunteer-details-heading"
              className="ha-card w-full max-w-lg rounded-2xl p-6 shadow-2xl"
            >
              <div>
                <p className="text-xs font-medium uppercase tracking-wider tx-muted">Volunteer profile</p>
                <h2 id="volunteer-details-heading" className="mt-1 text-lg font-semibold tx-head">
                  {selectedVolunteer.fullName}
                </h2>
              </div>
              <dl className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wider tx-muted">Contact</dt>
                  <dd className="mt-1.5 text-sm tx-head">{selectedVolunteer.contactNumber || 'Not provided'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wider tx-muted">Deployment status</dt>
                  <dd className="mt-1.5 text-sm tx-head">
                    {selectedVolunteer.isAvailable ? 'Standby (Available)' : 'Active (Deployed)'}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium uppercase tracking-wider tx-muted">Specialized skills</dt>
                  <dd className="mt-2 flex flex-wrap gap-1.5">
                    {selectedVolunteer.skills
                      ? selectedVolunteer.skills.split(',').map((skill, index) => (
                          <span
                            key={`${skill}-${index}`}
                            className="inline-flex items-center rounded-md ha-card px-2.5 py-1 text-[11px] font-medium tx-body"
                          >
                            {skill.trim()}
                          </span>
                        ))
                      : <span className="text-sm tx-head">Not provided</span>}
                  </dd>
                </div>
              </dl>
              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedVolunteer(null)}
                  className="btn-ghost rounded-lg px-4 py-2 text-xs font-medium"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
        {activityVolunteer && (
          <div className="fixed inset-0 z-[1050] flex justify-end bg-black/60 backdrop-blur-sm">
            <aside
              role="dialog"
              aria-modal="true"
              aria-labelledby="volunteer-activity-heading"
              className="ha-card flex h-full w-full max-w-xl flex-col shadow-2xl"
            >
              <header className="flex items-start justify-between gap-4 border-b border-[var(--line)] p-6">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider tx-muted">Volunteer activity</p>
                  <h2 id="volunteer-activity-heading" className="mt-1 text-lg font-semibold tx-head">
                    {activityVolunteer.fullName}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActivityVolunteer(null)}
                  className="btn-ghost rounded-lg px-3 py-2 text-xs font-medium"
                >
                  Close
                </button>
              </header>
              <div className="ops-scroll flex-1 space-y-5 overflow-y-auto p-6">
                {isLoadingActivity && <p role="status" className="text-sm tx-muted">Loading activity history...</p>}
                {activityError && <p role="alert" className="text-sm text-red-500">{activityError}</p>}
                {volunteerActivity && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <article className="ha-card rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
                        <p className="text-xs font-medium uppercase tracking-wide tx-muted">Missions completed</p>
                        <p className="mt-2 text-2xl font-semibold tx-head">{volunteerActivity.totalMissionsCompleted}</p>
                      </article>
                      <article className="ha-card rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
                        <p className="text-xs font-medium uppercase tracking-wide tx-muted">Hours logged</p>
                        <p className="mt-2 text-2xl font-semibold tx-head">
                          {Number(volunteerActivity.totalHoursLogged).toFixed(1)}
                        </p>
                      </article>
                    </div>
                    {volunteerActivity.completedMissions.length === 0 ? (
                      <p className="rounded-xl border border-[var(--line)] p-5 text-sm tx-muted">
                        No completed missions recorded.
                      </p>
                    ) : (
                      <ol className="space-y-3">
                        {volunteerActivity.completedMissions.map((mission) => (
                          <li key={mission.id} className="ha-card rounded-xl border border-[var(--line)] p-4">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <h3 className="text-sm font-semibold tx-head">{mission.title}</h3>
                                <p className="mt-1 text-xs tx-muted">
                                  {new Date(mission.completedAt).toLocaleString()}
                                </p>
                              </div>
                              <span className="ha-pill pill-green shrink-0 rounded-full px-2.5 py-1 text-xs font-medium">
                                {(mission.hoursLogged ?? 0).toFixed(1)} hours
                              </span>
                            </div>
                            <p className="mt-3 whitespace-pre-wrap text-sm tx-body">
                              {mission.completionNotes || 'No completion notes provided.'}
                            </p>
                          </li>
                        ))}
                      </ol>
                    )}
                  </>
                )}
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}