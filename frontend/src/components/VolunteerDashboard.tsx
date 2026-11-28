import { useCallback, useEffect, useState } from 'react';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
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

function VolunteerAvatar({
  fullName,
  profilePhotoUrl,
  size = 'sm',
  featured = false,
  onPhotoClick,
}: Pick<Volunteer, 'fullName' | 'profilePhotoUrl'> & {
  size?: 'sm' | 'popup' | 'modal';
  featured?: boolean;
  onPhotoClick?: () => void;
}) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const imageUrl = resolveVolunteerPhotoUrl(profilePhotoUrl);
  const initials = fullName.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((part) => part[0]).join('').toUpperCase() || '?';
  const sizeClasses = size === 'modal'
    ? 'h-[72px] w-[72px] text-lg'
    : size === 'popup' ? 'h-12 w-12 text-base' : 'h-10 w-10 text-xs';
  const avatarClasses = `flex ${sizeClasses} shrink-0 items-center justify-center overflow-hidden rounded-full border border-teal-400/25 bg-teal-500/10 font-semibold text-teal-800 dark:text-teal-200 ${featured ? 'ring-2 ring-teal-300/35' : ''}`;

  if (imageUrl && failedImageUrl !== imageUrl && onPhotoClick) {
    return (
      <button
        type="button"
        aria-label={`View ${fullName}'s full-size profile photo`}
        onClick={(event) => {
          event.stopPropagation();
          onPhotoClick();
        }}
        className={`${avatarClasses} cursor-zoom-in transition-transform duration-200 hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500`}
      >
        <img
          src={imageUrl}
          alt=""
          onError={() => setFailedImageUrl(imageUrl)}
          className="h-full w-full object-cover object-top"
        />
      </button>
    );
  }

  return (
    <div role="img" aria-label={`${fullName} avatar`} className={avatarClasses}>
      {imageUrl && failedImageUrl !== imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          onError={() => setFailedImageUrl(imageUrl)}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
}

function VolunteerMapPopupCard({
  volunteer,
  isReady,
  isDeployed,
  statusLabel,
  onViewProfile,
  onOpenPhoto,
}: {
  volunteer: Volunteer;
  isReady: boolean;
  isDeployed: boolean;
  statusLabel: string;
  onViewProfile: () => void;
  onOpenPhoto: () => void;
}) {
  const map = useMap();
  const isUnavailable = !isReady && !isDeployed && volunteer.isVerified;
  const compactStatus = isReady ? 'Standby' : isUnavailable ? 'Unavailable' : statusLabel;
  const statusClasses = isReady
    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
    : isDeployed || !volunteer.isVerified
      ? 'border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300'
      : 'border-slate-500/20 bg-slate-500/10 text-slate-700 dark:text-slate-300';
  const statusToneClass = isReady
    ? 'volunteer-status-ready'
    : isDeployed || !volunteer.isVerified
      ? 'volunteer-status-warning'
      : 'volunteer-status-neutral';
  const primarySkills = volunteer.skills.split(',').map((skill) => skill.trim()).filter(Boolean).join(', ');

  return (
    <>
      <style>{`
        .volunteer-map-popup .leaflet-popup-content-wrapper {
          padding: 0 !important;
          overflow: visible;
          border-radius: 14px;
          background: transparent !important;
          box-shadow: 0 12px 32px rgba(2, 6, 23, 0.3);
        }
        .volunteer-map-popup .leaflet-popup-content {
          width: 250px !important;
          margin: 0 !important;
          line-height: normal;
        }
        .volunteer-map-popup .leaflet-popup-tip-container {
          display: none;
        }
      `}</style>
      <article className="volunteer-map-glass relative w-[250px] rounded-xl p-3 text-slate-800">
        <button
          type="button"
          aria-label="Close volunteer popup"
          onClick={(event) => {
            event.stopPropagation();
            map.closePopup();
          }}
          className="absolute right-1.5 top-1 flex h-6 w-6 items-center justify-center rounded-full text-lg leading-none text-slate-500 transition hover:bg-slate-500/10 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        >
          ×
        </button>

        <div className="flex items-center gap-2.5 pr-4">
          <VolunteerAvatar
            fullName={volunteer.fullName}
            profilePhotoUrl={volunteer.profilePhotoUrl}
            size="popup"
            featured
            onPhotoClick={() => {
              map.closePopup();
              onOpenPhoto();
            }}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-1">
              <p className="volunteer-glass-value min-w-0 flex-1 break-words text-xs font-semibold leading-tight text-slate-900 drop-shadow-sm dark:text-white">
                {volunteer.fullName}
              </p>
              {volunteer.isVerified && (
                <span
                  title="Verified volunteer"
                  aria-label="Verified volunteer"
                  className="volunteer-glass-verified mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400"
                >
                  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
                    <path d="M10 1.8 16.8 4v5.1c0 4.2-2.7 7.3-6.8 9.1-4.1-1.8-6.8-4.9-6.8-9.1V4L10 1.8Z" stroke="currentColor" strokeWidth="1.5" />
                    <path d="m7 9.8 2 2 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              )}
            </div>
            <p className="volunteer-glass-muted mt-0.5 text-[9px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300/90">
              Field volunteer
            </p>
            <span className={`volunteer-map-status ${statusToneClass} mt-1 inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold ${statusClasses}`}>
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${isReady ? 'bg-emerald-500 shadow-[0_0_7px_rgba(16,185,129,0.8)]' : isDeployed || !volunteer.isVerified ? 'bg-amber-500' : 'bg-slate-500'}`} />
              <span className="truncate">{compactStatus}</span>
            </span>
          </div>
        </div>

        <div className="mt-2 space-y-1 border-t border-slate-200/80 pt-2 text-[10px] dark:border-white/10">
          <p className="volunteer-glass-value volunteer-map-value truncate text-slate-700 drop-shadow-sm dark:text-white" title={volunteer.contactNumber || 'Not provided'}>
            <span className="volunteer-glass-muted volunteer-map-label mr-1 font-medium text-slate-500 dark:text-slate-300/90">Phone</span>
            {volunteer.contactNumber || 'Not provided'}
          </p>
          <p className="volunteer-glass-value volunteer-map-value truncate text-slate-700 drop-shadow-sm dark:text-white" title={primarySkills || 'Not listed'}>
            <span className="volunteer-glass-muted volunteer-map-label mr-1 font-medium text-slate-500 dark:text-slate-300/90">Skills</span>
            {primarySkills || 'Not listed'}
          </p>
        </div>

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            map.closePopup();
            onViewProfile();
          }}
          className="volunteer-map-action mt-2.5 w-full rounded-lg border border-emerald-600/25 bg-emerald-600 px-3 py-1.5 text-[10px] font-semibold text-white transition hover:bg-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:border-emerald-400/25 dark:bg-emerald-500/90 dark:hover:bg-emerald-400"
        >
          View Details →
        </button>
      </article>
    </>
  );
}

const volunteerGlassThemeStyles = `
  .volunteer-details-backdrop {
    background: rgba(2, 8, 13, 0.48);
    backdrop-filter: blur(4px);
  }
  :root[data-theme="light"] .volunteer-details-backdrop {
    background: rgba(15, 23, 42, 0.16);
    backdrop-filter: blur(2px);
  }
  .volunteer-details-glass {
    --volunteer-glass-divider: rgba(148, 163, 184, 0.35);
    background: rgba(6, 19, 26, 0.72);
    backdrop-filter: blur(20px) saturate(140%);
    border: 1px solid rgba(45, 212, 191, 0.22);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.10);
    color: #f8fafc;
  }
  :root[data-theme="light"] .volunteer-details-glass {
    background: rgba(255, 255, 255, 0.92);
    backdrop-filter: blur(20px) saturate(140%);
    border-color: rgba(15, 23, 42, 0.14);
    --volunteer-glass-divider: rgba(15, 23, 42, 0.10);
    box-shadow: 0 20px 50px rgba(15, 23, 42, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.9);
    color: #0f172a;
  }
  :root[data-theme="dark"] .volunteer-details-glass {
    --volunteer-glass-divider: rgba(255, 255, 255, 0.1);
  }
  .volunteer-details-glass .divide-y > :not(:last-child) {
    border-bottom-color: var(--volunteer-glass-divider);
  }
  .volunteer-details-glass .border-t {
    border-top-color: var(--volunteer-glass-divider);
  }
  :root[data-theme="dark"] .volunteer-map-glass .border-t {
    border-top-color: rgba(255, 255, 255, 0.12);
  }
  .volunteer-details-header {
    background: linear-gradient(90deg, rgba(13, 148, 136, 0.34) 0%, rgba(15, 118, 110, 0.14) 65%, rgba(6, 19, 26, 0.10) 100%);
    border-bottom: 1px solid rgba(45, 212, 191, 0.16);
  }
  :root[data-theme="light"] .volunteer-details-header {
    background: linear-gradient(90deg, rgba(13, 148, 136, 0.14), rgba(20, 184, 166, 0.04) 65%, transparent);
    border-bottom-color: rgba(148, 163, 184, 0.35);
  }
  .volunteer-details-sheen {
    background: linear-gradient(135deg, rgba(255, 255, 255, 0.025) 0%, rgba(255, 255, 255, 0.008) 35%, rgba(20, 184, 166, 0.035) 100%);
  }
  :root[data-theme="light"] .volunteer-details-sheen {
    background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(20, 184, 166, 0.025));
  }
  .volunteer-details-glow {
    background: rgba(20, 184, 166, 0.08);
  }
  :root[data-theme="light"] .volunteer-details-glow {
    background: rgba(20, 184, 166, 0.035);
  }
  .volunteer-details-close,
  .volunteer-details-close-action {
    border: 1px solid rgba(148, 163, 184, 0.4);
    background: rgba(255, 255, 255, 0.5);
    color: #334155;
  }
  .volunteer-details-close:hover,
  .volunteer-details-close-action:hover {
    background: rgba(255, 255, 255, 0.8);
  }
  :root[data-theme="dark"] .volunteer-details-close,
  :root[data-theme="dark"] .volunteer-details-close-action {
    border-color: rgba(255, 255, 255, 0.15);
    background: rgba(255, 255, 255, 0.05);
    color: #f8fafc;
  }
  :root[data-theme="dark"] .volunteer-details-close:hover,
  :root[data-theme="dark"] .volunteer-details-close-action:hover {
    background: rgba(255, 255, 255, 0.1);
  }
  .volunteer-map-glass {
    background: rgba(6, 19, 26, 0.45);
    backdrop-filter: blur(16px) saturate(140%);
    border: 1px solid rgba(255, 255, 255, 0.2);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
    color: #f8fafc;
  }
  :root[data-theme="light"] .volunteer-map-glass {
    background: rgba(255, 255, 255, 0.92);
    border-color: rgba(15, 23, 42, 0.14);
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.8);
    color: #0f172a;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-value,
  :root[data-theme="light"] .volunteer-map-glass .volunteer-glass-value {
    color: #0f172a !important;
    text-shadow: none;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-muted,
  :root[data-theme="light"] .volunteer-map-glass .volunteer-glass-muted {
    color: #475569 !important;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-badge-teal,
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-skill {
    border-color: rgba(13, 148, 136, 0.35) !important;
    background: rgba(13, 148, 136, 0.12) !important;
    color: #0f766e !important;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-status.volunteer-status-ready,
  :root[data-theme="light"] .volunteer-map-glass .volunteer-map-status.volunteer-status-ready {
    border-color: rgba(13, 148, 136, 0.35) !important;
    background: rgba(13, 148, 136, 0.12) !important;
    color: #0f766e !important;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-status.volunteer-status-warning,
  :root[data-theme="light"] .volunteer-map-glass .volunteer-map-status.volunteer-status-warning {
    border-color: rgba(180, 83, 9, 0.32) !important;
    background: rgba(245, 158, 11, 0.12) !important;
    color: #b45309 !important;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-status.volunteer-status-neutral,
  :root[data-theme="light"] .volunteer-map-glass .volunteer-map-status.volunteer-status-neutral {
    border-color: rgba(71, 85, 105, 0.2) !important;
    background: rgba(71, 85, 105, 0.08) !important;
    color: #475569 !important;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-status-value.volunteer-status-ready {
    color: #0f766e !important;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-status-value.volunteer-status-warning {
    color: #b45309 !important;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-status-value.volunteer-status-neutral {
    color: #475569 !important;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-glass-verified {
    color: #0f766e !important;
  }
  :root[data-theme="light"] .volunteer-map-glass .volunteer-glass-verified {
    color: #0f766e !important;
  }
  :root[data-theme="light"] .volunteer-details-glass .volunteer-telemetry-accent {
    border-left-color: #0d9488;
  }
  :root[data-theme="light"] .volunteer-map-glass .border-t {
    border-top-color: rgba(15, 23, 42, 0.10);
  }
  :root[data-theme="light"] .volunteer-map-action {
    border-color: rgba(15, 118, 110, 0.35);
    background: #0f766e;
    color: #ffffff;
  }
  :root[data-theme="light"] .volunteer-map-action:hover {
    background: #115e59;
  }
  :root[data-theme="light"] .volunteer-activity-button {
    color: #0f172a !important;
  }
  .volunteer-details-open .volunteer-map-popup {
    display: none !important;
  }
  :root[data-theme="dark"] .volunteer-details-glass .text-slate-900,
  :root[data-theme="dark"] .volunteer-details-glass .text-slate-800,
  :root[data-theme="dark"] .volunteer-details-glass .text-slate-700,
  :root[data-theme="dark"] .volunteer-details-glass .text-slate-200,
  :root[data-theme="dark"] .volunteer-details-glass .text-slate-100,
  :root[data-theme="dark"] .volunteer-map-glass .text-slate-900,
  :root[data-theme="dark"] .volunteer-map-glass .text-slate-800,
  :root[data-theme="dark"] .volunteer-map-glass .text-slate-700 {
    color: #f8fafc !important;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
  }
  :root[data-theme="dark"] .volunteer-details-glass .text-slate-600,
  :root[data-theme="dark"] .volunteer-details-glass .text-slate-500,
  :root[data-theme="dark"] .volunteer-details-glass .text-slate-400,
  :root[data-theme="dark"] .volunteer-details-glass .text-slate-300,
  :root[data-theme="dark"] .volunteer-map-glass .text-slate-600,
  :root[data-theme="dark"] .volunteer-map-glass .text-slate-500,
  :root[data-theme="dark"] .volunteer-map-glass .text-slate-400,
  :root[data-theme="dark"] .volunteer-map-glass .text-slate-300 {
    color: #94a3b8 !important;
  }
  :root[data-theme="dark"] .volunteer-details-glass .text-teal-800,
  :root[data-theme="dark"] .volunteer-details-glass .text-teal-700,
  :root[data-theme="dark"] .volunteer-details-glass .text-emerald-800,
  :root[data-theme="dark"] .volunteer-details-glass .text-emerald-700,
  :root[data-theme="dark"] .volunteer-map-glass .text-teal-800,
  :root[data-theme="dark"] .volunteer-map-glass .text-teal-700,
  :root[data-theme="dark"] .volunteer-map-glass .text-emerald-800,
  :root[data-theme="dark"] .volunteer-map-glass .text-emerald-700 {
    color: #2dd4bf !important;
  }
  :root[data-theme="dark"] .volunteer-details-glass .text-amber-800,
  :root[data-theme="dark"] .volunteer-details-glass .text-amber-700,
  :root[data-theme="dark"] .volunteer-map-glass .text-amber-800,
  :root[data-theme="dark"] .volunteer-map-glass .text-amber-700 {
    color: #fbbf24 !important;
  }
`;

export default function VolunteerDashboard() {
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [criticalRequestsCount, setCriticalRequestsCount] = useState(0);
  const [activeDeploymentUserIds, setActiveDeploymentUserIds] = useState<string[] | null>(null);
  const [deploymentDataError, setDeploymentDataError] = useState<string | null>(null);
  const [selectedVolunteer, setSelectedVolunteer] = useState<Volunteer | null>(null);
  const [photoLightbox, setPhotoLightbox] = useState<{ url: string; fullName: string } | null>(null);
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

  useEffect(() => {
    if (!selectedVolunteer && !photoLightbox) return;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (photoLightbox) {
        setPhotoLightbox(null);
      } else {
        setSelectedVolunteer(null);
      }
    };

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [photoLightbox, selectedVolunteer]);

  const handleViewDetails = (volunteer: Volunteer) => {
    setSelectedVolunteer(volunteer);
  };

  const handleOpenVolunteerPhoto = (volunteer: Volunteer) => {
    const url = resolveVolunteerPhotoUrl(volunteer.profilePhotoUrl);
    if (url) {
      setPhotoLightbox({ url, fullName: volunteer.fullName });
    }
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

  const selectedVolunteerIsReady = selectedVolunteer
    ? isReadyForDeployment(selectedVolunteer)
    : false;
  const selectedVolunteerIsDeployed = selectedVolunteer
    ? isActivelyDeployed(selectedVolunteer)
    : false;
  const selectedVolunteerStatus = selectedVolunteer
    ? getVolunteerStatusLabel(selectedVolunteer)
    : '';
  const selectedVolunteerStatusTone = selectedVolunteerIsReady
    ? 'volunteer-status-ready'
    : selectedVolunteerIsDeployed || !selectedVolunteer?.isVerified
      ? 'volunteer-status-warning'
      : 'volunteer-status-neutral';
  const selectedVolunteerSkills = selectedVolunteer
    ? selectedVolunteer.skills.split(',').map((skill) => skill.trim()).filter(Boolean)
    : [];
  const selectedVolunteerCoordinates = selectedVolunteer &&
    Number.isFinite(selectedVolunteer.latitude) &&
    Number.isFinite(selectedVolunteer.longitude)
    ? `${selectedVolunteer.latitude.toFixed(4)}, ${selectedVolunteer.longitude.toFixed(4)}`
    : 'Unavailable';

  return (
    <div className={`ha-page flex h-screen overflow-hidden font-sans antialiased ${selectedVolunteer ? 'volunteer-details-open' : ''}`}>
      <style>{volunteerGlassThemeStyles}</style>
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
                            <Popup
                              closeButton={false}
                              minWidth={240}
                              maxWidth={270}
                              autoPan={true}
                              autoPanPadding={[24, 24]}
                              className="volunteer-map-popup"
                            >
                              <VolunteerMapPopupCard
                                volunteer={volunteer}
                                isReady={isReadyForDeployment(volunteer)}
                                isDeployed={isActivelyDeployed(volunteer)}
                                statusLabel={getVolunteerStatusLabel(volunteer)}
                                onViewProfile={() => handleViewDetails(volunteer)}
                                onOpenPhoto={() => handleOpenVolunteerPhoto(volunteer)}
                              />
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
          <div className="volunteer-details-backdrop fixed inset-0 z-[1000] overflow-y-auto">
            <div className="flex min-h-full flex-col items-center px-4 py-6 sm:px-6">
              <div className="my-auto w-full max-w-md">
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="volunteer-details-heading"
                  className="volunteer-details-glass relative isolate w-full overflow-hidden rounded-2xl backdrop-blur-2xl backdrop-saturate-150"
                >
                  <div aria-hidden="true" className="volunteer-details-glow pointer-events-none absolute -left-20 -top-24 z-0 h-72 w-72 rounded-full blur-3xl" />
                  <div
                    aria-hidden="true"
                    className="volunteer-details-sheen pointer-events-none absolute inset-0 z-[1]"
                  />
                  <div className="relative z-10">
                    <header className="volunteer-details-header flex items-center justify-between gap-4 px-5 py-3.5">
                      <h2 id="volunteer-details-heading" className="text-sm font-semibold tracking-wide text-slate-800 drop-shadow-sm">
                        Volunteer Details
                      </h2>
                      <button
                        type="button"
                        aria-label="Close volunteer details"
                        onClick={() => setSelectedVolunteer(null)}
                        className="volunteer-details-close flex h-8 w-8 items-center justify-center rounded-full text-xl leading-none transition"
                      >
                        ×
                      </button>
                    </header>

                    <div className="space-y-5 p-5">
                      <section className="flex items-center gap-4">
                        <VolunteerAvatar
                          fullName={selectedVolunteer.fullName}
                          profilePhotoUrl={selectedVolunteer.profilePhotoUrl}
                          size="modal"
                          featured
                          onPhotoClick={() => handleOpenVolunteerPhoto(selectedVolunteer)}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="volunteer-glass-value break-words text-base font-semibold leading-tight text-slate-900 drop-shadow-sm dark:text-white">
                              {selectedVolunteer.fullName}
                            </p>
                            {selectedVolunteer.isVerified && (
                              <span
                                title="Verified volunteer"
                                aria-label="Verified volunteer"
                                className="volunteer-glass-verified shrink-0 text-teal-700 dark:text-teal-300"
                              >
                                <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5" aria-hidden="true">
                                  <path d="M10 1.8 16.8 4v5.1c0 4.2-2.7 7.3-6.8 9.1-4.1-1.8-6.8-4.9-6.8-9.1V4L10 1.8Z" stroke="currentColor" strokeWidth="1.5" />
                                  <path d="m7 9.8 2 2 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              </span>
                            )}
                          </div>
                          <p className="volunteer-glass-muted mt-1 text-[11px] text-slate-500 dark:text-slate-300/90">
                            Field Volunteer · #{selectedVolunteer.id.toString().padStart(4, '0')}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {selectedVolunteer.isVerified && (
                              <span className="volunteer-glass-badge-teal rounded-full border border-teal-500/20 bg-teal-500/10 px-2 py-0.5 text-[9px] font-semibold text-teal-800 dark:text-teal-300">
                                Verified
                              </span>
                            )}
                            {selectedVolunteerIsReady ? (
                              <>
                                <span className="volunteer-glass-badge-teal volunteer-glass-status volunteer-status-ready inline-flex items-center gap-1 rounded-full border border-teal-500/20 bg-teal-500/10 px-2 py-0.5 text-[9px] font-semibold text-teal-800 dark:text-teal-300">
                                  <span className="h-1.5 w-1.5 rounded-full bg-teal-500 shadow-[0_0_7px_rgba(20,184,166,0.8)]" />
                                  Standby
                                </span>
                                <span className="volunteer-glass-badge-teal rounded-full border border-emerald-500/20 bg-emerald-500/5 px-2 py-0.5 text-[9px] font-medium text-emerald-800 dark:text-emerald-300">
                                  Available
                                </span>
                              </>
                            ) : (
                              <span className={`volunteer-glass-status ${selectedVolunteerStatusTone} inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold ${
                                selectedVolunteerIsDeployed || !selectedVolunteer.isVerified
                                  ? 'border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                                  : 'border-slate-500/20 bg-slate-500/10 text-slate-700 dark:text-slate-300'
                              }`}>
                                <span className={`h-1.5 w-1.5 rounded-full ${selectedVolunteerIsDeployed || !selectedVolunteer.isVerified ? 'bg-amber-500' : 'bg-slate-500'}`} />
                                {selectedVolunteerStatus}
                              </span>
                            )}
                          </div>
                        </div>
                      </section>

                      <div className="grid gap-x-8 sm:grid-cols-2">
                        <dl className="divide-y divide-slate-200/70 dark:divide-white/10">
                          <div className="py-2.5">
                            <dt className="volunteer-glass-muted text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300/90">Name</dt>
                            <dd className="volunteer-glass-value mt-1 break-words text-xs font-medium text-slate-800 drop-shadow-sm dark:text-white">
                              {selectedVolunteer.fullName}
                            </dd>
                          </div>
                          <div className="py-2.5">
                            <dt className="volunteer-glass-muted text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300/90">Contact</dt>
                            <dd className="volunteer-glass-value mt-1 break-words text-xs text-slate-800 drop-shadow-sm dark:text-white">
                              {selectedVolunteer.contactNumber || 'Not provided'}
                            </dd>
                          </div>
                        </dl>
                        <dl className="divide-y divide-slate-200/70 dark:divide-white/10">
                          <div className="py-2.5">
                            <dt className="volunteer-glass-muted text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300/90">Status</dt>
                            <dd className={`volunteer-glass-status-value ${selectedVolunteerStatusTone} mt-1 text-xs font-semibold ${
                              selectedVolunteerIsReady
                                ? 'text-teal-700 dark:text-teal-300'
                                : selectedVolunteerIsDeployed || !selectedVolunteer.isVerified
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-slate-700 dark:text-slate-300'
                            }`}>
                              {selectedVolunteerIsReady ? 'Standby (Available)' : selectedVolunteerStatus}
                            </dd>
                          </div>
                          <div className="py-2.5">
                            <dt className="volunteer-glass-muted text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300/90">Certifications</dt>
                            <dd className="volunteer-glass-value mt-1 break-words text-xs text-slate-800 drop-shadow-sm dark:text-white">
                              {selectedVolunteer.certifications?.trim() || 'None listed'}
                            </dd>
                          </div>
                        </dl>
                        <dl className="divide-y divide-slate-200/70 dark:divide-white/10 sm:col-span-2">
                          <div className="py-2.5">
                            <dt className="volunteer-glass-muted text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300/90">Skills</dt>
                            <dd className="mt-1.5 flex flex-wrap gap-1.5">
                              {selectedVolunteerSkills.length > 0 ? selectedVolunteerSkills.map((skill, index) => (
                                <span
                                  key={`${skill}-${index}`}
                                  className="volunteer-glass-skill rounded-full border border-teal-500/15 bg-teal-500/5 px-2 py-0.5 text-[10px] font-medium text-slate-700 drop-shadow-sm dark:text-white"
                                >
                                  {skill}
                                </span>
                              )) : (
                                <span className="volunteer-glass-muted text-xs text-slate-500 dark:text-slate-300/90">None listed</span>
                              )}
                            </dd>
                          </div>
                        </dl>
                      </div>

                      <section aria-label="Operational telemetry" className="grid grid-cols-2 gap-4 border-t border-slate-200/70 pt-4 dark:border-white/10">
                        <div className="volunteer-telemetry-accent border-l-2 border-teal-400/80 pl-3">
                          <p className="volunteer-glass-muted text-[9px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300/90">GPS Coordinates</p>
                          <p className="volunteer-glass-value mt-1 font-mono text-[11px] font-medium text-slate-800 drop-shadow-sm dark:text-white">
                            {selectedVolunteerCoordinates}
                          </p>
                        </div>
                        <div className="volunteer-telemetry-accent border-l-2 border-teal-400/80 pl-3">
                          <p className="volunteer-glass-muted text-[9px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-300/90">Registry ID</p>
                          <p className="volunteer-glass-value mt-1 font-mono text-[11px] font-semibold text-slate-800 drop-shadow-sm dark:text-white">
                            #{selectedVolunteer.id.toString().padStart(4, '0')}
                          </p>
                        </div>
                      </section>

                      <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200/70 pt-4 dark:border-white/10">
                        <button
                          type="button"
                          onClick={() => {
                            const target = selectedVolunteer;
                            setSelectedVolunteer(null);
                            void handleViewActivityHistory(target);
                          }}
                          className="volunteer-activity-button rounded-full bg-gradient-to-r from-teal-400 to-emerald-400 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-teal-500/20 transition hover:brightness-110"
                        >
                          View Activity History
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedVolunteer(null)}
                          className="volunteer-details-close-action rounded-full px-4 py-2 text-xs font-medium transition"
                        >
                          Close
                        </button>
                      </footer>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {photoLightbox && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${photoLightbox.fullName} profile photo`}
            onClick={() => setPhotoLightbox(null)}
            className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/90 p-5 backdrop-blur-md"
          >
            <button
              type="button"
              aria-label="Close full-size profile photo"
              onClick={() => setPhotoLightbox(null)}
              className="absolute right-5 top-5 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 text-2xl leading-none text-white transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              ×
            </button>
            <img
              src={photoLightbox.url}
              alt={`${photoLightbox.fullName} profile photo`}
              onClick={(event) => event.stopPropagation()}
              className="max-h-[85vh] max-w-[90vw] rounded-2xl object-contain shadow-2xl shadow-black/50"
            />
            <p className="absolute bottom-5 left-1/2 -translate-x-1/2 text-sm font-medium text-white/85">
              {photoLightbox.fullName}
            </p>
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