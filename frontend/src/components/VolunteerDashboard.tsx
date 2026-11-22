import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import axios from 'axios';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';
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

interface VolunteerFormData {
  FullName: string;
  ContactNumber: string;
  Skills: string;
  IsAvailable: boolean;
  Latitude: string;
  Longitude: string;
}

interface CriticalRequest {
  severity: number;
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

const initialFormData: VolunteerFormData = {
  FullName: '',
  ContactNumber: '',
  Skills: '',
  IsAvailable: true,
  Latitude: '',
  Longitude: '',
};

const volunteersEndpoint = '/volunteers';

export default function VolunteerDashboard() {
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [formData, setFormData] = useState<VolunteerFormData>(initialFormData);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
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
        setCriticalRequestsCount(response.data.filter((request) => request.severity === 3).length);
      } catch (error: unknown) {
        console.error('Unable to load critical request count:', error);
      }
    };

    void fetchCriticalRequests();
  }, []);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, type, value, checked } = event.target;
    setFormData((previous) => ({
      ...previous,
      [name]: type === 'checkbox' ? checked : value,
    }));
  };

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

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitMessage(null);

    const token = localStorage.getItem('jwt');
    if (!token) {
      setSubmitMessage('You must be logged in to register a volunteer.');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await axiosClient.post<Volunteer>(
        volunteersEndpoint,
        {
          FullName: formData.FullName.trim(),
          ContactNumber: formData.ContactNumber.trim(),
          Skills: formData.Skills.trim(),
          IsAvailable: formData.IsAvailable,
          Latitude: Number(formData.Latitude),
          Longitude: Number(formData.Longitude),
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      setVolunteers((previous) => [...previous, response.data]);
      setFormData(initialFormData);
      setSubmitMessage('Volunteer registered successfully.');
    } catch (error: unknown) {
      console.error('Unable to register volunteer:', error);
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        setSubmitMessage('Your session has expired. Please log in again to register a volunteer.');
      } else {
        setSubmitMessage('Unable to register volunteer. Please check the form and try again.');
      }
    } finally {
      setIsSubmitting(false);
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
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <style>{`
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
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]" aria-hidden="true"></div>
        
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
                <button
                  onClick={() => document.getElementById('register-volunteer-form')?.scrollIntoView({ behavior: 'smooth' })}
                  className="flex items-center rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-[var(--primary-hover)]"
                >
                  <svg className="w-4 h-4 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                  </svg>
                  Register Volunteer
                </button>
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

            <div id="register-volunteer-form" className="ha-card rounded-2xl p-8 shadow-sm">
              <div className="mb-6 flex items-start justify-between ha-bb pb-5">
                <div>
                  <h2 className="text-[15px] font-semibold tx-head">Register Personnel Profile</h2>
                  <p className="text-xs tx-muted mt-1">
                    Submit verified emergency response personnel into the central operations database.
                  </p>
                </div>
              </div>

              {submitMessage && (
                <div
                  className={`p-4 mb-6 rounded-xl border-l-4 text-sm font-medium tx-head ${
                    submitMessage.includes('expired') || submitMessage.includes('Unable')
                      ? 'border-l-red-500 bg-[var(--tile-red-bg)]'
                      : 'border-l-emerald-500 bg-[var(--tile-green-bg)]'
                  }`}
                >
                  {submitMessage}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <label htmlFor="FullName" className="block text-xs font-medium tx-strong mb-1.5">
                      Full Name <span className="text-[var(--primary)]">*</span>
                    </label>
                    <input
                      id="FullName"
                      name="FullName"
                      type="text"
                      required
                      className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head placeholder:tx-faint outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                      placeholder="e.g. Dinuka Perera"
                      value={formData.FullName}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div>
                    <label htmlFor="ContactNumber" className="block text-xs font-medium tx-strong mb-1.5">
                      Contact Number <span className="text-[var(--primary)]">*</span>
                    </label>
                    <input
                      id="ContactNumber"
                      name="ContactNumber"
                      type="tel"
                      required
                      className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head placeholder:tx-faint outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                      placeholder="e.g. 07X XXX XXXX"
                      value={formData.ContactNumber}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label htmlFor="Skills" className="block text-xs font-medium tx-strong mb-1.5">
                      Specialized Skills (Comma separated) <span className="text-[var(--primary)]">*</span>
                    </label>
                    <input
                      id="Skills"
                      name="Skills"
                      type="text"
                      required
                      className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head placeholder:tx-faint outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                      placeholder="e.g. Medical, Rescue, Logistics, Water Safety"
                      value={formData.Skills}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div>
                    <label htmlFor="Latitude" className="block text-xs font-medium tx-strong mb-1.5">
                      Operational Latitude <span className="text-[var(--primary)]">*</span>
                    </label>
                    <input
                      id="Latitude"
                      name="Latitude"
                      type="number"
                      step="any"
                      required
                      className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head placeholder:tx-faint outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                      placeholder="6.9271"
                      value={formData.Latitude}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div>
                    <label htmlFor="Longitude" className="block text-xs font-medium tx-strong mb-1.5">
                      Operational Longitude <span className="text-[var(--primary)]">*</span>
                    </label>
                    <input
                      id="Longitude"
                      name="Longitude"
                      type="number"
                      step="any"
                      required
                      className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head placeholder:tx-faint outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                      placeholder="79.8612"
                      value={formData.Longitude}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div className="flex items-center rounded-lg ha-card p-4 md:col-span-2">
                    <label className="flex items-center cursor-pointer select-none">
                      <div className="relative">
                        <input
                          name="IsAvailable"
                          type="checkbox"
                          className="sr-only"
                          checked={formData.IsAvailable}
                          onChange={handleInputChange}
                        />
                        <div
                          className={`w-9 h-5 rounded-full transition-colors ${
                            formData.IsAvailable ? 'bg-emerald-500' : 'bg-[var(--line-btn)]'
                          }`}
                        />
                        <div
                          className={`absolute left-0.5 top-0.5 bg-white w-4 h-4 rounded-full transition-transform shadow-sm ${
                            formData.IsAvailable ? 'transform translate-x-4' : ''
                          }`}
                        />
                      </div>
                      <div className="ml-4">
                        <span className="text-sm font-medium tx-head">
                          Immediate Deployment Availability
                        </span>
                        <p className="text-xs tx-muted mt-0.5">
                          Sets operational status to standby for field assignments.
                        </p>
                      </div>
                    </label>
                  </div>
                </div>

                <div className="flex items-center justify-end space-x-4 ha-bt pt-5">
                  <button
                    type="button"
                    onClick={() => setFormData(initialFormData)}
                    className="px-4 py-2 text-sm font-medium tx-muted hover:text-[var(--tx-head)] transition-colors"
                  >
                    Clear Fields
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex items-center rounded-lg bg-[var(--primary)] px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50"
                  >
                    <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                    </svg>
                    {isSubmitting ? 'Registering...' : 'Register Personnel'}
                  </button>
                </div>
              </form>
            </div>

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