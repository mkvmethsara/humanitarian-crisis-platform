import { useCallback, useEffect, useState } from 'react';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';
import { countUnresolvedCriticalRequests, normalizeRequestStatus } from '../utils/requestStatus';
import { getVolunteerMarkerIcon } from './OperationalMapLayers';
import '../context/useTheme';

interface Volunteer {
  id: number;
  userId?: string | null;
  fullName: string;
  profilePhotoUrl?: string | null;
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
  volunteerId?: string | null;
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

const resolveVolunteerPhotoUrl = (profilePhotoUrl: string | null | undefined) => {
  if (!profilePhotoUrl) return null;

  try {
    return new URL(profilePhotoUrl, axiosClient.defaults.baseURL ?? window.location.origin).toString();
  } catch {
    return null;
  }
};

function VolunteerAvatar({ fullName, profilePhotoUrl }: Pick<Volunteer, 'fullName' | 'profilePhotoUrl'>) {
  const [imageFailed, setImageFailed] = useState(false);
  const imageUrl = resolveVolunteerPhotoUrl(profilePhotoUrl);
  const initials = fullName.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((part) => part[0]).join('').toUpperCase() || '?';

  return (
    <div role='img' aria-label={`${fullName} avatar`} className='flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-teal-400/25 bg-teal-500/10 text-xs font-semibold text-teal-800 dark:text-teal-200'>
      {imageUrl && !imageFailed ? (
        <img src={imageUrl} alt='' onError={() => setImageFailed(true)} className='h-full w-full object-cover' />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
}

export default function VolunteerDashboard() {
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [criticalRequestsCount, setCriticalRequestsCount] = useState(0);
  const [activeDeploymentUserIds, setActiveDeploymentUserIds] = useState<string[] | null>(null);
  const [deploymentDataError, setDeploymentDataError] = useState<string | null>(null);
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
        const activeDeploymentIds = new Set(
          response.data
            .filter((request): request is CriticalRequest & { volunteerId: string } =>
              typeof request.volunteerId === 'string' &&
              ['ASSIGNED', 'ACKNOWLEDGED', 'EN ROUTE'].includes(normalizeRequestStatus(request.status)),
            )
            .map((request) => request.volunteerId.toLowerCase()),
        );
        setActiveDeploymentUserIds([...activeDeploymentIds]);
        setDeploymentDataError(null);
      } catch (error: unknown) {
        console.error('Unable to load critical request count:', error);
        setActiveDeploymentUserIds(null);
        setDeploymentDataError('Active deployment counts are unavailable because requests could not be loaded.');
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

  const activeDeploymentIdSet = new Set(activeDeploymentUserIds ?? []);
  const isActivelyDeployed = (volunteer: Volunteer) => {
    if (!volunteer.isVerified || !volunteer.userId) return false;
    return activeDeploymentIdSet.has(volunteer.userId.toLowerCase());
  };
  const isReadyForDeployment = (volunteer: Volunteer) =>
    volunteer.isVerified &&
    volunteer.isAvailable &&
    Boolean(volunteer.userId) &&
    !isActivelyDeployed(volunteer);
  const getVolunteerStatusLabel = (volunteer: Volunteer) => {
    if (!volunteer.isVerified) return 'Pending verification';
    if (isActivelyDeployed(volunteer)) return 'Deployed';
    if (isReadyForDeployment(volunteer)) return 'Available';
    return 'Unavailable';
  };

  const totalVolunteers = volunteers.length;
  const availableNow = volunteers.filter(isReadyForDeployment).length;
  const currentlyAssigned = activeDeploymentUserIds === null
    ? null
    : volunteers.filter(isActivelyDeployed).length;
  const specialistCount = volunteers.filter(
    (v) =>
      v.skills.toLowerCase().includes('medical') ||
      v.skills.toLowerCase().includes('rescue') ||
      v.skills.toLowerCase().includes('technical'),
  ).length;

  const kpiCards = [
    {
      label: 'Total volunteers',
      value: totalVolunteers.toLocaleString(),
      sub: 'Registered volunteers',
      subClass: 'tx-muted',
      valueClass: 'tx-head',
      glow: 'bg-teal-400/15',
    },
    {
      label: 'Available / standby',
      value: availableNow.toLocaleString(),
      sub: 'Ready for deployment',
      subClass: 'fg-teal',
      valueClass: 'tx-head',
      glow: 'bg-emerald-400/15',
    },
    {
      label: 'Active deployments',
      value: currentlyAssigned === null ? '—' : currentlyAssigned.toLocaleString(),
      sub: currentlyAssigned === null
        ? deploymentDataError ? 'Assignment data unavailable' : 'Loading assignments'
        : currentlyAssigned > 0 ? 'Assigned to active requests' : 'No active deployments',
      subClass: currentlyAssigned !== null && currentlyAssigned > 0 ? 'fg-amber' : 'tx-muted',
      valueClass: currentlyAssigned !== null && currentlyAssigned > 0 ? 'fg-amber' : 'tx-head',
      glow: 'bg-amber-400/15',
    },
    {
      label: 'Specialist personnel',
      value: specialistCount.toLocaleString(),
      sub: 'Medical & rescue',
      subClass: specialistCount > 0 ? 'fg-teal' : 'tx-muted',
      valueClass: 'tx-head',
      glow: 'bg-cyan-400/15',
    },
  ];

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="volunteers" criticalRequestsCount={criticalRequestsCount} />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Unified Top Header */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Volunteer operations</span>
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
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Volunteer operations</h1>
                <p className="tx-muted mt-1 text-sm">
                  Coordinate volunteer availability, skills, and indicative deployment locations.
                </p>
              </div>

              {availableNow > 0 && (
                <span className="ha-pill pill-teal inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium">
                  <span className="h-2 w-2 rounded-full bg-teal-400" aria-hidden="true" />
                  {availableNow} field ready
                </span>
              )}
            </div>

            {isLoading && (
              <div role="status" className="ha-card flex items-center gap-3 rounded-2xl px-5 py-4 text-sm tx-body">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" aria-hidden="true" />
                Loading volunteer records...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-700 dark:text-red-400">
                {errorMessage}
              </div>
            )}
            {deploymentDataError && (
              <div role="alert" className="rounded-2xl border border-amber-500/25 bg-amber-500/10 px-5 py-3.5 text-sm text-amber-800 dark:text-amber-300">
                {deploymentDataError}
              </div>
            )}

            {/* KPI Cards */}
            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {kpiCards.map((card) => (
                  <section
                    key={card.label}
                    className="ha-card ha-card-lift relative flex flex-col justify-between overflow-hidden rounded-3xl p-5"
                  >
                    <div aria-hidden="true" className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${card.glow}`} />
                    <p className="relative z-10 text-xs font-medium uppercase tracking-wider tx-muted">{card.label}</p>
                    <p className={`relative z-10 mt-3 text-3xl font-semibold leading-none tracking-tight tabular-nums ${card.valueClass}`}>
                      {card.value}
                    </p>
                    <p className={`relative z-10 mt-3 text-xs font-medium ${card.subClass}`}>{card.sub}</p>
                  </section>
                ))}
              </div>
            )}

            {/* Map + Readiness Queue */}
            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section className="ha-card ops-map flex h-[500px] flex-col overflow-hidden rounded-3xl lg:col-span-8">
                  <div className="ha-bb flex items-center justify-between px-6 py-4">
                    <div>
                      <h2 className="tx-head text-[15px] font-semibold">Indicative deployment map</h2>
                      <p className="tx-muted mt-0.5 text-xs">Geographic coordinates from verified registry</p>
                    </div>
                    <span className="ha-pill pill-teal inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                      {totalVolunteers} tracked
                    </span>
                  </div>

                  <div className="relative z-0 flex-1 w-full">
                    <MapContainer
                      center={[6.8412, 80.0034]}
                      zoom={10}
                      className="absolute inset-0 h-full w-full"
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
                            icon={getVolunteerMarkerIcon(isReadyForDeployment(volunteer))}
                          >
                            <Popup>
                              <div className="p-0.5 text-xs tx-body">
                                <div className="mb-1.5 text-sm font-semibold tx-head">{volunteer.fullName}</div>
                                <div className="mb-1">
                                  <span className="font-medium tx-muted">Tel: </span>
                                  {volunteer.contactNumber}
                                </div>
                                <div className="mb-2">
                                  <span className="font-medium tx-muted">Skills: </span>
                                  {volunteer.skills}
                                </div>
                                <span
                                  className={`ha-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                                    isReadyForDeployment(volunteer) ? 'pill-green' : isActivelyDeployed(volunteer) ? 'pill-amber' : 'pill-slate'
                                  }`}
                                >
                                  <span className={`h-1.5 w-1.5 rounded-full ${isReadyForDeployment(volunteer) ? 'bg-teal-400' : isActivelyDeployed(volunteer) ? 'bg-amber-400' : 'bg-slate-400'}`} />
                                  {getVolunteerStatusLabel(volunteer)}
                                </span>
                              </div>
                            </Popup>
                          </Marker>
                        ))}
                    </MapContainer>
                  </div>

                  <div className="ha-bt tx-body flex flex-wrap items-center justify-center gap-x-7 gap-y-2 px-6 py-3 text-xs">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-violet-500" />
                      {availableNow} Available / Standby
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-amber-500" />
                      {currentlyAssigned ?? '—'} Deployed
                    </span>
                  </div>
                </section>

                <section className="ha-card flex h-[500px] flex-col overflow-hidden rounded-3xl lg:col-span-4">
                  <div className="ha-bb flex items-center justify-between px-6 py-4">
                    <div>
                      <h2 className="tx-head text-[15px] font-semibold">Readiness queue</h2>
                      <p className="tx-muted mt-0.5 text-xs">Fast dispatch prioritization</p>
                    </div>
                    <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      {volunteers.length}
                    </span>
                  </div>

                  <div className="ops-scroll flex-1 space-y-2.5 overflow-y-auto p-4">
                    {volunteers.length === 0 ? (
                      <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                        <div className="tile-teal mb-3 flex h-12 w-12 items-center justify-center rounded-full">
                          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                            <circle cx="9" cy="8" r="3" />
                            <path d="M3 20a6 6 0 0 1 12 0M16 5.2a3 3 0 0 1 0 5.6M18 14.5A6 6 0 0 1 21 20" />
                          </svg>
                        </div>
                        <p className="tx-head text-sm font-medium">No volunteer records</p>
                        <p className="tx-muted mt-1 text-xs">Registered volunteers will appear here for quick dispatch.</p>
                      </div>
                    ) : (
                      volunteers.map((v) => {
                        const ready = isReadyForDeployment(v);
                        const deployed = isActivelyDeployed(v);
                        return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => handleViewDetails(v)}
                          className="ha-subcard flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-left"
                        >
                          <VolunteerAvatar fullName={v.fullName} profilePhotoUrl={v.profilePhotoUrl} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold tx-head">{v.fullName}</span>
                              <span className="shrink-0 font-mono text-[10px] tx-faint">#{v.id.toString().padStart(4, '0')}</span>
                            </div>
                            <div className="mt-1 truncate text-xs tx-muted">{v.skills || 'General response'}</div>
                          </div>
                          {ready ? (
                            <span className="ha-pill pill-green inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium">
                              <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                              Standby
                            </span>
                          ) : deployed ? (
                            <span className="ha-pill pill-amber inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium">
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                              Deployed
                            </span>
                          ) : (
                            <span className="ha-pill pill-slate inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium">
                              {getVolunteerStatusLabel(v)}
                            </span>
                          )}
                        </button>
                        );
                      })
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* Volunteer Registry & Roster Table */}
            {!isLoading && !errorMessage && (
              <section className="ha-card overflow-hidden rounded-3xl">
                <div className="ha-bb flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                  <div>
                    <h2 className="tx-head text-[15px] font-semibold">Volunteer registry &amp; roster</h2>
                    <p className="tx-muted mt-0.5 text-xs">
                      Showing {totalVolunteers} authorized operational field personnel
                    </p>
                  </div>
                  <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                    {totalVolunteers} {totalVolunteers === 1 ? 'volunteer' : 'volunteers'}
                  </span>
                </div>

                <div className="ops-scroll overflow-x-auto">
                  <table className="w-full min-w-[960px] text-left text-sm">
                    <thead className="ha-thead">
                      <tr>
                        <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Volunteer &amp; Contact</th>
                        <th className="tx-muted px-5 py-3 text-[11px] font-medium uppercase tracking-wider">Specialized Skills</th>
                        <th className="tx-muted px-5 py-3 text-[11px] font-medium uppercase tracking-wider">Verification</th>
                        <th className="tx-muted px-5 py-3 text-[11px] font-medium uppercase tracking-wider">Deployment Status</th>
                        <th className="tx-muted px-5 py-3 text-[11px] font-medium uppercase tracking-wider">Coordinates</th>
                        <th className="tx-muted px-6 py-3 text-right text-[11px] font-medium uppercase tracking-wider">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="ha-divide">
                      {volunteers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="tx-muted px-6 py-10 text-center text-sm">
                            No volunteers currently registered.
                          </td>
                        </tr>
                      ) : (
                        volunteers.map((volunteer) => (
                          <tr key={volunteer.id} className="ha-row group transition-colors duration-150">
                            <td className="px-6 py-4">
                              <div className='flex items-center gap-3'>
                                <VolunteerAvatar fullName={volunteer.fullName} profilePhotoUrl={volunteer.profilePhotoUrl} />
                                <div>
                                  <p className="tx-head text-sm font-medium transition-colors group-hover:text-[var(--primary)]">
                                    {volunteer.fullName}
                                  </p>
                                  <p className="mt-1 text-xs tx-muted">
                                    {volunteer.contactNumber ? (
                                      <a href={`tel:${volunteer.contactNumber}`} className="ha-link font-medium">
                                        {volunteer.contactNumber}
                                      </a>
                                    ) : (
                                      'No contact'
                                    )}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="px-5 py-4">
                              <div className="flex max-w-[260px] flex-wrap gap-1.5">
                                {volunteer.skills
                                  ? volunteer.skills.split(',').map((skill, index) => (
                                      <span
                                        key={`${skill}-${index}`}
                                        className="ha-pill pill-slate inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                                      >
                                        {skill.trim()}
                                      </span>
                                    ))
                                  : <span className="tx-faint text-xs">Not listed</span>}
                              </div>
                            </td>

                            <td className="px-5 py-4">
                              <span className={`ha-pill inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ${volunteer.isVerified ? 'pill-teal' : 'pill-amber'}`}>
                                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                {volunteer.isVerified ? 'Verified' : 'Pending Verification'}
                              </span>
                            </td>

                            <td className="px-5 py-4">
                              {isReadyForDeployment(volunteer) ? (
                                <span className="ha-pill pill-green inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium">
                                  <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                                  Standby (Available)
                                </span>
                              ) : isActivelyDeployed(volunteer) ? (
                                <span className="ha-pill pill-amber inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium">
                                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                                  Active (Deployed)
                                </span>
                              ) : (
                                <span className="ha-pill pill-slate inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium">
                                  {getVolunteerStatusLabel(volunteer)}
                                </span>
                              )}
                            </td>

                            <td className="px-5 py-4">
                              <div className="tx-strong text-xs font-medium">
                                {isActivelyDeployed(volunteer)
                                  ? 'Assigned to active request'
                                  : isReadyForDeployment(volunteer) ? 'Unassigned' : getVolunteerStatusLabel(volunteer)}
                              </div>
                              <div className="mt-1 font-mono text-[11px] tx-muted">
                                {volunteer.latitude.toFixed(4)}, {volunteer.longitude.toFixed(4)}
                              </div>
                            </td>

                            <td className="px-6 py-4 text-right">
                              <div className="flex flex-wrap justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={isVerifyingId === volunteer.id}
                                  onClick={() => void handleToggleVerification(volunteer)}
                                  className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50 ${
                                    volunteer.isVerified ? 'btn-amber' : 'btn-teal'
                                  }`}
                                >
                                  {isVerifyingId === volunteer.id
                                    ? 'Updating...'
                                    : volunteer.isVerified ? 'Revoke Verification' : 'Verify Volunteer'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleViewDetails(volunteer)}
                                  className="btn-ghost whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200"
                                >
                                  Details
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleViewActivityHistory(volunteer)}
                                  className="ha-pill pill-teal whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition hover:brightness-110"
                                >
                                  Activity History
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        </div>

        {/* Volunteer Details Modal */}
        {selectedVolunteer && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/65 p-6 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="volunteer-details-heading"
              className="ha-card w-full max-w-lg rounded-3xl p-6 shadow-2xl"
            >
              <div className="ha-bb flex items-start justify-between gap-4 pb-4">
                <div>
                  <p className="fg-teal text-xs font-medium uppercase tracking-wider">Volunteer profile</p>
                  <h2 id="volunteer-details-heading" className="mt-1 text-lg font-semibold tx-head">
                    {selectedVolunteer.fullName}
                  </h2>
                </div>
                <span className={`ha-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${selectedVolunteer.isVerified ? 'pill-teal' : 'pill-amber'}`}>
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  {selectedVolunteer.isVerified ? 'Verified' : 'Pending'}
                </span>
              </div>

              <dl className="ha-subcard mt-5 grid grid-cols-1 gap-4 rounded-2xl p-4 sm:grid-cols-2">
                <div>
                  <dt className="text-[11px] font-medium uppercase tracking-wider tx-muted">Contact</dt>
                  <dd className="mt-1 text-sm font-medium tx-head">{selectedVolunteer.contactNumber || 'Not provided'}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium uppercase tracking-wider tx-muted">Deployment status</dt>
                  <dd className="mt-1 text-sm font-medium tx-head">
                    {getVolunteerStatusLabel(selectedVolunteer)}
                  </dd>
                </div>
                {selectedVolunteer.certifications && (
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] font-medium uppercase tracking-wider tx-muted">Certifications</dt>
                    <dd className="mt-1 text-sm tx-body">{selectedVolunteer.certifications}</dd>
                  </div>
                )}
                <div className="sm:col-span-2">
                  <dt className="text-[11px] font-medium uppercase tracking-wider tx-muted">Specialized skills</dt>
                  <dd className="mt-2 flex flex-wrap gap-1.5">
                    {selectedVolunteer.skills
                      ? selectedVolunteer.skills.split(',').map((skill, index) => (
                          <span
                            key={`${skill}-${index}`}
                            className="ha-pill pill-slate inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                          >
                            {skill.trim()}
                          </span>
                        ))
                      : <span className="text-sm tx-head">Not provided</span>}
                  </dd>
                </div>
              </dl>

              <div className="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedVolunteer;
                    setSelectedVolunteer(null);
                    void handleViewActivityHistory(target);
                  }}
                  className="ha-pill pill-teal rounded-full px-4 py-2 text-xs font-medium transition hover:brightness-110"
                >
                  View Activity History
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedVolunteer(null)}
                  className="btn-ghost rounded-full px-4 py-2 text-xs font-medium"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Volunteer Activity Slide-over Drawer */}
        {activityVolunteer && (
          <div className="fixed inset-0 z-[1050] flex justify-end bg-slate-950/65 backdrop-blur-sm">
            <aside
              role="dialog"
              aria-modal="true"
              aria-labelledby="volunteer-activity-heading"
              className="ha-card flex h-full w-full max-w-xl flex-col rounded-l-3xl shadow-2xl"
            >
              <header className="ha-bb flex items-start justify-between gap-4 p-6">
                <div>
                  <p className="fg-teal text-xs font-medium uppercase tracking-wider">Volunteer activity</p>
                  <h2 id="volunteer-activity-heading" className="mt-1 text-lg font-semibold tx-head">
                    {activityVolunteer.fullName}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActivityVolunteer(null)}
                  className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium"
                >
                  Close
                </button>
              </header>

              <div className="ops-scroll flex-1 space-y-5 overflow-y-auto p-6">
                {isLoadingActivity && <p role="status" className="text-sm tx-muted">Loading activity history...</p>}
                {activityError && <p role="alert" className="fg-red text-sm">{activityError}</p>}
                {volunteerActivity && (
                  <>
                    <div className="grid grid-cols-2 gap-3.5">
                      <article className="ha-subcard rounded-2xl p-4">
                        <p className="text-[11px] font-medium uppercase tracking-wider tx-muted">Missions completed</p>
                        <p className="mt-2 text-2xl font-semibold tabular-nums tx-head">
                          {volunteerActivity.totalMissionsCompleted}
                        </p>
                      </article>
                      <article className="ha-subcard rounded-2xl p-4">
                        <p className="text-[11px] font-medium uppercase tracking-wider tx-muted">Hours logged</p>
                        <p className="mt-2 text-2xl font-semibold tabular-nums tx-head">
                          {Number(volunteerActivity.totalHoursLogged).toFixed(1)}
                        </p>
                      </article>
                    </div>
                    {volunteerActivity.completedMissions.length === 0 ? (
                      <p className="ha-subcard rounded-2xl p-5 text-sm tx-muted">
                        No completed missions recorded.
                      </p>
                    ) : (
                      <ol className="space-y-3">
                        {volunteerActivity.completedMissions.map((mission) => (
                          <li key={mission.id} className="ha-subcard rounded-2xl p-4">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <h3 className="text-sm font-semibold tx-head">{mission.title}</h3>
                                <p className="mt-1 text-xs tx-muted">
                                  {new Date(mission.completedAt).toLocaleString()}
                                </p>
                              </div>
                              <span className="ha-pill pill-teal shrink-0 rounded-full px-2.5 py-1 text-xs font-medium">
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