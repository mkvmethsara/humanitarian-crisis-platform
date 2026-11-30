import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import axios from 'axios';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import { RequestStatusBadge } from './RequestStatus';
import AiDecisionReviewControl, { type AiDecisionAuditLog } from './AiDecisionReviewControl';
import AiRationalePopover from './AiRationalePopover';
import CaseTimelineModal from './CaseTimelineModal';
import { countUnresolvedCriticalRequests, normalizeRequestStatus } from '../utils/requestStatus';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import { useSignalR } from '../hooks/useSignalR';
import '../context/useTheme';
import {
  initialMapLayerVisibility,
  MapLayerToggles,
  OperationalMapOverlays,
  RoutePolyline,
  getActiveDeploymentUserIds,
  getRequestMarkerIcon,
  type CalculatedRoute,
  type MapLayerKey,
  type MapLayerVisibility,
  type MapOperationalZone,
  type MapServiceCentre,
  type MapShelter,
  type MapVolunteer,
} from './OperationalMapLayers';

interface AssistanceRequest {
  id: string;
  title: string;
  crisisType: string;
  predictedCategory?: string | null;
  priorityScore?: number;
  isSuspicious?: boolean;
  anomalyReason?: string | null;
  confidence?: number;
  rationale?: string | null;
  aiRecommendation?: string | null;
  aiConfidence?: number | null;
  aiRationale?: string | null;
  severity: number | string;
  Location?: string;
  location?: string;
  latitude: number;
  longitude: number;
  contactNumber: string | null;
  description?: string;
  evidenceFileUrl?: string | null;
  evidenceFileName?: string | null;
  evidenceContentType?: string | null;
  volunteerId?: string | null;
  status?: number | string;
  assignmentStatus?: string | null;
  acceptedAt?: string | null;
  completedAt?: string | null;
  completionNotes?: string | null;
  hoursLogged?: number | null;
  isEscalated?: boolean;
  escalationReason?: string | null;
  escalatedAt?: string | null;
  mergedIntoRequestId?: string | null;
  createdAt?: string;
}

const resolveEvidenceUrl = (fileUrl: string) =>
  new URL(fileUrl, axiosClient.defaults.baseURL ?? window.location.origin).toString();

const resolveVolunteerPhotoUrl = (fileUrl: string | null | undefined) => {
  if (!fileUrl) return null;

  try {
    return new URL(fileUrl, axiosClient.defaults.baseURL ?? window.location.origin).toString();
  } catch {
    return null;
  }
};

interface Volunteer {
  id: number;
  userId: string | null;
  fullName: string;
  contactNumber: string | null;
  skills: string | null;
  isAvailable: boolean;
  isVerified: boolean;
  latitude: number;
  longitude: number;
}

interface VolunteerProfile {
  id: number;
  fullName: string;
  contactNumber: string;
  skills: string;
  certifications: string | null;
  isAvailable: boolean;
  availableDays: string | null;
  availableShift: string | null;
  profilePhotoUrl: string | null;
  latitude: number;
  longitude: number;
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

const availableDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const availableShifts = [
  'Morning (06:00-14:00)',
  'Afternoon (14:00-22:00)',
  'Night (22:00-06:00)',
  '24/7 On-Call',
];
const maxProfilePhotoSize = 5 * 1024 * 1024;
const allowedProfilePhotoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

function VolunteerProfilePhotoPreview({
  fullName,
  profilePhotoUrl,
}: {
  fullName: string;
  profilePhotoUrl: string | null | undefined;
}) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const imageUrl = resolveVolunteerPhotoUrl(profilePhotoUrl);
  const initials = fullName.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((part) => part[0]).join('').toUpperCase() || '?';

  return (
    <div
      role="img"
      aria-label={`${fullName} profile photo`}
      className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-teal-400/25 bg-teal-500/10 text-lg font-semibold text-teal-800 dark:text-teal-200"
    >
      {imageUrl && failedImageUrl !== imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          onError={() => setFailedImageUrl(imageUrl)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
}

interface ResourceMatchResult {
  assistanceRequestId: string;
  requestSummary: {
    id: string;
    title: string;
    description: string;
    crisisType: string;
    severity: string;
    latitude: number;
    longitude: number;
  };
  recommendedVolunteers: {
    id: number;
    fullName: string;
    skills: string;
    distanceKm?: number;
    distance?: number;
    matchScore: number;
    matchReason: string;
    constraintBreakdown?: {
      skillMatch: boolean;
      matchingSkills: string[];
      workloadAvailable: boolean;
      activeAssignmentCount: number;
      proximityStatus: string;
      distanceKm: number;
    };
  }[];
  recommendedInventoryItems: {
    id: string;
    name: string;
    category: string;
    quantity: number;
    location: string;
    matchScore: number;
    matchReason: string;
    allocatedQuantity?: number;
    availableQuantity?: number;
    minimumThreshold?: number;
    unit?: string;
    constraintBreakdown?: {
      stockAvailable: boolean;
      availableQuantity: number;
      requestedQuantity: number;
      proximityStatus: string;
      thresholdSafe: boolean;
      quantityAfterAllocation: number;
      minimumThreshold: number;
    };
  }[];
  recommendedShelters: {
    id: number;
    name: string;
    distanceKm: number;
    remainingCapacity: number;
    suitabilityMatchScore: number;
    matchScore: number;
    matchingNeeds: string[];
    matchReason: string;
  }[];
  requestedQuantity: number;
  alternatives: {
    type: string;
    title: string;
    explanation: string;
    actionLabel: string;
    inventoryItemId?: string | null;
    quantity: number;
    items: {
      inventoryItemId: string;
      name: string;
      quantity: number;
      location: string;
    }[];
    tradeoffs: string[];
  }[];
}

type SeverityFilter = 'all' | number;
type AssignmentStatus = 'Assigned' | 'Acknowledged' | 'En Route' | 'Resolved';
type RequestActionStatus = AssignmentStatus | 'Closed';
type StatusNotification = { type: 'success' | 'error'; message: string };
type TaskTab = 'assignments' | 'available' | 'completed';
type PriorityQueueSort = 'priority' | 'latest' | 'oldest' | 'severity';
type RecentLogSort = 'default' | 'latest' | 'oldest' | 'priority' | 'severity';
type CaseQuickFilter = 'all' | 'open' | 'overdue' | 'escalated' | 'unresolved' | 'closed';
type NavigationFilter = 'high-priority' | 'unassigned' | null;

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
  1: '#2dd4bf',
  2: '#f59e0b',
  3: '#ef4444',
};

const OVERDUE_THRESHOLD_MS = 2 * 60 * 60 * 1000;

const panelClass = 'ha-card rounded-3xl';
const metricValueClass = 'relative z-10 mt-3 text-3xl font-semibold leading-none tracking-tight tabular-nums tx-head';
const inputClass =
  'w-full rounded-full border border-[var(--line-btn)] bg-[var(--surface-2)] px-4 py-2.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';
const textareaClass =
  'w-full rounded-2xl border border-[var(--line-btn)] bg-[var(--surface-2)] p-3.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';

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

const getGoogleMapsDirectionsUrl = (request: AssistanceRequest): string | null => {
  const [latitude, longitude] = getRequestPosition(request);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving`;
};

const formatCoordinates = ([lat, lng]: [number, number]) =>
  `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lng).toFixed(4)}°${lng >= 0 ? 'E' : 'W'}`;

const formatRequestId = (id: string) => `REQ-${id}`;
const formatShortRequestId = (id: string) =>
  id.length > 10 ? `REQ-${id.slice(0, 8).toUpperCase()}` : `REQ-${id}`;
const assignedRouteKey = (requestId: string) => `assigned:${requestId}`;

const parseUtcTimestamp = (timestamp?: string | null): Date | null => {
  if (!timestamp) return null;
  const trimmed = timestamp.trim();
  if (!trimmed) return null;

  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = /^\d{4}-\d{2}-\d{2}T/.test(trimmed) && !hasTimezone
    ? `${trimmed}Z`
    : trimmed;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatLocalTimestamp = (timestamp?: string | null) => {
  const date = parseUtcTimestamp(timestamp);
  if (!date) return 'Timestamp unavailable';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

const formatRelativeTimestamp = (timestamp?: string | null) => {
  const date = parseUtcTimestamp(timestamp);
  if (!date) return 'Unknown';
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (elapsedSeconds < 60) return 'just now';
  const elapsedMinutes = Math.floor(elapsedSeconds / 60);
  if (elapsedMinutes < 60) return `${elapsedMinutes}m ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours}h ago`;
  const elapsedDays = Math.floor(elapsedHours / 24);
  if (elapsedDays < 30) return `${elapsedDays}d ago`;
  const elapsedMonths = Math.floor(elapsedDays / 30);
  if (elapsedMonths < 12) return `${elapsedMonths}mo ago`;
  return `${Math.floor(elapsedMonths / 12)}y ago`;
};

const recommendedVolunteerRouteKey = (requestId: string, volunteerId: number) =>
  `recommended-volunteer:${requestId}:${volunteerId}`;
const recommendedShelterRouteKey = (requestId: string, shelterId: number) =>
  `recommended-shelter:${requestId}:${shelterId}`;

function RouteSummary({ route }: { route: CalculatedRoute }) {
  return (
    <p className="mt-2 text-[11px] tx-body">
      Road distance: {route.distanceKm.toFixed(1)} km · ETA: {route.durationMinutes.toFixed(0)} mins
      {' · Source: '}{route.source}
    </p>
  );
}

export default function RequestsDashboard() {
  const { userRole, userId, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  useSignalR();
  const isFieldVolunteer = userRole.toLowerCase() === 'fieldvolunteer';
  const isCoordinator = userRole.toLowerCase() === 'coordinator';
  const handleVolunteerSignOut = () => {
    logout();
    navigate('/login', { replace: true });
  };
  const token = localStorage.getItem('jwt');
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [aiDecisionAuditLogs, setAiDecisionAuditLogs] = useState<AiDecisionAuditLog[]>([]);
  const [aiDecisionAuditError, setAiDecisionAuditError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(token !== null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : 'Your session has expired. Please log in to view requests.',
  );
  const [volunteerError, setVolunteerError] = useState<string | null>(null);
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [timelineRequest, setTimelineRequest] = useState<{ id: string; title: string } | null>(null);
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [priorityQueueSort, setPriorityQueueSort] = useState<PriorityQueueSort>('priority');
  const [recentLogSort, setRecentLogSort] = useState<RecentLogSort>('default');
  const [caseFilter, setCaseFilter] = useState<CaseQuickFilter>('unresolved');
  const [escalateRequest, setEscalateRequest] = useState<AssistanceRequest | null>(null);
  const [escalationReason, setEscalationReason] = useState('');
  const [mergeRequest, setMergeRequest] = useState<AssistanceRequest | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [caseActionError, setCaseActionError] = useState<string | null>(null);
  const [assignmentStatuses, setAssignmentStatuses] = useState<Record<string, AssignmentStatus>>({});
  const [taskTab, setTaskTab] = useState<TaskTab>('assignments');
  const [volunteerProfile, setVolunteerProfile] = useState<VolunteerProfile | null>(null);
  const [volunteerActivity, setVolunteerActivity] = useState<VolunteerActivity | null>(null);
  const [isLoadingVolunteerActivity, setIsLoadingVolunteerActivity] = useState(false);
  const [volunteerActivityError, setVolunteerActivityError] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [isUploadingProfilePhoto, setIsUploadingProfilePhoto] = useState(false);
  const [profilePhotoError, setProfilePhotoError] = useState<string | null>(null);
  const [coordinateDrafts, setCoordinateDrafts] = useState({ latitude: '', longitude: '' });
  const [mobileVolunteerTab, setMobileVolunteerTab] = useState<'missions' | 'profile'>('missions');
  const [isLocatingBase, setIsLocatingBase] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedMission, setSelectedMission] = useState<AssistanceRequest | null>(null);
  const [resourceMatchRequestId, setResourceMatchRequestId] = useState<string | null>(null);
  const [resourceMatchResult, setResourceMatchResult] = useState<ResourceMatchResult | null>(null);
  const [isLoadingResourceMatches, setIsLoadingResourceMatches] = useState(false);
  const [resourceMatchError, setResourceMatchError] = useState<string | null>(null);
  const [recommendedShelterId, setRecommendedShelterId] = useState<number | null>(null);
  const [recommendingShelterId, setRecommendingShelterId] = useState<number | null>(null);
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [selectedVolunteerIds, setSelectedVolunteerIds] = useState<Record<string, string>>({});
  const [notification, setNotification] = useState<StatusNotification | null>(null);
  const [updatingStatusByRequest, setUpdatingStatusByRequest] = useState<Record<string, boolean>>({});
  const [declineRequestId, setDeclineRequestId] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [completionRequestId, setCompletionRequestId] = useState<string | null>(null);
  const [completionNotesDraft, setCompletionNotesDraft] = useState('');
  const [hoursLoggedDraft, setHoursLoggedDraft] = useState('');
  const [completionFormError, setCompletionFormError] = useState<string | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [priorityQueueFocus, setPriorityQueueFocus] = useState<{
    nonce: number;
    position: [number, number];
  } | null>(null);
  const priorityQueueFocusNonce = useRef(0);
  const [mapShelters, setMapShelters] = useState<MapShelter[]>([]);
  const [mapServiceCentres, setMapServiceCentres] = useState<MapServiceCentre[]>([]);
  const [mapVolunteers, setMapVolunteers] = useState<MapVolunteer[]>([]);
  const [operationalZones, setOperationalZones] = useState<MapOperationalZone[]>([]);
  const [mapLayers, setMapLayers] = useState<MapLayerVisibility>(initialMapLayerVisibility);
  const [mapDataError, setMapDataError] = useState<string | null>(null);
  const [calculatedRoute, setCalculatedRoute] = useState<CalculatedRoute | null>(null);
  const [routeResultsByTarget, setRouteResultsByTarget] = useState<Record<string, CalculatedRoute>>({});
  const [routeErrorsByTarget, setRouteErrorsByTarget] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!map || !priorityQueueFocus) return;

    const targetZoom = Math.min(18, map.getMaxZoom() || 18);
    map.flyTo(priorityQueueFocus.position, targetZoom, { duration: 0.8 });
  }, [map, priorityQueueFocus]);

  const routerState = location.state && typeof location.state === 'object' && !Array.isArray(location.state)
    ? location.state as Record<string, unknown>
    : {};
  const routerFilter = typeof routerState.filter === 'string' ? routerState.filter : null;
  const routerRequestIds = Array.isArray(routerState.requestIds)
    ? routerState.requestIds.filter((requestId): requestId is string => typeof requestId === 'string')
    : [];
  const navigationSelectedRequestId = typeof routerState.selectedRequestId === 'string'
    ? routerState.selectedRequestId
    : routerRequestIds[0] ?? null;
  const hasNavigationContext =
    ['high-priority', 'unassigned', 'unresolved', 'request'].includes(routerFilter ?? '') ||
    navigationSelectedRequestId !== null;
  const navigationFilter: NavigationFilter =
    routerFilter === 'high-priority' || routerFilter === 'unassigned' ? routerFilter : null;
  const activeCaseFilter = hasNavigationContext
    ? routerFilter === 'request' || !routerFilter ? 'all' : 'unresolved'
    : caseFilter;
  const activeSelectedRequestId = hasNavigationContext
    ? navigationSelectedRequestId
    : selectedRequestId;

  const clearNavigationContext = () => {
    if (location.state) {
      navigate(location.pathname, { replace: true, state: null });
    }
  };
  const [activeRouteTarget, setActiveRouteTarget] = useState<string | null>(null);
  const [calculatingRouteTarget, setCalculatingRouteTarget] = useState<string | null>(null);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);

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

  const fetchAiDecisionAuditLogs = useCallback(async (signal?: AbortSignal) => {
    if (!token || !isCoordinator) {
      return;
    }

    try {
      const response = await axiosClient.get<{ auditLogs: AiDecisionAuditLog[] }>('/AiDecisionAuditLogs', {
        signal,
      });
      setAiDecisionAuditLogs(response.data.auditLogs);
      setAiDecisionAuditError(null);
    } catch (error: unknown) {
      if (axios.isCancel(error)) {
        return;
      }

      console.error('Unable to load AI decision audit logs:', error);
      setAiDecisionAuditError('Unable to load AI governance data. Please try again.');
    }
  }, [isCoordinator, token]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchRequests(controller.signal);
    return () => controller.abort();
  }, [fetchRequests]);

  useEffect(() => {
    const handleRequestUpdate = () => {
      void fetchRequests();
    };
    window.addEventListener('ha:request-updated', handleRequestUpdate);
    return () => window.removeEventListener('ha:request-updated', handleRequestUpdate);
  }, [fetchRequests]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchAiDecisionAuditLogs(controller.signal);
    return () => controller.abort();
  }, [fetchAiDecisionAuditLogs]);

  useEffect(() => {
    const controller = new AbortController();
    const fetchOperationalLayers = async () => {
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

    void fetchOperationalLayers();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!isFieldVolunteer || !token) {
      return;
    }

    const controller = new AbortController();
    const fetchVolunteerProfile = async () => {
      try {
        const response = await axiosClient.get<VolunteerProfile>('/volunteers/me', {
          signal: controller.signal,
        });
        setVolunteerProfile(response.data);
        setCoordinateDrafts({
          latitude: String(response.data.latitude),
          longitude: String(response.data.longitude),
        });
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }
        console.error('Unable to load volunteer profile:', error);
        setProfileError('Unable to load your volunteer profile. Please try again.');
      }
    };

    void fetchVolunteerProfile();
    return () => controller.abort();
  }, [isFieldVolunteer, token]);

  useEffect(() => {
    const volunteerId = volunteerProfile?.id;
    if (!isFieldVolunteer || taskTab !== 'completed' || !volunteerId) {
      return;
    }

    const controller = new AbortController();
    const fetchVolunteerActivity = async () => {
      setIsLoadingVolunteerActivity(true);
      setVolunteerActivityError(null);
      try {
        const response = await axiosClient.get<VolunteerActivity>(
          `/volunteers/${volunteerId}/activity`,
          { signal: controller.signal },
        );
        setVolunteerActivity(response.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }
        console.error('Unable to load volunteer activity history:', error);
        setVolunteerActivityError('Unable to load completed task history. Please try again.');
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingVolunteerActivity(false);
        }
      }
    };

    void fetchVolunteerActivity();
    return () => controller.abort();
  }, [isFieldVolunteer, taskTab, volunteerProfile?.id]);

  useEffect(() => {
    if (!notification) {
      return;
    }

    const timer = window.setTimeout(() => setNotification(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notification]);

  useEffect(() => {
    if (!resourceMatchRequestId) {
      return;
    }

    const controller = new AbortController();
    const fetchResourceMatches = async () => {
      setIsLoadingResourceMatches(true);
      setResourceMatchError(null);
      setResourceMatchResult(null);
      setRecommendedShelterId(null);

      try {
        const response = await axiosClient.get<ResourceMatchResult>(
          `/ResourceMatching/${resourceMatchRequestId}`,
          { signal: controller.signal },
        );
        setResourceMatchResult(response.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }

        console.error('Unable to load resource recommendations:', error);
        const responseData = axios.isAxiosError(error) ? error.response?.data : null;
        const responseMessage =
          typeof responseData === 'string'
            ? responseData
            : responseData && typeof responseData === 'object' && 'message' in responseData
              ? String(responseData.message)
              : null;
        setResourceMatchError(responseMessage || 'Unable to load recommendations. Please try again.');
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingResourceMatches(false);
        }
      }
    };

    void fetchResourceMatches();
    return () => controller.abort();
  }, [resourceMatchRequestId]);

  useEffect(() => {
    if (isFieldVolunteer || !token) {
      return;
    }

    const controller = new AbortController();

    const fetchVolunteers = async () => {
      try {
        const response = await axiosClient.get<Volunteer[]>('/volunteers', {
          signal: controller.signal,
        });

        const fetchedVolunteers = Array.isArray(response.data) ? response.data : [];
        setMapVolunteers(fetchedVolunteers);
        setVolunteers(fetchedVolunteers.filter((volunteer) => Boolean(volunteer.userId)));
        setVolunteerError(null);
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }

        setMapVolunteers([]);
        setVolunteers([]);
        const permissionDenied = axios.isAxiosError(error) &&
          [401, 403].includes(error.response?.status ?? 0);
        if (isCoordinator) {
          console.error('Unable to load volunteers:', error);
          setVolunteerError(
            'Unable to load volunteers for dispatch. Request triage and map view remain available.',
          );
        } else if (!permissionDenied) {
          console.error('Unable to load volunteers for the live map:', error);
        }
      }
    };

    void fetchVolunteers();
    return () => controller.abort();
  }, [isCoordinator, isFieldVolunteer, token]);

  const handleDispatch = async (requestId: string, volunteerId: string) => {
    const request = requests.find((candidate) => candidate.id === requestId);
    if (!request || ['RESOLVED', 'CLOSED'].includes(normalizeRequestStatus(request.status))) {
      setNotification({ type: 'error', message: 'Resolved or closed requests cannot be dispatched.' });
      return;
    }

    if (!volunteerId) {
      setNotification({ type: 'error', message: 'Select a volunteer before dispatching.' });
      return;
    }

    try {
      const response = await axiosClient.put(
        `/assistancerequests/${requestId}/dispatch`,
        { volunteerId },
      );
      if (response.status !== 200) {
        throw new Error('Dispatch request did not succeed.');
      }
      setRequests((currentRequests) =>
        currentRequests.map((request) =>
          request.id === requestId
            ? {
                ...request,
                volunteerId,
                status: 'Assigned',
                assignmentStatus: 'PendingAcceptance',
                acceptedAt: null,
              }
            : request,
        ),
      );
      setNotification({ type: 'success', message: 'Volunteer dispatched successfully. Request marked as Assigned.' });
      setSelectedVolunteerIds((currentSelections) => {
        const nextSelections = { ...currentSelections };
        delete nextSelections[requestId];
        return nextSelections;
      });
    } catch (error: unknown) {
      console.error('Unable to dispatch volunteer:', error);
      setNotification({ type: 'error', message: 'Unable to dispatch volunteer. Please try again.' });
    }
  };

  const handleAcceptTask = async (requestId: string) => {
    if (updatingStatusByRequest[requestId]) {
      return;
    }

    setUpdatingStatusByRequest((current) => ({ ...current, [requestId]: true }));
    try {
      await axiosClient.post(`/assistancerequests/${requestId}/accept`);
      await fetchRequests();
      setNotification({ type: 'success', message: 'Task accepted. You can now update its progress.' });
    } catch (error: unknown) {
      console.error(`Unable to accept task ${requestId}:`, error);
      setNotification({ type: 'error', message: 'Unable to accept this task. Please try again.' });
    } finally {
      setUpdatingStatusByRequest((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
    }
  };

  const handleDeclineTask = async (requestId: string, reason: string) => {
    if (updatingStatusByRequest[requestId]) {
      return false;
    }

    setUpdatingStatusByRequest((current) => ({ ...current, [requestId]: true }));
    try {
      await axiosClient.post(`/assistancerequests/${requestId}/decline`, { reason });
      await fetchRequests();
      setNotification({ type: 'success', message: 'Task declined and returned to the coordinator queue.' });
      return true;
    } catch (error: unknown) {
      console.error(`Unable to decline task ${requestId}:`, error);
      setNotification({ type: 'error', message: 'Unable to decline this task. Please try again.' });
      return false;
    } finally {
      setUpdatingStatusByRequest((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
    }
  };

  const saveVolunteerProfile = async (
    event?: FormEvent<HTMLFormElement>,
    isAvailable = volunteerProfile?.isAvailable ?? false,
  ) => {
    event?.preventDefault();
    if (!volunteerProfile || isSavingProfile || isUploadingProfilePhoto) {
      return;
    }

    const latitudeText = coordinateDrafts.latitude.trim();
    const longitudeText = coordinateDrafts.longitude.trim();
    const latitude = Number(latitudeText);
    const longitude = Number(longitudeText);
    if (!latitudeText || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      setProfileError('Enter a valid latitude between -90 and 90.');
      setProfileSaved(false);
      return;
    }
    if (!longitudeText || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      setProfileError('Enter a valid longitude between -180 and 180.');
      setProfileSaved(false);
      return;
    }

    setIsSavingProfile(true);
    setProfileError(null);
    setProfileSaved(false);
    try {
      const response = await axiosClient.put<VolunteerProfile>('/volunteers/me', {
        skills: volunteerProfile.skills,
        certifications: volunteerProfile.certifications,
        latitude,
        longitude,
        isAvailable,
        availableDays: volunteerProfile.availableDays,
        availableShift: volunteerProfile.availableShift,
        profilePhotoUrl: volunteerProfile.profilePhotoUrl,
      });
      setVolunteerProfile(response.data);
      setCoordinateDrafts({
        latitude: String(response.data.latitude),
        longitude: String(response.data.longitude),
      });
      setProfileSaved(true);
    } catch (error: unknown) {
      console.error('Unable to save volunteer profile:', error);
      setProfileError('Unable to save your profile. Please try again.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const uploadVolunteerProfilePhoto = async (file: File) => {
    if (!volunteerProfile || isSavingProfile || isUploadingProfilePhoto) {
      return;
    }

    setIsUploadingProfilePhoto(true);
    setProfilePhotoError(null);
    setProfileSaved(false);
    try {
      const photoFormData = new FormData();
      photoFormData.append('file', file);
      const response = await axiosClient.post<{ url: string }>('/Volunteers/photo', photoFormData);
      if (typeof response.data?.url !== 'string' || !response.data.url.trim()) {
        throw new Error('Photo upload did not return a URL.');
      }

      const profilePhotoUrl = response.data.url.trim();
      setVolunteerProfile((currentProfile) =>
        currentProfile ? { ...currentProfile, profilePhotoUrl } : currentProfile,
      );
    } catch (error: unknown) {
      console.error('Unable to upload volunteer profile photo:', error);
      const responseData = axios.isAxiosError(error) ? error.response?.data : null;
      const responseMessage =
        typeof responseData === 'string'
          ? responseData
          : responseData && typeof responseData === 'object' && 'message' in responseData
            ? String(responseData.message)
            : null;
      setProfilePhotoError(responseMessage || 'Unable to upload your profile photo. Please try again.');
    } finally {
      setIsUploadingProfilePhoto(false);
    }
  };

  const handleProfilePhotoSelected = (input: HTMLInputElement) => {
    const selectedFile = input.files?.[0] ?? null;
    input.value = '';
    if (!selectedFile) return;
    setProfileSaved(false);

    if (!allowedProfilePhotoTypes.has(selectedFile.type)) {
      setProfilePhotoError('Choose a JPG, JPEG, PNG, or WEBP image.');
      return;
    }
    if (selectedFile.size === 0) {
      setProfilePhotoError('Choose a non-empty image file.');
      return;
    }
    if (selectedFile.size > maxProfilePhotoSize) {
      setProfilePhotoError('Profile photos must be 5 MB or smaller.');
      return;
    }

    setProfilePhotoError(null);
    void uploadVolunteerProfilePhoto(selectedFile);
  };

  const useCurrentGps = () => {
    if (!navigator.geolocation) {
      setLocationError('Location services are not supported by this browser.');
      return;
    }

    setIsLocatingBase(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoordinateDrafts({
          latitude: position.coords.latitude.toFixed(5),
          longitude: position.coords.longitude.toFixed(5),
        });
        setProfileError(null);
        setProfileSaved(false);
        setIsLocatingBase(false);
      },
      (error) => {
        const messages: Record<number, string> = {
          1: 'Location permission was denied. Allow location access and try again.',
          2: 'Your current location could not be determined. Try again outdoors.',
          3: 'Finding your location timed out. Please try again.',
        };
        setLocationError(messages[error.code] ?? 'Unable to get your current location.');
        setIsLocatingBase(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };

  const toggleAvailableDay = (day: string) => {
    setVolunteerProfile((currentProfile) => {
      if (!currentProfile) {
        return currentProfile;
      }
      const selectedDays = (currentProfile.availableDays ?? '')
        .split(',')
        .map((selectedDay) => selectedDay.trim())
        .filter(Boolean);
      const nextDays = selectedDays.includes(day)
        ? selectedDays.filter((selectedDay) => selectedDay !== day)
        : [...selectedDays, day];
      return {
        ...currentProfile,
        availableDays: availableDays.filter((availableDay) => nextDays.includes(availableDay)).join(', '),
      };
    });
    setProfileSaved(false);
  };

  const handleAlternativeAction = async (alternative: ResourceMatchResult['alternatives'][number]) => {
    try {
      if (alternative.type === 'PartnerEscalation' && alternative.inventoryItemId) {
        await axiosClient.post(
          `/Inventory/${encodeURIComponent(alternative.inventoryItemId)}/request-partner-assistance`,
          {
            partnerOrganizationName: 'Humanitarian Partner Network',
            partnerOrganizationId: null,
            notes: alternative.explanation,
          },
        );
        setNotification({ type: 'success', message: 'Partner assistance request submitted.' });
        return;
      }

      if (alternative.type === 'CrossSkilledVolunteer') {
        setNotification({
          type: 'success',
          message: 'Cross-skilled volunteer alternative marked for review.',
        });
        return;
      }

      if (alternative.items.length > 0) {
        for (const item of alternative.items) {
          await axiosClient.post(
            `/Inventory/${encodeURIComponent(item.inventoryItemId)}/allocate`,
            { quantity: item.quantity, notes: alternative.explanation },
          );
        }
        setNotification({
          type: 'success',
          message: alternative.type === 'PartialSplitFulfillment'
            ? 'Split fulfillment allocation submitted.'
            : 'Substitute resource allocation submitted.',
        });
        if (resourceMatchRequestId) {
          const response = await axiosClient.get<ResourceMatchResult>(
            `/ResourceMatching/${resourceMatchRequestId}`,
          );
          setResourceMatchResult(response.data);
        }
      }
    } catch (error: unknown) {
      console.error('Unable to apply alternative allocation:', error);
      const responseData = axios.isAxiosError(error) ? error.response?.data : null;
      const responseMessage =
        typeof responseData === 'string'
          ? responseData
          : responseData && typeof responseData === 'object' && 'message' in responseData
            ? String(responseData.message)
            : null;
      setNotification({
        type: 'error',
        message: responseMessage || 'Unable to apply the alternative allocation.',
      });
    }
  };

  const handleShelterRecommendation = async (shelterId: number) => {
    if (!resourceMatchRequestId || recommendingShelterId !== null) {
      return;
    }

    setRecommendingShelterId(shelterId);
    try {
      await axiosClient.post(
        `/ResourceMatching/${resourceMatchRequestId}/shelters/${shelterId}/recommend`,
      );
      setRecommendedShelterId(shelterId);
      setNotification({
        type: 'success',
        message: 'Shelter recommendation recorded. Capacity has not been reserved.',
      });
    } catch (error: unknown) {
      console.error(`Unable to recommend shelter ${shelterId}:`, error);
      setNotification({
        type: 'error',
        message: 'Unable to record this shelter recommendation. Please try again.',
      });
    } finally {
      setRecommendingShelterId(null);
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
      await fetchAiDecisionAuditLogs();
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

  const handleEscalateCase = async () => {
    if (!escalateRequest || !escalationReason.trim()) {
      setCaseActionError('Escalation reason is required.');
      return;
    }
    try {
      await axiosClient.post(`/assistancerequests/${escalateRequest.id}/escalate`, {
        reason: escalationReason.trim(),
      });
      setRequests((current) => current.map((request) =>
        request.id === escalateRequest.id
          ? { ...request, isEscalated: true, escalationReason: escalationReason.trim(), severity: 3 }
          : request));
      setEscalateRequest(null);
      setEscalationReason('');
      setCaseActionError(null);
    } catch (error: unknown) {
      setCaseActionError(axios.isAxiosError(error)
        ? String(error.response?.data?.message ?? 'Unable to escalate case.')
        : 'Unable to escalate case.');
    }
  };

  const handleMergeCase = async () => {
    if (!mergeRequest || !mergeTargetId) {
      setCaseActionError('Select an active target request.');
      return;
    }
    try {
      await axiosClient.post(`/assistancerequests/${mergeRequest.id}/merge`, {
        targetRequestId: mergeTargetId,
      });
      setRequests((current) => current.map((request) =>
        request.id === mergeRequest.id
          ? { ...request, status: 'Closed', mergedIntoRequestId: mergeTargetId }
          : request));
      setMergeRequest(null);
      setMergeTargetId('');
      setCaseActionError(null);
    } catch (error: unknown) {
      setCaseActionError(axios.isAxiosError(error)
        ? String(error.response?.data?.message ?? 'Unable to merge case.')
        : 'Unable to merge case.');
    }
  };

  const handleAiDecisionReviewed = (updatedLog: AiDecisionAuditLog) => {
    setAiDecisionAuditLogs((currentLogs) =>
      currentLogs.map((log) => log.id === updatedLog.id ? updatedLog : log),
    );
    if (updatedLog.humanDecision === 'Modified' && updatedLog.finalDecisionValue) {
      const severity = severityValues[updatedLog.finalDecisionValue];
      if (severity !== undefined) {
        setRequests((currentRequests) =>
          currentRequests.map((request) =>
            request.id === updatedLog.assistanceRequestId ? { ...request, severity } : request,
          ),
        );
      }
    }
  };

  const pendingAiLogByRequest = useMemo(() => {
    const pendingLogs = new Map<string, AiDecisionAuditLog>();
    for (const log of aiDecisionAuditLogs) {
      if (log.humanDecision === 'Pending' && !pendingLogs.has(log.assistanceRequestId)) {
        pendingLogs.set(log.assistanceRequestId, log);
      }
    }
    return pendingLogs;
  }, [aiDecisionAuditLogs]);

  const activeRequests = useMemo(
    () =>
      requests.filter((request) => {
        const status = normalizeRequestStatus(request.status);
        return status !== 'RESOLVED' && status !== 'CLOSED';
      }),
    [requests],
  );
  const activeDeploymentUserIds = useMemo(() => getActiveDeploymentUserIds(requests), [requests]);

  const criticalRequestsCount = countUnresolvedCriticalRequests(requests);

  const severityCounts = useMemo(
    () =>
      [3, 2, 1, 0].map((severity) => ({
        severity,
        count: activeRequests.filter((request) => getNumericSeverity(request.severity) === severity).length,
      })),
    [activeRequests],
  );

  const priorityQueue = useMemo(
    () => [...activeRequests].sort((a, b) => {
      if (priorityQueueSort === 'latest') {
        return (parseUtcTimestamp(b.createdAt)?.getTime() ?? 0) - (parseUtcTimestamp(a.createdAt)?.getTime() ?? 0);
      }
      if (priorityQueueSort === 'oldest') {
        return (parseUtcTimestamp(a.createdAt)?.getTime() ?? Number.MAX_SAFE_INTEGER) -
          (parseUtcTimestamp(b.createdAt)?.getTime() ?? Number.MAX_SAFE_INTEGER);
      }
      if (priorityQueueSort === 'severity') {
        return getNumericSeverity(b.severity) - getNumericSeverity(a.severity) ||
          (parseUtcTimestamp(b.createdAt)?.getTime() ?? 0) - (parseUtcTimestamp(a.createdAt)?.getTime() ?? 0);
      }
      return (b.priorityScore ?? 0) - (a.priorityScore ?? 0) ||
        getNumericSeverity(b.severity) - getNumericSeverity(a.severity) ||
        a.id.localeCompare(b.id);
    }).slice(0, 6),
    [activeRequests, priorityQueueSort],
  );

  const filteredRequests =
    hasNavigationContext || severityFilter === 'all'
      ? requests
      : requests.filter((request) => getNumericSeverity(request.severity) === severityFilter);

  const isUnresolvedCase = (request: AssistanceRequest) =>
    !['RESOLVED', 'CLOSED'].includes(normalizeRequestStatus(request.status));
  const isOverdueCase = (request: AssistanceRequest) =>
    Boolean(request.createdAt) &&
    isUnresolvedCase(request) &&
    Date.now() - new Date(request.createdAt!).getTime() > OVERDUE_THRESHOLD_MS;

  const caseFilteredRequests = filteredRequests.filter((request) => {
    if (!isCoordinator) return true;
    if (navigationFilter === 'high-priority') {
      return isUnresolvedCase(request) && getNumericSeverity(request.severity) >= 2;
    }
    if (navigationFilter === 'unassigned') {
      return isUnresolvedCase(request) && !request.volunteerId;
    }
    if (activeCaseFilter === 'open' || activeCaseFilter === 'unresolved') return isUnresolvedCase(request);
    if (activeCaseFilter === 'escalated') return Boolean(request.isEscalated);
    if (activeCaseFilter === 'overdue') return isOverdueCase(request);
    if (activeCaseFilter === 'closed') return normalizeRequestStatus(request.status) === 'CLOSED';
    return true;
  });

  const isAssignedTask = (request: AssistanceRequest) =>
    Boolean(request.volunteerId) ||
    ['ASSIGNED', 'ACKNOWLEDGED', 'EN ROUTE', 'RESOLVED', 'CLOSED'].includes(normalizeRequestStatus(request.status)) ||
    Boolean(assignmentStatuses[request.id] && assignmentStatuses[request.id] !== 'Assigned');

  const isOwnAssignment = (request: AssistanceRequest) =>
    Boolean(userId) &&
    Boolean(request.volunteerId) &&
    request.volunteerId?.toLowerCase() === userId.toLowerCase();

  const baseDisplayedRequests = isFieldVolunteer
    ? taskTab === 'completed'
      ? []
      : caseFilteredRequests.filter((request) => taskTab === 'assignments'
          ? isOwnAssignment(request) &&
            !['RESOLVED', 'CLOSED'].includes(normalizeRequestStatus(request.status))
          : !isAssignedTask(request))
    : caseFilteredRequests;

  const displayedRequests = [...baseDisplayedRequests].sort((a, b) => {
    if (recentLogSort === 'latest') {
      return (parseUtcTimestamp(b.createdAt)?.getTime() ?? 0) - (parseUtcTimestamp(a.createdAt)?.getTime() ?? 0);
    }
    if (recentLogSort === 'oldest') {
      return (parseUtcTimestamp(a.createdAt)?.getTime() ?? Number.MAX_SAFE_INTEGER) -
        (parseUtcTimestamp(b.createdAt)?.getTime() ?? Number.MAX_SAFE_INTEGER);
    }
    if (recentLogSort === 'priority') {
      return (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
    }
    if (recentLogSort === 'severity') {
      return getNumericSeverity(b.severity) - getNumericSeverity(a.severity);
    }
    return 0;
  });

  const selectedRequest = requests.find((request) => request.id === activeSelectedRequestId) ?? null;
  const selectedAssignedVolunteer = selectedRequest
    ? volunteers.find((volunteer) =>
        volunteer.userId?.toLowerCase() === selectedRequest.volunteerId?.toLowerCase())
    : undefined;
  const availableVolunteers = useMemo(
    () => volunteers.filter((volunteer) => volunteer.isVerified && volunteer.isAvailable && volunteer.userId),
    [volunteers],
  );
  const latestAiDecisionByRequest = useMemo(() => {
    const logsByRequest = new Map<string, AiDecisionAuditLog>();
    for (const log of aiDecisionAuditLogs) {
      if (!logsByRequest.has(log.assistanceRequestId)) {
        logsByRequest.set(log.assistanceRequestId, log);
      }
    }
    return logsByRequest;
  }, [aiDecisionAuditLogs]);

  const focusRequest = (request: AssistanceRequest, flyTo = true) => {
    clearNavigationContext();
    setSelectedRequestId(request.id);
    setCalculatedRoute(null);
    setActiveRouteTarget(null);
    if (flyTo) {
      map?.flyTo(getRequestPosition(request), Math.max(map.getZoom(), 11), { duration: 0.8 });
    }
  };

  const focusPriorityQueueRequest = (request: AssistanceRequest) => {
    focusRequest(request, false);

    if (
      typeof request.latitude !== 'number' ||
      typeof request.longitude !== 'number' ||
      !Number.isFinite(request.latitude) ||
      !Number.isFinite(request.longitude) ||
      request.latitude < -90 ||
      request.latitude > 90 ||
      request.longitude < -180 ||
      request.longitude > 180
    ) {
      return;
    }

    priorityQueueFocusNonce.current += 1;
    setPriorityQueueFocus({
      nonce: priorityQueueFocusNonce.current,
      position: [request.latitude, request.longitude],
    });
  };

  const resetMapView = () => {
    clearNavigationContext();
    setSelectedRequestId(null);
    setCalculatedRoute(null);
    setActiveRouteTarget(null);
    map?.flyTo(mapCenter, 7, { duration: 0.8 });
  };

  const toggleMapLayer = (key: MapLayerKey) =>
    setMapLayers((current) => ({ ...current, [key]: !current[key] }));

  const calculateRouteForTarget = async (
    targetKey: string,
    from: [number, number],
    to: [number, number],
  ) => {
    const coordinates = [...from, ...to];
    if (coordinates.some((coordinate) => !Number.isFinite(coordinate)) ||
        from[0] < -90 || from[0] > 90 || to[0] < -90 || to[0] > 90 ||
        from[1] < -180 || from[1] > 180 || to[1] < -180 || to[1] > 180) {
      const message = 'Valid locations are required to calculate this route.';
      setRouteErrorsByTarget((current) => ({ ...current, [targetKey]: message }));
      return;
    }

    setCalculatingRouteTarget(targetKey);
    setIsCalculatingRoute(true);
    setActiveRouteTarget(targetKey);
    setRouteErrorsByTarget((current) => {
      const next = { ...current };
      delete next[targetKey];
      return next;
    });
    try {
      const response = await axiosClient.get<CalculatedRoute>('/routing/route', {
        params: {
          fromLat: from[0],
          fromLng: from[1],
          toLat: to[0],
          toLng: to[1],
        },
      });
      setCalculatedRoute(response.data);
      setRouteResultsByTarget((current) => ({ ...current, [targetKey]: response.data }));
      if (map && response.data.polyline.length > 0) {
        map.fitBounds(
          L.latLngBounds(response.data.polyline.map(([latitude, longitude]) => L.latLng(latitude, longitude))),
          { padding: [40, 40], maxZoom: 12 },
        );
      }
    } catch (error: unknown) {
      console.error(`Unable to calculate route for ${targetKey}:`, error);
      const message = 'Unable to calculate this route. Please try again.';
      setRouteErrorsByTarget((current) => ({ ...current, [targetKey]: message }));
    } finally {
      setCalculatingRouteTarget(null);
      setIsCalculatingRoute(false);
    }
  };

  const calculateVolunteerRoute = async (request: AssistanceRequest) => {
    const volunteer = volunteers.find((candidate) =>
      candidate.userId?.toLowerCase() === request.volunteerId?.toLowerCase());
    if (!volunteer) {
      setRouteErrorsByTarget((current) => ({
        ...current,
        [assignedRouteKey(request.id)]: 'The assigned volunteer location is not available.',
      }));
      return;
    }

    await calculateRouteForTarget(
      assignedRouteKey(request.id),
      [volunteer.latitude, volunteer.longitude],
      [request.latitude, request.longitude],
    );
  };

  const handleStatusChange = async (
    requestId: string,
    status: RequestActionStatus,
    completion?: { completionNotes: string; hoursLogged: number | null },
  ): Promise<boolean> => {
    if (
      updatingStatusByRequest[requestId] ||
      normalizeRequestStatus(requests.find((request) => request.id === requestId)?.status) === 'CLOSED'
    ) {
      return false;
    }

    setUpdatingStatusByRequest((current) => ({ ...current, [requestId]: true }));
    try {
      const requestStatus = status === 'Resolved'
        ? {
            status,
            completionNotes: completion?.completionNotes ?? null,
            hoursLogged: completion?.hoursLogged ?? null,
          }
        : status;
      const response = await axiosClient.put(`/Requests/${requestId}/status`, requestStatus, {
        headers: { 'Content-Type': 'application/json' },
      });
      if (response.status !== 200) {
        throw new Error(`Status update returned HTTP ${response.status}.`);
      }

      setRequests((currentRequests) =>
        currentRequests.map((request) => request.id === requestId ? { ...request, status } : request),
      );
      if (status !== 'Closed') {
        setAssignmentStatuses((currentStatuses) => ({
          ...currentStatuses,
          [requestId]: status,
        }));
      }

      await fetchRequests();
      setNotification({ type: 'success', message: `Request status updated to ${status}.` });
      return true;
    } catch (error: unknown) {
      console.error(`Unable to update request ${requestId} status to ${status}:`, error);
      setNotification({ type: 'error', message: 'Unable to update the request status. Please try again.' });
      return false;
    } finally {
      setUpdatingStatusByRequest((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
    }
  };

  const openCompletionForm = (requestId: string) => {
    setCompletionRequestId(requestId);
    setCompletionNotesDraft('');
    setHoursLoggedDraft('');
    setCompletionFormError(null);
  };

  const submitCompletion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!completionRequestId) {
      return;
    }

    const hoursLogged = hoursLoggedDraft.trim() ? Number(hoursLoggedDraft) : null;
    if (hoursLogged !== null && (!Number.isFinite(hoursLogged) || hoursLogged < 0)) {
      setCompletionFormError('Hours spent must be a non-negative number.');
      return;
    }

    const updated = await handleStatusChange(completionRequestId, 'Resolved', {
      completionNotes: completionNotesDraft.trim(),
      hoursLogged,
    });
    if (updated) {
      setCompletionRequestId(null);
      setCompletionNotesDraft('');
      setHoursLoggedDraft('');
    }
  };

  const submitDecline = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!declineRequestId || !declineReason.trim()) {
      return;
    }

    const declined = await handleDeclineTask(declineRequestId, declineReason.trim());
    if (declined) {
      setDeclineRequestId(null);
      setDeclineReason('');
    }
  };

  const getMarkerIcon = (severityNumber: number | string) => getRequestMarkerIcon(severityNumber);
  const selectedMissionDirectionsUrl = selectedMission
    ? getGoogleMapsDirectionsUrl(selectedMission)
    : null;

  return (
    <div className="ha-page flex h-screen min-w-0 overflow-hidden font-sans antialiased">
      <Sidebar activeTab="requests" criticalRequestsCount={criticalRequestsCount} />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-hidden">
        {/* Top bar */}
        <header className="ha-header sticky top-0 z-10 flex h-16 min-w-0 shrink-0 items-center justify-between px-4 md:px-8">
          <div className="tx-muted flex min-w-0 items-center gap-2 truncate text-[13px] md:block md:gap-0 md:overflow-visible md:text-clip md:whitespace-normal">
            <span className="ha-sb-logo flex h-7 w-7 shrink-0 items-center justify-center rounded-full md:hidden" aria-hidden="true">
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            </span>
            <span>Human Aid</span>
            <span className="tx-faint mx-1.5 hidden md:inline">/</span>
            <span className="tx-head hidden truncate font-medium md:inline">{isFieldVolunteer ? 'Active field missions' : 'Assistance requests'}</span>
          </div>
          <div className="flex min-w-0 shrink-0 items-center gap-2 md:gap-3">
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

        <div className={`ops-scroll min-w-0 flex-1 overflow-auto px-4 py-4 md:px-8 md:py-7 ${isFieldVolunteer ? 'pb-24 md:pb-7' : ''}`}>
          <div className="mx-auto max-w-[1400px] space-y-6">
            {/* Title */}
            <div className={`${isFieldVolunteer ? 'hidden md:flex' : 'flex'} flex-wrap items-end justify-between gap-4`}>
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">
                  {isFieldVolunteer ? 'Active field missions' : 'Assistance requests'}
                </h1>
                <p className="tx-muted mt-1 text-sm">
                  {isFieldVolunteer
                    ? 'Coordinate and update your assigned field missions.'
                    : 'Review incoming requests, adjust severity, and coordinate dispatch.'}
                </p>
              </div>

              {isFieldVolunteer && (
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <Link
                    to="/"
                    className="btn-teal rounded-full px-4 py-2 text-xs font-medium transition-all duration-200"
                  >
                    Report Field Incident
                  </Link>
                  <label className="ha-card flex cursor-pointer items-center gap-3 rounded-full px-4 py-2 transition">
                    <span className="tx-head text-xs font-medium">Duty Status</span>
                    <span className={`text-xs font-semibold ${volunteerProfile?.isAvailable ? 'fg-teal' : 'tx-muted'}`}>
                      {volunteerProfile?.isAvailable ? 'Online' : 'Offline'}
                    </span>
                    <input
                      type="checkbox"
                      checked={volunteerProfile?.isAvailable ?? false}
                      disabled={!volunteerProfile || isSavingProfile || isUploadingProfilePhoto}
                      onChange={(event) => void saveVolunteerProfile(undefined, event.target.checked)}
                      className="peer sr-only"
                      aria-label="Toggle duty status"
                    />
                    <span
                      aria-hidden="true"
                      className={`relative h-5 w-9 rounded-full transition-colors ${volunteerProfile?.isAvailable ? 'bg-teal-500/80' : 'bg-[var(--line-btn)]'} after:absolute after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform ${volunteerProfile?.isAvailable ? 'after:translate-x-4' : 'after:translate-x-0.5'}`}
                    />
                  </label>
                </div>
              )}
            </div>

            {isFieldVolunteer && mobileVolunteerTab === 'missions' && (
              <section className="ha-card flex min-w-0 items-center justify-between gap-3 rounded-2xl p-4 md:hidden" aria-label="Mobile mission overview">
                <div className="min-w-0">
                  <p className="tx-head text-sm font-semibold">Your missions</p>
                  <p className="tx-muted mt-1 text-xs">
                    {displayedRequests.length} active {displayedRequests.length === 1 ? 'mission' : 'missions'}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="ha-pill pill-teal rounded-full px-2.5 py-1 text-xs font-semibold" aria-label={`${displayedRequests.length} active missions`}>
                    {displayedRequests.length}
                  </span>
                  <label className="ha-card flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full px-3 py-2">
                    <span className="tx-head text-xs font-medium">Duty</span>
                    <span className={`text-xs font-semibold ${volunteerProfile?.isAvailable ? 'fg-teal' : 'tx-muted'}`}>
                      {volunteerProfile?.isAvailable ? 'Online' : 'Offline'}
                    </span>
                    <input
                      type="checkbox"
                      checked={volunteerProfile?.isAvailable ?? false}
                      disabled={!volunteerProfile || isSavingProfile || isUploadingProfilePhoto}
                      onChange={(event) => void saveVolunteerProfile(undefined, event.target.checked)}
                      className="peer sr-only"
                      aria-label="Toggle duty status"
                    />
                    <span
                      aria-hidden="true"
                      className={`relative h-5 w-9 rounded-full transition-colors ${volunteerProfile?.isAvailable ? 'bg-teal-500/80' : 'bg-[var(--line-btn)]'} after:absolute after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform ${volunteerProfile?.isAvailable ? 'after:translate-x-4' : 'after:translate-x-0.5'}`}
                    />
                  </label>
                </div>
              </section>
            )}

            {isLoading && (
              <div role="status" className="ha-card flex items-center gap-3 rounded-2xl px-5 py-4 text-sm tx-body">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" aria-hidden="true" />
                Loading assistance requests...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-700 dark:text-red-400">
                {errorMessage}
              </div>
            )}
            {isCoordinator && volunteerError && (
              <div role="alert" className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                {volunteerError}
              </div>
            )}
            {isCoordinator && aiDecisionAuditError && (
              <div role="alert" className="rounded-2xl border border-amber-500/25 bg-amber-500/10 px-5 py-3.5 text-sm text-amber-800 dark:text-amber-300">
                {aiDecisionAuditError}
              </div>
            )}

            {/* Field Volunteer Profile & Availability */}
            {isFieldVolunteer && volunteerProfile && (
              <section aria-labelledby="volunteer-profile-heading" className={`${panelClass} hidden p-6 md:block`}>
                <div className="mb-5">
                  <h2 id="volunteer-profile-heading" className="tx-head text-[15px] font-semibold">Volunteer profile &amp; availability</h2>
                  <p className="tx-muted mt-1 text-xs">Keep your skills, base location, and scheduling preferences current.</p>
                </div>
                <form noValidate className="grid gap-4 md:grid-cols-2" onSubmit={(event) => void saveVolunteerProfile(event)}>
                  <div className="flex flex-wrap items-center gap-4 md:col-span-2">
                    <VolunteerProfilePhotoPreview
                      fullName={volunteerProfile.fullName}
                      profilePhotoUrl={volunteerProfile.profilePhotoUrl}
                    />
                    <div className="min-w-0 flex-1">
                      <label htmlFor="volunteer-profile-photo" className="mb-1.5 block text-xs tx-muted">
                        Profile photo
                      </label>
                      <input
                        id="volunteer-profile-photo"
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                        disabled={isSavingProfile || isUploadingProfilePhoto}
                        onChange={(event) => handleProfilePhotoSelected(event.currentTarget)}
                        className="volunteer-profile-photo-input block w-full text-xs tx-muted file:mr-3 file:rounded-full file:border-0 file:px-4 file:py-2 file:text-xs file:font-medium"
                      />
                      <p className="mt-1 text-[11px] tx-muted">JPG, PNG, or WEBP up to 5 MB. Save your profile to apply the uploaded photo.</p>
                      {isUploadingProfilePhoto && (
                        <p role="status" className="mt-2 text-xs tx-muted">Uploading profile photo...</p>
                      )}
                      {profilePhotoError && (
                        <p role="alert" className="mt-2 text-xs fg-red">{profilePhotoError}</p>
                      )}
                    </div>
                  </div>
                  <label className="grid gap-1.5 text-xs tx-muted">
                    Skills
                    <input
                      value={volunteerProfile.skills}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, skills: event.target.value });
                        setProfileSaved(false);
                      }}
                      className={inputClass}
                    />
                  </label>
                  <label className="grid gap-1.5 text-xs tx-muted">
                    Certifications
                    <input
                      value={volunteerProfile.certifications ?? ''}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, certifications: event.target.value });
                        setProfileSaved(false);
                      }}
                      className={inputClass}
                    />
                  </label>
                  <label className="grid gap-1.5 text-xs tx-muted">
                    Base latitude
                    <input
                      type="number"
                      step="any"
                      min="-90"
                      max="90"
                      value={coordinateDrafts.latitude}
                      onChange={(event) => {
                        setCoordinateDrafts((current) => ({ ...current, latitude: event.target.value }));
                        setProfileError(null);
                        setProfileSaved(false);
                      }}
                      className={inputClass}
                    />
                  </label>
                  <label className="grid gap-1.5 text-xs tx-muted">
                    Base longitude
                    <input
                      type="number"
                      step="any"
                      min="-180"
                      max="180"
                      value={coordinateDrafts.longitude}
                      onChange={(event) => {
                        setCoordinateDrafts((current) => ({ ...current, longitude: event.target.value }));
                        setProfileError(null);
                        setProfileSaved(false);
                      }}
                      className={inputClass}
                    />
                  </label>
                  <div className="md:col-span-2">
                    <button
                      type="button"
                      onClick={useCurrentGps}
                      disabled={isLocatingBase}
                      className="btn-ghost min-h-[44px] rounded-full px-4 py-2 text-xs font-medium disabled:cursor-wait disabled:opacity-60"
                    >
                      {isLocatingBase ? 'Finding location...' : 'Use Current GPS'}
                    </button>
                    {locationError && <p role="alert" className="mt-2 text-xs fg-red">{locationError}</p>}
                  </div>
                  <fieldset className="md:col-span-2">
                    <legend className="mb-2 text-xs tx-muted">Available days</legend>
                    <div className="flex flex-wrap gap-2">
                      {availableDays.map((day) => {
                        const selected = (volunteerProfile.availableDays ?? '')
                          .split(',')
                          .map((selectedDay) => selectedDay.trim())
                          .includes(day);
                        return (
                          <label
                            key={day}
                            className={`flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all ${
                              selected
                                ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head'
                                : 'ha-subcard tx-muted'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() => toggleAvailableDay(day)}
                              className="sr-only"
                            />
                            {day}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                  <label className="grid gap-1.5 text-xs tx-muted md:col-span-2">
                    Preferred shift
                    <select
                      value={volunteerProfile.availableShift ?? ''}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, availableShift: event.target.value || null });
                        setProfileSaved(false);
                      }}
                      className={inputClass}
                    >
                      <option value="">Select a shift</option>
                      {availableShifts.map((shift) => <option key={shift} value={shift}>{shift}</option>)}
                    </select>
                  </label>
                  <div className="flex items-center justify-between gap-3 pt-1 md:col-span-2">
                    {profileError ? (
                      <p role="alert" className="fg-red text-xs font-medium">{profileError}</p>
                    ) : profileSaved ? (
                      <p role="status" className="fg-teal text-xs font-medium">Profile saved.</p>
                    ) : <span />}
                    <button
                      type="submit"
                      disabled={isSavingProfile || isUploadingProfilePhoto}
                      className="btn-teal rounded-full px-5 py-2 text-xs font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSavingProfile ? 'Saving...' : 'Save profile'}
                    </button>
                  </div>
                </form>
              </section>
            )}

            {isFieldVolunteer && volunteerProfile && mobileVolunteerTab === 'profile' && (
              <section aria-labelledby="mobile-volunteer-profile-heading" className={`${panelClass} space-y-5 p-4 md:hidden`}>
                <div>
                  <h2 id="mobile-volunteer-profile-heading" className="tx-head text-base font-semibold">Volunteer profile &amp; availability</h2>
                  <p className="tx-muted mt-1 text-xs">Keep your skills, base location, and schedule current.</p>
                </div>
                <form noValidate className="grid min-w-0 gap-4" onSubmit={(event) => void saveVolunteerProfile(event)}>
                  <div className="flex min-w-0 flex-col items-center gap-4 rounded-xl p-3 sm:flex-row">
                    <VolunteerProfilePhotoPreview
                      fullName={volunteerProfile.fullName}
                      profilePhotoUrl={volunteerProfile.profilePhotoUrl}
                    />
                    <div className="min-w-0 w-full flex-1">
                      <label htmlFor="mobile-volunteer-profile-photo" className="mb-1.5 block text-xs tx-muted">
                        Profile photo · camera or gallery
                      </label>
                      <input
                        id="mobile-volunteer-profile-photo"
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                        disabled={isSavingProfile || isUploadingProfilePhoto}
                        onChange={(event) => handleProfilePhotoSelected(event.currentTarget)}
                        className="volunteer-profile-photo-input block min-h-[44px] w-full max-w-full text-xs tx-muted file:mr-2 file:rounded-full file:border-0 file:px-3 file:py-2 file:text-xs file:font-medium"
                      />
                      {isUploadingProfilePhoto && <p role="status" className="mt-2 text-xs tx-muted">Uploading profile photo...</p>}
                      {profilePhotoError && <p role="alert" className="mt-2 text-xs fg-red">{profilePhotoError}</p>}
                    </div>
                  </div>
                  <label className="grid min-w-0 gap-1.5 text-xs tx-muted">
                    Skills
                    <input
                      value={volunteerProfile.skills}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, skills: event.target.value });
                        setProfileSaved(false);
                      }}
                      className={inputClass}
                    />
                  </label>
                  <label className="grid min-w-0 gap-1.5 text-xs tx-muted">
                    Certifications
                    <input
                      value={volunteerProfile.certifications ?? ''}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, certifications: event.target.value });
                        setProfileSaved(false);
                      }}
                      className={inputClass}
                    />
                  </label>
                  <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                    <label className="grid min-w-0 gap-1.5 text-xs tx-muted">
                      Base latitude
                      <input
                        type="number"
                        step="any"
                        min="-90"
                        max="90"
                        value={coordinateDrafts.latitude}
                        onChange={(event) => {
                          setCoordinateDrafts((current) => ({ ...current, latitude: event.target.value }));
                          setProfileError(null);
                          setProfileSaved(false);
                        }}
                        className={inputClass}
                      />
                    </label>
                    <label className="grid min-w-0 gap-1.5 text-xs tx-muted">
                      Base longitude
                      <input
                        type="number"
                        step="any"
                        min="-180"
                        max="180"
                        value={coordinateDrafts.longitude}
                        onChange={(event) => {
                          setCoordinateDrafts((current) => ({ ...current, longitude: event.target.value }));
                          setProfileError(null);
                          setProfileSaved(false);
                        }}
                        className={inputClass}
                      />
                    </label>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={useCurrentGps}
                      disabled={isLocatingBase}
                      className="btn-ghost min-h-[44px] w-full rounded-xl px-4 py-2 text-sm font-medium disabled:cursor-wait disabled:opacity-60"
                    >
                      {isLocatingBase ? 'Finding location...' : 'Use Current GPS'}
                    </button>
                    {locationError && <p role="alert" className="mt-2 text-xs fg-red">{locationError}</p>}
                  </div>
                  <fieldset className="min-w-0">
                    <legend className="mb-2 text-xs tx-muted">Available days</legend>
                    <div className="flex flex-wrap gap-2">
                      {availableDays.map((day) => {
                        const selected = (volunteerProfile.availableDays ?? '')
                          .split(',')
                          .map((selectedDay) => selectedDay.trim())
                          .includes(day);
                        return (
                          <label
                            key={day}
                            className={`flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border px-3 py-2 text-xs font-medium transition-all ${
                              selected
                                ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head'
                                : 'ha-subcard tx-muted'
                            }`}
                          >
                            <input type="checkbox" checked={selected} onChange={() => toggleAvailableDay(day)} className="sr-only" />
                            {day}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                  <label className="grid min-w-0 gap-1.5 text-xs tx-muted">
                    Preferred shift
                    <select
                      value={volunteerProfile.availableShift ?? ''}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, availableShift: event.target.value || null });
                        setProfileSaved(false);
                      }}
                      className={inputClass}
                    >
                      <option value="">Select a shift</option>
                      {availableShifts.map((shift) => <option key={shift} value={shift}>{shift}</option>)}
                    </select>
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    {profileError ? (
                      <p role="alert" className="fg-red text-xs font-medium">{profileError}</p>
                    ) : profileSaved ? (
                      <p role="status" className="fg-teal text-xs font-medium">Profile saved.</p>
                    ) : <span />}
                    <button
                      type="submit"
                      disabled={isSavingProfile || isUploadingProfilePhoto}
                      className="btn-teal min-h-[44px] w-full rounded-xl px-5 py-2 text-sm font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSavingProfile ? 'Saving...' : 'Save profile'}
                    </button>
                  </div>
                </form>
                <div className="border-t border-[var(--line)] pt-4 md:hidden">
                  <button
                    type="button"
                    onClick={handleVolunteerSignOut}
                    className="btn-ghost min-h-[44px] w-full rounded-xl px-4 py-2 text-sm font-medium"
                  >
                    Log out
                  </button>
                </div>
              </section>
            )}

            {/* Top 3 Metrics */}
            {!isFieldVolunteer && !isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <section className={`${panelClass} ha-card-lift relative flex flex-col justify-between overflow-hidden p-5`}>
                  <div aria-hidden="true" className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-teal-400/15 blur-2xl" />
                  <p className="relative z-10 text-xs font-medium uppercase tracking-wider tx-muted">Active requests</p>
                  <p className={metricValueClass}>{activeRequests.length.toLocaleString()}</p>
                  <div className="relative z-10 mt-4 space-y-2.5">
                    <div className="flex h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]" aria-hidden="true">
                      {severityCounts.map(({ severity, count }) =>
                        count > 0 ? (
                          <span
                            key={severity}
                            className="transition-[width] duration-300"
                            style={{ width: `${(count / activeRequests.length) * 100}%`, backgroundColor: severityColors[severity] }}
                          />
                        ) : null,
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tx-muted">
                      {severityCounts.map(({ severity, count }) => (
                        <span key={severity} className="inline-flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: severityColors[severity] }} />
                          <span>{count} {severityLabels[severity].toLowerCase()}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </section>

                <section className={`${panelClass} ha-card-lift relative flex flex-col justify-between overflow-hidden p-5`}>
                  <div aria-hidden="true" className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-red-400/15 blur-2xl" />
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <p className="text-xs font-medium uppercase tracking-wider tx-muted">Critical requests</p>
                    {criticalRequestsCount > 0 && (
                      <span className="relative flex h-2.5 w-2.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400/75" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-400" />
                      </span>
                    )}
                  </div>
                  <p className={`${metricValueClass} ${criticalRequestsCount > 0 ? 'fg-red' : ''}`}>
                    {criticalRequestsCount.toLocaleString()}
                  </p>
                  <p className="relative z-10 mt-4 text-xs tx-muted">
                    {criticalRequestsCount > 0 ? 'Immediate dispatch required' : 'All clear — no critical requests'}
                  </p>
                </section>

                <section className={`${panelClass} ha-card-lift relative flex flex-col justify-between overflow-hidden p-5`}>
                  <div aria-hidden="true" className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-teal-400/15 blur-2xl" />
                  <p className="relative z-10 text-xs font-medium uppercase tracking-wider tx-muted">Requests on map</p>
                  <p className={metricValueClass}>{activeRequests.length.toLocaleString()}</p>
                  <p className="relative z-10 mt-4 text-xs tx-muted">
                    <span className="fg-amber font-medium">{severityCounts[1].count}</span> high
                    <span className="tx-faint mx-2">·</span>
                    <span className="fg-teal font-medium">{severityCounts[2].count + severityCounts[3].count}</span> stable
                  </p>
                </section>
              </div>
            )}

            {/* Map + Priority Queue */}
            {!isLoading && !errorMessage && !isFieldVolunteer && (
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <section aria-labelledby="map-heading" className={`${panelClass} ops-map flex flex-col overflow-hidden`}>
                  <div className="ha-bb space-y-3 px-6 py-4">
                    <div className="flex items-center justify-between gap-3">
                      <h2 id="map-heading" className="tx-head text-[15px] font-semibold">Live map</h2>
                      <span className="ha-pill pill-teal inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                        <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                        Live
                      </span>
                    </div>
                    <MapLayerToggles layers={mapLayers} onToggle={toggleMapLayer} showVolunteers />
                  </div>

                  <div className="relative min-h-[420px] flex-1">
                    <MapContainer
                      ref={setMap}
                      center={mapCenter}
                      zoom={7}
                      zoomControl={false}
                      className="absolute inset-0 h-full w-full"
                    >
                      <TileLayer
                        attribution="&copy; OpenStreetMap contributors"
                        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                        maxZoom={19}
                      />
                      {mapLayers.requests && activeRequests.map((request) => (
                        <Marker
                          icon={getMarkerIcon(request.severity)}
                          key={request.id}
                          position={[request.latitude, request.longitude]}
                          eventHandlers={{ click: () => focusRequest(request) }}
                        >
                          <Popup>
                            <div className="font-semibold">{request.title}</div>
                            <div className="ha-popup-sub mt-0.5 text-xs">
                              {severityLabels[getNumericSeverity(request.severity)] ?? request.severity} severity
                            </div>
                          </Popup>
                        </Marker>
                      ))}
                      {calculatedRoute && <RoutePolyline route={calculatedRoute} />}
                      <OperationalMapOverlays
                        layers={mapLayers}
                        shelters={mapShelters}
                        serviceCentres={mapServiceCentres}
                        volunteers={mapVolunteers}
                        activeDeploymentUserIds={activeDeploymentUserIds}
                        zones={operationalZones}
                      />
                    </MapContainer>

                    {mapDataError && (
                      <div role="status" className="ha-card absolute left-4 top-4 z-[500] rounded-full px-3.5 py-1.5 text-[11px] tx-muted">
                        {mapDataError}
                      </div>
                    )}

                    <div className="pointer-events-none absolute inset-0 z-[500] p-4">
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
                        <div className="ha-card pointer-events-auto absolute bottom-4 left-4 w-72 rounded-2xl p-4 shadow-xl">
                          <div className="flex items-start justify-between gap-3">
                            <p className="font-mono text-[10px] uppercase tracking-wider tx-muted" title={formatRequestId(selectedRequest.id)}>
                              {formatShortRequestId(selectedRequest.id)}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                clearNavigationContext();
                                setSelectedRequestId(null);
                              }}
                              className="-mr-1 -mt-1 rounded-full p-1 tx-faint transition-colors hover:bg-[var(--hover)] hover:text-[var(--tx-head)]"
                              aria-label="Close request details"
                            >
                              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                <path d="M18 6 6 18M6 6l12 12" />
                              </svg>
                            </button>
                          </div>
                          <p className="mt-1.5 text-sm font-semibold tx-head">{selectedRequest.title}</p>
                          <dl className="mt-3.5 space-y-2 text-xs">
                            <DetailRow label="Type" value={selectedRequest.crisisType} />
                            <DetailRow
                              label="Severity"
                              value={severityLabels[getNumericSeverity(selectedRequest.severity)] ?? String(selectedRequest.severity)}
                              color={severityColors[getNumericSeverity(selectedRequest.severity)]}
                            />
                            <DetailRow label="Contact" value={selectedRequest.contactNumber || 'Not provided'} />
                            <DetailRow label="Position" value={formatCoordinates(getRequestPosition(selectedRequest))} mono />
                          </dl>
                          {selectedRequest.volunteerId && (
                            <div className="ha-bt mt-4 pt-3">
                              <button
                                type="button"
                                disabled={isCalculatingRoute || !selectedAssignedVolunteer}
                                onClick={() => void calculateVolunteerRoute(selectedRequest)}
                                className="btn-teal w-full rounded-full px-3.5 py-2 text-xs font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {calculatingRouteTarget === assignedRouteKey(selectedRequest.id)
                                  ? 'Calculating route...'
                                  : 'Calculate Route'}
                              </button>
                              {!selectedAssignedVolunteer && (
                                <p className="mt-2 text-[11px] tx-muted">Assigned volunteer coordinates are unavailable.</p>
                              )}
                              {activeRouteTarget === assignedRouteKey(selectedRequest.id) &&
                                routeResultsByTarget[assignedRouteKey(selectedRequest.id)] && (
                                <RouteSummary route={routeResultsByTarget[assignedRouteKey(selectedRequest.id)]} />
                              )}
                              {routeErrorsByTarget[assignedRouteKey(selectedRequest.id)] && (
                                <p role="alert" className="fg-red mt-2 text-[11px]">
                                  {routeErrorsByTarget[assignedRouteKey(selectedRequest.id)]}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="tx-body ha-bt flex flex-wrap items-center justify-center gap-x-7 gap-y-2 px-6 py-3.5 text-xs">
                    <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#ef4444]" /> Critical</span>
                    <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#f59e0b]" /> High</span>
                    <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#2dd4bf]" /> Medium</span>
                    <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#94a3b8]" /> Low</span>
                  </div>
                </section>

                <section aria-labelledby="queue-heading" className={`${panelClass} flex flex-col overflow-hidden`}>
                  <div className="ha-bb flex items-center justify-between gap-3 px-6 py-4">
                    <div className="flex items-center gap-2.5">
                      <h2 id="queue-heading" className="tx-head text-[15px] font-semibold">Priority queue</h2>
                      <span className="ha-pill pill-teal rounded-full px-2 py-0.5 text-[11px] font-medium">
                        {priorityQueue.length}
                      </span>
                    </div>
                    <select
                      aria-label="Sort priority queue"
                      value={priorityQueueSort}
                      onChange={(event) => setPriorityQueueSort(event.target.value as PriorityQueueSort)}
                      className="btn-ghost max-w-[195px] rounded-full px-3 py-1.5 text-[11px] font-medium outline-none"
                    >
                      <option value="priority">Priority Score (High → Low)</option>
                      <option value="latest">Latest First</option>
                      <option value="oldest">Oldest First</option>
                      <option value="severity">Severity (Critical → Low)</option>
                    </select>
                  </div>

                  {priorityQueue.length > 0 ? (
                    <ul className="ops-scroll ha-divide flex-1 overflow-y-auto">
                      {priorityQueue.map((request) => {
                        const isSelected = request.id === activeSelectedRequestId;
                        return (
                          <li key={request.id}>
                            <button
                              type="button"
                              onClick={() => focusPriorityQueueRequest(request)}
                              aria-pressed={isSelected}
                              className={`ha-row flex w-full items-center gap-4 px-6 py-4 text-left transition-colors ${
                                isSelected ? 'bg-[var(--surface-2)]' : ''
                              }`}
                            >
                              <span
                                className="h-10 w-1.5 flex-shrink-0 rounded-full"
                                style={{ backgroundColor: severityColors[getNumericSeverity(request.severity)] ?? severityColors[0] }}
                                aria-hidden="true"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium tx-head">{request.title}</span>
                                <span className="mt-1 block font-mono text-[10px] uppercase tracking-wider tx-muted" title={formatRequestId(request.id)}>
                                  {formatShortRequestId(request.id)} · {request.crisisType}
                                </span>
                                {request.createdAt && (
                                  <span
                                    title={`Submitted ${formatLocalTimestamp(request.createdAt)}`}
                                    className="mt-1 flex items-center gap-1 text-[11px] tx-muted"
                                  >
                                    <svg className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6l4 2m6-2a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z" />
                                    </svg>
                                    <span>{formatRelativeTimestamp(request.createdAt)} · {formatLocalTimestamp(request.createdAt)}</span>
                                  </span>
                                )}
                                {(request.isEscalated || isOverdueCase(request) || request.mergedIntoRequestId) && (
                                  <span className="mt-1.5 flex flex-wrap gap-1.5">
                                    {request.isEscalated && (
                                      <span title={request.escalationReason ?? 'Escalated case'} className="ha-pill pill-red inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium">
                                        Escalated
                                      </span>
                                    )}
                                    {isOverdueCase(request) && (
                                      <span className="ha-pill pill-amber inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium">
                                        Overdue
                                      </span>
                                    )}
                                    {request.mergedIntoRequestId && (
                                      <span title={`Target request ID: ${request.mergedIntoRequestId}`} className="ha-pill pill-violet inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium">
                                        Merged
                                      </span>
                                    )}
                                  </span>
                                )}
                                <span className="mt-1 block text-[11px] font-medium tabular-nums tx-strong">
                                  Score: {request.priorityScore ?? 0} <span className="tx-faint">/ 100</span>
                                </span>
                              </span>
                              <span className="flex shrink-0 flex-col items-end gap-1.5">
                                <SeverityBadge severity={request.severity} />
                                {pendingAiLogByRequest.has(request.id) && (
                                  <span className="ha-pill pill-amber whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium">
                                    AI Review Pending
                                  </span>
                                )}
                                {request.isSuspicious && (
                                  <span title={request.anomalyReason ?? 'Coordinator review required'} className="ha-pill pill-red whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium">
                                    Review Required
                                  </span>
                                )}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
                      <div className="tile-teal mb-4 flex h-14 w-14 items-center justify-center rounded-full shadow-lg shadow-teal-500/10">
                        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                        </svg>
                      </div>
                      <h3 className="tx-head text-sm font-semibold">Queue is clear</h3>
                      <p className="tx-muted mt-1 max-w-xs text-xs leading-relaxed">
                        No active assistance requests are waiting in the priority queue right now.
                      </p>
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* Requests Table / Volunteer Tasks */}
            {!isLoading && !errorMessage && (
              <section
                id="requests-table"
                aria-labelledby="table-heading"
                className={`${panelClass} overflow-hidden ${isFieldVolunteer ? 'hidden md:block' : ''}`}
              >
                <div className="ha-bb space-y-3.5 px-6 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 id="table-heading" className="tx-head text-[15px] font-semibold">
                        {isFieldVolunteer
                          ? taskTab === 'assignments'
                            ? 'My assignments'
                            : taskTab === 'available' ? 'Available tasks' : 'Completed history'
                          : 'Recent logs'}
                      </h2>
                      {!isFieldVolunteer && (
                        <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                          {displayedRequests.length} shown
                        </span>
                      )}
                    </div>

                    {isFieldVolunteer ? (
                      <div role="tablist" aria-label="Task views" className="ha-tabs flex flex-wrap gap-1 rounded-full p-1">
                        {([
                          ['assignments', 'My Assignments'],
                          ['available', 'Available Tasks'],
                          ['completed', 'Completed History'],
                        ] as const).map(([tab, label]) => {
                          const isActive = taskTab === tab;
                          return (
                            <button
                              key={tab}
                              type="button"
                              role="tab"
                              aria-selected={isActive}
                              onClick={() => setTaskTab(tab)}
                              className={`ha-tab ${isActive ? 'ha-tab-active' : ''} rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <label className="flex items-center gap-2 text-xs tx-muted">
                        <span>Sort</span>
                        <select
                          value={recentLogSort}
                          onChange={(event) => setRecentLogSort(event.target.value as RecentLogSort)}
                          className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium outline-none"
                        >
                          <option value="default">Default</option>
                          <option value="latest">Latest First</option>
                          <option value="oldest">Oldest First</option>
                          <option value="priority">Highest Priority</option>
                          <option value="severity">Severity</option>
                        </select>
                      </label>
                    )}
                  </div>

                  {!isFieldVolunteer && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      {isCoordinator && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="tx-faint text-[11px] font-medium uppercase tracking-wider">Case</span>
                          <div role="group" aria-label="Case quick filters" className="ha-tabs flex flex-wrap gap-1 rounded-full p-1">
                            {(['all', 'open', 'overdue', 'escalated', 'unresolved', 'closed'] as CaseQuickFilter[]).map((filter) => (
                              <button
                                key={filter}
                                type="button"
                                onClick={() => {
                                  clearNavigationContext();
                                  setSelectedRequestId(null);
                                  setCaseFilter(filter);
                                }}
                                className={`ha-tab ${activeCaseFilter === filter ? 'ha-tab-active' : ''} rounded-full px-3 py-1 text-xs font-medium transition-all duration-200`}
                              >
                                {filter[0].toUpperCase() + filter.slice(1)}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tx-faint text-[11px] font-medium uppercase tracking-wider">Severity</span>
                        <div role="group" aria-label="Filter by severity" className="ha-tabs flex flex-wrap gap-1 rounded-full p-1">
                          {(['all', 3, 2, 1, 0] as SeverityFilter[]).map((filter) => {
                            const isActive = severityFilter === filter;
                            return (
                              <button
                                key={filter}
                                type="button"
                                onClick={() => {
                                  clearNavigationContext();
                                  setSelectedRequestId(null);
                                  setSeverityFilter(filter);
                                }}
                                aria-pressed={isActive}
                                className={`ha-tab ${isActive ? 'ha-tab-active' : ''} rounded-full px-3 py-1 text-xs font-medium transition-all duration-200`}
                              >
                                {filter === 'all' ? 'All' : severityLabels[filter]}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="ops-scroll overflow-x-auto">
                  {isFieldVolunteer && taskTab === 'completed' ? (
                    <div className="space-y-5 p-6">
                      {isLoadingVolunteerActivity && (
                        <p role="status" className="text-sm tx-muted">Loading completed task history...</p>
                      )}
                      {volunteerActivityError && (
                        <p role="alert" className="fg-red text-sm">{volunteerActivityError}</p>
                      )}
                      {!volunteerProfile && !isLoadingVolunteerActivity && (
                        <p className="text-sm tx-muted">Loading volunteer profile...</p>
                      )}
                      {volunteerActivity && (
                        <>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <article className="ha-subcard rounded-2xl p-5">
                              <p className="text-xs font-medium uppercase tracking-wider tx-muted">Missions completed</p>
                              <p className="mt-2 text-2xl font-semibold tabular-nums tx-head">
                                {volunteerActivity.totalMissionsCompleted}
                              </p>
                            </article>
                            <article className="ha-subcard rounded-2xl p-5">
                              <p className="text-xs font-medium uppercase tracking-wider tx-muted">Hours logged</p>
                              <p className="mt-2 text-2xl font-semibold tabular-nums tx-head">
                                {Number(volunteerActivity.totalHoursLogged).toFixed(1)}
                              </p>
                            </article>
                          </div>
                          {volunteerActivity.completedMissions.length === 0 ? (
                            <p className="ha-subcard rounded-2xl p-5 text-sm tx-muted">
                              No completed missions yet.
                            </p>
                          ) : (
                            <ol className="space-y-3">
                              {volunteerActivity.completedMissions.map((mission) => (
                                <li key={mission.id} className="ha-subcard rounded-2xl p-4">
                                  <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                      <h3 className="text-sm font-semibold tx-head">{mission.title}</h3>
                                      <p className="mt-1 text-xs tx-muted">
                                        Completed {new Date(mission.completedAt).toLocaleString()}
                                      </p>
                                    </div>
                                    <span className="ha-pill pill-green inline-flex rounded-full px-2.5 py-1 text-xs font-medium">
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
                  ) : (
                    <>
                      <table className="w-full min-w-[1040px] text-left text-sm">
                        <thead className="ha-thead">
                          <tr>
                            <th scope="col" className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Request</th>
                            <th scope="col" className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Submitted</th>
                            <th scope="col" className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Severity &amp; Priority</th>
                            <th scope="col" className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Location &amp; Contact</th>
                            <th scope="col" className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">
                              {isFieldVolunteer ? 'Status' : 'Status / Override'}
                            </th>
                            {isCoordinator && (
                              <th scope="col" className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Dispatch</th>
                            )}
                            <th scope="col" className="tx-muted px-6 py-3 text-right text-[11px] font-medium uppercase tracking-wider">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="ha-divide">
                          {displayedRequests.map((request) => {
                            const isSelected = request.id === activeSelectedRequestId;
                            const aiDecision = latestAiDecisionByRequest.get(request.id);
                            const pendingAiLog = pendingAiLogByRequest.get(request.id);
                            const requestStatus = normalizeRequestStatus(request.status);
                            const requestRouteKey = assignedRouteKey(request.id);
                            const assignedVolunteer = volunteers.find((volunteer) =>
                              volunteer.userId?.toLowerCase() === request.volunteerId?.toLowerCase());
                            const isResolved = requestStatus === 'RESOLVED';
                            const isClosed = requestStatus === 'CLOSED';
                            const isDispatchBlocked = isResolved || isClosed;
                            const isUpdatingStatus = Boolean(updatingStatusByRequest[request.id]);
                            const isPendingAcceptance = request.assignmentStatus === 'PendingAcceptance';
                            const isTaskAccepted = request.assignmentStatus === 'Accepted' ||
                              requestStatus === 'ACKNOWLEDGED' ||
                              requestStatus === 'EN ROUTE';
                            const evidenceUrl = request.evidenceFileUrl
                              ? resolveEvidenceUrl(request.evidenceFileUrl)
                              : null;
                            const directionsUrl = isFieldVolunteer
                              ? getGoogleMapsDirectionsUrl(request)
                              : null;

                            return (
                              <tr
                                key={request.id}
                                className={`ha-row align-top transition-colors duration-150 ${isSelected ? 'bg-[var(--surface-2)]' : ''}`}
                              >
                                {/* Col 1: Request */}
                                <td className="max-w-[240px] px-6 py-4">
                                  <button
                                    type="button"
                                    onClick={() => focusRequest(request)}
                                    className="group text-left"
                                  >
                                    <span className="block text-sm font-medium tx-head transition-colors group-hover:text-[var(--primary)]">
                                      {request.title}
                                    </span>
                                    <span
                                      title={formatRequestId(request.id)}
                                      className="mt-1 block whitespace-nowrap font-mono text-[10px] uppercase tracking-wider tx-muted"
                                    >
                                      {formatShortRequestId(request.id)} · {request.crisisType}
                                    </span>
                                  </button>

                                  {isCoordinator && (
                                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                      {aiDecision ? (
                                        <span
                                          className={`ha-pill ${
                                            aiDecision.humanOverrideApplied ? 'pill-amber' : 'pill-teal'
                                          } inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-medium`}
                                        >
                                          {aiDecision.humanOverrideApplied ? 'Human Overridden' : 'AI Classified'} · {Math.round(aiDecision.confidenceScore * 100)}%
                                        </span>
                                      ) : (
                                        <span className="tx-faint text-[11px]">No AI decision logged</span>
                                      )}
                                    </div>
                                  )}

                                  {isCoordinator && request.evidenceFileUrl && (
                                    <a
                                      href={evidenceUrl ?? undefined}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="ha-link mt-2.5 inline-flex items-center gap-2 text-xs font-medium"
                                    >
                                      {request.evidenceContentType?.startsWith('image/') && (
                                        <img
                                          src={evidenceUrl ?? undefined}
                                          alt=""
                                          className="h-9 w-9 rounded-lg border border-[var(--line)] object-cover"
                                        />
                                      )}
                                      <span className="truncate">
                                        View Evidence{request.evidenceFileName ? `: ${request.evidenceFileName}` : ''}
                                      </span>
                                    </a>
                                  )}
                                </td>

                                {/* Col 2: Submitted */}
                                <td className="whitespace-nowrap px-4 py-4">
                                  {request.createdAt ? (
                                    <span
                                      title={`Submitted ${formatLocalTimestamp(request.createdAt)} (${parseUtcTimestamp(request.createdAt)?.toISOString() ?? 'Invalid timestamp'})`}
                                      className="block"
                                    >
                                      <span className="block text-xs font-medium tx-head">
                                        {formatRelativeTimestamp(request.createdAt)}
                                      </span>
                                      <span className="mt-0.5 block text-[11px] tx-muted">
                                        {formatLocalTimestamp(request.createdAt)}
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="tx-faint text-xs">Unknown</span>
                                  )}
                                </td>

                                {/* Col 3: Severity & Priority */}
                                <td className="px-4 py-4">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <SeverityBadge severity={request.severity} />
                                    <span className="tx-strong whitespace-nowrap text-xs font-medium tabular-nums">
                                      {request.priorityScore ?? 0} <span className="tx-faint">/ 100</span>
                                    </span>
                                  </div>

                                  {request.isSuspicious && (
                                    <div className="mt-1.5">
                                      <span
                                        title={request.anomalyReason ?? 'Coordinator review required'}
                                        className="ha-pill pill-red inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium"
                                      >
                                        Suspicious · Review Required
                                      </span>
                                    </div>
                                  )}

                                  <div className="mt-2">
                                    <AiRationalePopover
                                      recommendation={aiDecision?.aiRecommendation ?? request.aiRecommendation}
                                      confidence={aiDecision?.confidenceScore ?? request.aiConfidence ?? request.confidence}
                                      rationale={request.aiRationale ?? request.rationale}
                                    />
                                  </div>

                                  {isCoordinator && pendingAiLog && (
                                    <div className="mt-2">
                                      <AiDecisionReviewControl
                                        auditLog={pendingAiLog}
                                        onReviewed={handleAiDecisionReviewed}
                                      />
                                    </div>
                                  )}
                                </td>

                                {/* Col 4: Location & Contact */}
                                <td className="whitespace-nowrap px-4 py-4">
                                  <div className="font-mono text-xs tx-muted">
                                    {formatCoordinates(getRequestPosition(request))}
                                  </div>
                                  {directionsUrl && (
                                    <a
                                      href={directionsUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="ha-link mt-1.5 inline-flex text-xs font-medium"
                                    >
                                      Get Directions
                                    </a>
                                  )}
                                  <div className="mt-1.5 text-xs font-medium tx-body">
                                    {request.contactNumber ? (
                                      <a href={`tel:${request.contactNumber}`} className="ha-link transition-colors">
                                        {request.contactNumber}
                                      </a>
                                    ) : (
                                      <span className="tx-faint font-normal">No contact</span>
                                    )}
                                  </div>
                                </td>

                                {/* Col 5: Status / Override */}
                                <td className="px-4 py-4">
                                  <div className="flex flex-col items-start gap-2">
                                    <RequestStatusBadge status={request.status} />

                                    {(request.isEscalated || isOverdueCase(request) || request.mergedIntoRequestId) && (
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {request.isEscalated && (
                                          <span
                                            title={request.escalationReason ?? 'Escalated case'}
                                            className="ha-pill pill-red inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium"
                                          >
                                            Escalated
                                          </span>
                                        )}
                                        {isOverdueCase(request) && (
                                          <span className="ha-pill pill-amber inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium">
                                            Overdue
                                          </span>
                                        )}
                                        {request.mergedIntoRequestId && (
                                          <span
                                            title={`Target request ID: ${request.mergedIntoRequestId}`}
                                            className="ha-pill pill-violet inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium"
                                          >
                                            Merged
                                          </span>
                                        )}
                                      </div>
                                    )}

                                    {isFieldVolunteer ? (
                                      <>
                                        {isPendingAcceptance && (
                                          <span className="ha-pill pill-amber whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-medium">
                                            Awaiting response
                                          </span>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedMission(request);
                                            setIsOpen(true);
                                          }}
                                          className="ha-link text-xs font-medium"
                                        >
                                          Mission details →
                                        </button>
                                      </>
                                    ) : (
                                      <>
                                        <label className="sr-only" htmlFor={`severity-${request.id}`}>
                                          Override severity for {request.title}
                                        </label>
                                        <select
                                          id={`severity-${request.id}`}
                                          value={severityLabels[getNumericSeverity(request.severity)] ?? ''}
                                          disabled={isClosed}
                                          onChange={(event) => void handleOverrideSeverity(request.id, event.target.value)}
                                          className="btn-ghost rounded-full px-3 py-1 text-[11px] font-medium outline-none focus:border-[var(--primary)] disabled:opacity-45"
                                        >
                                          {Object.keys(severityValues).map((severity) => (
                                            <option key={severity} value={severity}>{severity}</option>
                                          ))}
                                        </select>
                                      </>
                                    )}
                                  </div>
                                </td>

                                {/* Col 6: Dispatch (Coordinator only) */}
                                {isCoordinator && (
                                  <td className="px-4 py-4">
                                    {isDispatchBlocked ? (
                                      <span className="text-[11px] font-medium tx-muted">
                                        {isResolved ? 'Resolved' : 'Archived'}
                                      </span>
                                    ) : request.volunteerId || normalizeRequestStatus(request.status) === 'ASSIGNED' ? (
                                      <div className="flex flex-col items-start gap-2">
                                        <span className="ha-pill pill-green inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium">
                                          <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                          Assigned
                                        </span>
                                        {request.volunteerId && (
                                          <>
                                            <button
                                              type="button"
                                              disabled={isCalculatingRoute || !assignedVolunteer}
                                              onClick={() => void calculateVolunteerRoute(request)}
                                              className="btn-ghost whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-45"
                                            >
                                              {calculatingRouteTarget === requestRouteKey ? 'Calculating...' : 'Calculate Route'}
                                            </button>
                                            {!assignedVolunteer && (
                                              <span className="max-w-40 text-[10px] tx-muted">Volunteer location unavailable.</span>
                                            )}
                                            {routeResultsByTarget[requestRouteKey] && (
                                              <RouteSummary route={routeResultsByTarget[requestRouteKey]} />
                                            )}
                                            {routeErrorsByTarget[requestRouteKey] && (
                                              <p role="alert" className="fg-red max-w-40 text-[10px]">
                                                {routeErrorsByTarget[requestRouteKey]}
                                              </p>
                                            )}
                                          </>
                                        )}
                                      </div>
                                    ) : (
                                      <div className="flex flex-col items-start gap-2">
                                        <label className="sr-only" htmlFor={`volunteer-${request.id}`}>
                                          Select volunteer for {request.title}
                                        </label>
                                        <select
                                          id={`volunteer-${request.id}`}
                                          value={selectedVolunteerIds[request.id] ?? ''}
                                          disabled={isDispatchBlocked || isUpdatingStatus || Boolean(volunteerError)}
                                          onChange={(event) =>
                                            setSelectedVolunteerIds((currentSelections) => ({
                                              ...currentSelections,
                                              [request.id]: event.target.value,
                                            }))
                                          }
                                          className="btn-ghost max-w-[155px] rounded-full px-3 py-1.5 text-[11px] font-medium outline-none focus:border-[var(--primary)]"
                                        >
                                          <option value="">Select volunteer</option>
                                          {availableVolunteers.map((volunteer) => (
                                            <option key={volunteer.id} value={volunteer.userId ?? ''}>
                                              {volunteer.fullName}
                                            </option>
                                          ))}
                                        </select>
                                        {volunteerError && (
                                          <span className="max-w-[155px] text-[10px] tx-muted">
                                            Volunteer assignment is unavailable until the volunteer list loads.
                                          </span>
                                        )}
                                        <button
                                          type="button"
                                          disabled={isDispatchBlocked || isUpdatingStatus || Boolean(volunteerError) || !selectedVolunteerIds[request.id]}
                                          onClick={() => void handleDispatch(request.id, selectedVolunteerIds[request.id] ?? '')}
                                          className="btn-teal rounded-full px-3.5 py-1 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40"
                                        >
                                          Dispatch
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                )}

                                {/* Col 7: Combined Actions */}
                                <td className="px-6 py-4 text-right" aria-busy={isUpdatingStatus}>
                                  <div className="flex flex-col items-end gap-2">
                                    {isFieldVolunteer && (
                                      <div className="flex flex-wrap justify-end gap-1.5">
                                        {isPendingAcceptance && (
                                          <>
                                            <button
                                              type="button"
                                              disabled={isUpdatingStatus}
                                              onClick={() => void handleAcceptTask(request.id)}
                                              className="btn-teal whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50"
                                            >
                                              {isUpdatingStatus ? 'Updating...' : 'Accept Task'}
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isUpdatingStatus}
                                              onClick={() => {
                                                setDeclineRequestId(request.id);
                                                setDeclineReason('');
                                              }}
                                              className="btn-red whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50"
                                            >
                                              Decline Task
                                            </button>
                                          </>
                                        )}
                                        {isTaskAccepted && !isResolved && !isClosed && (
                                          <>
                                            <button
                                              type="button"
                                              disabled={isUpdatingStatus}
                                              onClick={() => void handleStatusChange(request.id, 'En Route')}
                                              className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
                                                requestStatus === 'EN ROUTE' ? 'btn-teal' : 'btn-ghost'
                                              }`}
                                            >
                                              En Route
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isUpdatingStatus}
                                              onClick={() => openCompletionForm(request.id)}
                                              className="btn-teal whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40"
                                            >
                                              Resolve
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    )}

                                    {/* Smart Match + Timeline */}
                                    <div className="flex flex-wrap justify-end gap-1.5">
                                      {isCoordinator && !isClosed && (
                                        <button
                                          type="button"
                                          onClick={() => setResourceMatchRequestId(request.id)}
                                          className="ha-pill pill-teal whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 hover:brightness-110"
                                        >
                                          Smart Match
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setTimelineRequest({ id: request.id, title: request.title })}
                                        className="btn-ghost whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200"
                                      >
                                        View Timeline
                                      </button>
                                    </div>

                                    {/* Coordinator Lifecycle Actions */}
                                    {isCoordinator && !isClosed && (
                                      <div className="flex flex-wrap justify-end gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setCaseActionError(null);
                                            setEscalationReason(request.escalationReason ?? '');
                                            setEscalateRequest(request);
                                          }}
                                          className="btn-red whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200"
                                        >
                                          Escalate
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setCaseActionError(null);
                                            setMergeTargetId('');
                                            setMergeRequest(request);
                                          }}
                                          className="ha-pill pill-violet whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 hover:brightness-110"
                                        >
                                          Merge Case
                                        </button>
                                        {!isResolved && (
                                          <button
                                            type="button"
                                            disabled={isUpdatingStatus}
                                            onClick={() => openCompletionForm(request.id)}
                                            className="btn-teal whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40"
                                          >
                                            {isUpdatingStatus ? 'Updating...' : 'Resolve'}
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          disabled={isUpdatingStatus}
                                          onClick={() => void handleStatusChange(request.id, 'Closed')}
                                          className="btn-ghost whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40"
                                        >
                                          {isUpdatingStatus ? 'Updating...' : 'Close'}
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>

                      {displayedRequests.length === 0 && (
                        <p className="px-6 py-10 text-center text-sm tx-muted">
                          {requests.length === 0
                            ? 'No assistance requests found.'
                            : isFieldVolunteer && taskTab === 'available'
                              ? 'No available tasks match this severity.'
                              : isFieldVolunteer
                                ? 'No assignments match this severity.'
                                : 'No requests match this filter.'}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </section>
            )}

            {isFieldVolunteer && mobileVolunteerTab === 'missions' && !isLoading && !errorMessage && (
              <section className="space-y-3 md:hidden" aria-label="Assigned field missions">
                {displayedRequests.length === 0 ? (
                  <div className={`${panelClass} p-6 text-center text-sm tx-muted`}>
                    {requests.length === 0 ? 'No active field missions yet.' : 'No active assignments match your missions.'}
                  </div>
                ) : displayedRequests.map((request) => {
                  const isPendingAcceptance = request.assignmentStatus === 'PendingAcceptance';
                  const isResolved = ['RESOLVED', 'CLOSED'].includes(normalizeRequestStatus(request.status));
                  const isTaskAccepted = request.assignmentStatus === 'Accepted' ||
                    ['ACKNOWLEDGED', 'EN ROUTE'].includes(normalizeRequestStatus(request.status));
                  const directionsUrl = getGoogleMapsDirectionsUrl(request);
                  const isUpdatingStatus = Boolean(updatingStatusByRequest[request.id]);

                  return (
                    <article key={request.id} className={`${panelClass} min-w-0 space-y-4 p-4`}>
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="tx-head break-words text-base font-semibold">{request.title}</h2>
                          <p className="tx-muted mt-1 text-xs">
                            {formatShortRequestId(request.id)} · {request.crisisType}
                          </p>
                        </div>
                        <RequestStatusBadge status={request.status} />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={request.severity} />
                        <span className="font-mono text-xs tx-muted">{formatCoordinates(getRequestPosition(request))}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {directionsUrl && (
                          <a
                            href={directionsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-ghost flex min-h-[44px] items-center justify-center rounded-xl px-3 text-sm font-medium"
                          >
                            Navigate
                          </a>
                        )}
                        {request.contactNumber && (
                          <a
                            href={`tel:${request.contactNumber}`}
                            className="btn-ghost flex min-h-[44px] items-center justify-center rounded-xl px-3 text-sm font-medium"
                          >
                            Call
                          </a>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMission(request);
                          setIsOpen(true);
                        }}
                        className="ha-link min-h-[44px] w-full rounded-xl text-sm font-medium"
                      >
                        Mission details
                      </button>
                      {isPendingAcceptance && (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={isUpdatingStatus}
                            onClick={() => void handleAcceptTask(request.id)}
                            className="btn-teal min-h-[44px] rounded-xl px-3 text-sm font-semibold disabled:opacity-50"
                          >
                            {isUpdatingStatus ? 'Updating...' : 'Accept Task'}
                          </button>
                          <button
                            type="button"
                            disabled={isUpdatingStatus}
                            onClick={() => {
                              setDeclineRequestId(request.id);
                              setDeclineReason('');
                            }}
                            className="btn-red min-h-[44px] rounded-xl px-3 text-sm font-semibold disabled:opacity-50"
                          >
                            Decline
                          </button>
                        </div>
                      )}
                      {isTaskAccepted && !isResolved && (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={isUpdatingStatus}
                            onClick={() => void handleStatusChange(request.id, 'En Route')}
                            className="btn-ghost min-h-[44px] rounded-xl px-3 text-sm font-semibold disabled:opacity-50"
                          >
                            En Route
                          </button>
                          <button
                            type="button"
                            disabled={isUpdatingStatus}
                            onClick={() => openCompletionForm(request.id)}
                            className="btn-teal min-h-[44px] rounded-xl px-3 text-sm font-semibold disabled:opacity-50"
                          >
                            Resolve
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
            )}

            {/* Escalate Case Modal */}
            {isCoordinator && escalateRequest && (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm">
                <div role="dialog" aria-modal="true" className={`${panelClass} w-full max-w-md space-y-4 p-6 shadow-2xl`}>
                  <div>
                    <h2 className="tx-head text-lg font-semibold">Escalate case</h2>
                    <p className="tx-muted mt-1 text-sm">{escalateRequest.title}</p>
                  </div>
                  <textarea
                    value={escalationReason}
                    onChange={(event) => setEscalationReason(event.target.value)}
                    placeholder="Reason for escalation"
                    className={`${textareaClass} min-h-24`}
                  />
                  {caseActionError && <p className="fg-red text-xs font-medium">{caseActionError}</p>}
                  <div className="flex justify-end gap-2 pt-1">
                    <button type="button" onClick={() => setEscalateRequest(null)} className="btn-ghost rounded-full px-4 py-2 text-xs font-medium">
                      Cancel
                    </button>
                    <button type="button" onClick={() => void handleEscalateCase()} className="btn-red rounded-full px-4 py-2 text-xs font-medium">
                      Confirm Escalation
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Merge Case Modal */}
            {isCoordinator && mergeRequest && (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm">
                <div role="dialog" aria-modal="true" className={`${panelClass} w-full max-w-md space-y-4 p-6 shadow-2xl`}>
                  <div>
                    <h2 className="tx-head text-lg font-semibold">Merge case</h2>
                    <p className="tx-muted mt-1 text-sm">
                      Merge <strong className="tx-head font-medium">{mergeRequest.title}</strong> into an active request.
                    </p>
                  </div>
                  <select
                    value={mergeTargetId}
                    onChange={(event) => setMergeTargetId(event.target.value)}
                    className={inputClass}
                  >
                    <option value="">Select active target request</option>
                    {requests
                      .filter((request) =>
                        request.id !== mergeRequest.id &&
                        !['RESOLVED', 'CLOSED'].includes(normalizeRequestStatus(request.status)))
                      .map((request) => (
                        <option key={request.id} value={request.id}>
                          {formatShortRequestId(request.id)} - {request.title}
                        </option>
                      ))}
                  </select>
                  {caseActionError && <p className="fg-red text-xs font-medium">{caseActionError}</p>}
                  <div className="flex justify-end gap-2 pt-1">
                    <button type="button" onClick={() => setMergeRequest(null)} className="btn-ghost rounded-full px-4 py-2 text-xs font-medium">
                      Cancel
                    </button>
                    <button type="button" onClick={() => void handleMergeCase()} className="btn-teal rounded-full px-4 py-2 text-xs font-medium">
                      Merge Case
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Field Volunteer Mission Details Modal */}
            {isFieldVolunteer && isOpen && selectedMission && (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm">
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="mission-details-heading"
                  className={`${panelClass} w-full max-w-lg p-6 shadow-2xl`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wider tx-muted">Mission details</p>
                      <h2 id="mission-details-heading" className="mt-1 text-lg font-semibold tx-head">
                        {selectedMission.title}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        setSelectedMission(null);
                      }}
                      className="rounded-full p-1.5 tx-muted transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--tx-head)]"
                      aria-label="Close mission details"
                    >
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                  <dl className="ha-subcard mt-5 grid grid-cols-1 gap-4 rounded-2xl p-4 sm:grid-cols-2">
                    <DetailRow label="Request ID" value={formatRequestId(selectedMission.id)} mono />
                    <DetailRow
                      label="Severity"
                      value={severityLabels[getNumericSeverity(selectedMission.severity)] ?? String(selectedMission.severity)}
                      color={severityColors[getNumericSeverity(selectedMission.severity)]}
                    />
                    <DetailRow label="Latitude" value={getRequestPosition(selectedMission)[0].toFixed(6)} mono />
                    <DetailRow label="Longitude" value={getRequestPosition(selectedMission)[1].toFixed(6)} mono />
                    {selectedMissionDirectionsUrl && (
                      <div className="sm:col-span-2">
                        <a
                          href={selectedMissionDirectionsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ha-link inline-flex text-xs font-medium"
                        >
                          Get Directions
                        </a>
                      </div>
                    )}
                    <DetailRow label="Caller / victim contact" value={selectedMission.contactNumber || 'Not provided'} mono />
                  </dl>
                  <div className="mt-5">
                    <label htmlFor="mission-notes" className="text-xs font-medium uppercase tracking-wider tx-muted">Mission Notes</label>
                    <textarea
                      id="mission-notes"
                      readOnly
                      value={selectedMission.description || 'No emergency context provided.'}
                      rows={4}
                      className={`${textareaClass} mt-2 resize-none leading-relaxed`}
                    />
                  </div>
                  <div className="mt-6 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        setSelectedMission(null);
                      }}
                      className="btn-ghost rounded-full px-4 py-2 text-xs font-medium"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Smart Match Modal */}
            {isCoordinator && resourceMatchRequestId && (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm sm:p-6">
                <section
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="resource-match-heading"
                  className={`${panelClass} ops-scroll max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6 shadow-2xl`}
                >
                  <div className="ha-bb flex items-start justify-between gap-4 pb-4">
                    <div>
                      <p className="fg-teal text-xs font-medium uppercase tracking-wider">Smart Match</p>
                      <h2 id="resource-match-heading" className="mt-1 text-lg font-semibold tx-head">
                        {requests.find((request) => request.id === resourceMatchRequestId)?.title ?? 'Resource recommendations'}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setResourceMatchRequestId(null)}
                      className="rounded-full p-1.5 tx-muted transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--tx-head)]"
                      aria-label="Close resource recommendations"
                    >
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>
                  </div>

                  {isLoadingResourceMatches ? (
                    <p className="py-12 text-center text-sm tx-muted" role="status">Loading recommendations...</p>
                  ) : resourceMatchError ? (
                    <p className="fg-red py-12 text-center text-sm" role="alert">{resourceMatchError}</p>
                  ) : resourceMatchResult ? (
                    <>
                      <div className="mt-6 grid gap-6 lg:grid-cols-2">
                        <section aria-labelledby="recommended-volunteers-heading">
                          <h3 id="recommended-volunteers-heading" className="text-sm font-semibold tx-head">
                            Recommended volunteers
                          </h3>
                          {resourceMatchResult.recommendedVolunteers.length === 0 ? (
                            <p className="ha-subcard mt-3 rounded-2xl p-4 text-sm tx-muted">
                              No volunteer recommendations available.
                            </p>
                          ) : (
                            <ol className="mt-3 space-y-3">
                              {resourceMatchResult.recommendedVolunteers.map((volunteer, index) => {
                                const routeKey = recommendedVolunteerRouteKey(resourceMatchResult.assistanceRequestId, volunteer.id);
                                const volunteerLocation = volunteers.find((candidate) => candidate.id === volunteer.id);
                                const route = routeResultsByTarget[routeKey];
                                return (
                                  <li key={volunteer.id} className="ha-subcard rounded-2xl p-4">
                                    <div className="flex items-start justify-between gap-3">
                                      <div>
                                        <p className="text-sm font-medium tx-head">
                                          <span className="mr-2 font-mono text-xs tx-muted">{index + 1}.</span>
                                          {volunteer.fullName}
                                        </p>
                                        <p className="mt-1 text-xs tx-body">{volunteer.skills || 'Skills not listed'}</p>
                                      </div>
                                      <span className="ha-pill pill-slate shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                                        {typeof (volunteer.distanceKm ?? volunteer.distance) === 'number'
                                          ? `${(volunteer.distanceKm ?? volunteer.distance)?.toFixed(1)} km`
                                          : 'Distance unavailable'}
                                      </span>
                                    </div>
                                    <p className="mt-2.5 text-xs leading-relaxed tx-muted">{volunteer.matchReason}</p>
                                    {volunteer.constraintBreakdown && (
                                      <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                                        <span className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                          Skill: {volunteer.constraintBreakdown.skillMatch ? 'Match' : 'Secondary'}
                                        </span>
                                        <span className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                          Workload: {volunteer.constraintBreakdown.workloadAvailable ? 'Available' : 'Busy'}
                                        </span>
                                        <span className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                          Distance: {volunteer.constraintBreakdown.proximityStatus}
                                        </span>
                                        <span className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                          Assignments: {volunteer.constraintBreakdown.activeAssignmentCount}
                                        </span>
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      disabled={isCalculatingRoute || !volunteerLocation}
                                      onClick={() => volunteerLocation && void calculateRouteForTarget(
                                        routeKey,
                                        [volunteerLocation.latitude, volunteerLocation.longitude],
                                        [
                                          resourceMatchResult.requestSummary.latitude,
                                          resourceMatchResult.requestSummary.longitude,
                                        ],
                                      )}
                                      className="ha-pill pill-teal mt-3 rounded-full px-3.5 py-1.5 text-xs font-medium transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                                    >
                                      {calculatingRouteTarget === routeKey ? 'Calculating...' : 'Calculate Route'}
                                    </button>
                                    {!volunteerLocation && (
                                      <p className="mt-2 text-[11px] tx-muted">Volunteer location is unavailable.</p>
                                    )}
                                    {route && <RouteSummary route={route} />}
                                    {routeErrorsByTarget[routeKey] && (
                                      <p role="alert" className="fg-red mt-2 text-[11px]">
                                        {routeErrorsByTarget[routeKey]}
                                      </p>
                                    )}
                                  </li>
                                );
                              })}
                            </ol>
                          )}
                        </section>

                        <section aria-labelledby="recommended-inventory-heading">
                          <h3 id="recommended-inventory-heading" className="text-sm font-semibold tx-head">
                            Recommended inventory
                          </h3>
                          {resourceMatchResult.recommendedInventoryItems.length === 0 ? (
                            <p className="ha-subcard mt-3 rounded-2xl p-4 text-sm tx-muted">
                              No inventory recommendations available.
                            </p>
                          ) : (
                            <ul className="mt-3 space-y-3">
                              {resourceMatchResult.recommendedInventoryItems.map((item) => (
                                <li key={item.id} className="ha-subcard rounded-2xl p-4">
                                  <div className="flex items-start justify-between gap-3">
                                    <p className="text-sm font-medium tx-head">{item.name}</p>
                                    <span className="ha-pill pill-slate shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                                      Qty: {item.quantity}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-xs tx-body">{item.location || 'Location unavailable'}</p>
                                  <p className="mt-2.5 text-xs leading-relaxed tx-muted">{item.matchReason}</p>
                                  {item.constraintBreakdown && (
                                    <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                                      <span className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                        Stock: {item.constraintBreakdown.stockAvailable ? 'Available' : 'Short'}
                                      </span>
                                      <span className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                        Distance: {item.constraintBreakdown.proximityStatus}
                                      </span>
                                      <span className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                        Threshold: {item.constraintBreakdown.thresholdSafe ? 'Protected' : 'Breached'}
                                      </span>
                                      <span className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                        After allocation: {item.constraintBreakdown.quantityAfterAllocation} {item.unit ?? 'units'}
                                      </span>
                                    </div>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </section>
                      </div>

                      <section className="mt-6" aria-labelledby="recommended-shelters-heading">
                        <div>
                          <h3 id="recommended-shelters-heading" className="text-sm font-semibold tx-head">
                            Recommended shelters
                          </h3>
                          <p className="mt-1 text-xs tx-muted">
                            Active shelters with open capacity, ranked by suitability and distance.
                          </p>
                        </div>
                        {resourceMatchResult.recommendedShelters.length === 0 ? (
                          <p className="ha-subcard mt-3 rounded-2xl p-4 text-sm tx-muted">
                            No active shelters with remaining capacity are available.
                          </p>
                        ) : (
                          <ol className="mt-3 grid gap-3 md:grid-cols-2">
                            {resourceMatchResult.recommendedShelters.map((shelter, index) => {
                              const routeKey = recommendedShelterRouteKey(resourceMatchResult.assistanceRequestId, shelter.id);
                              const shelterLocation = mapShelters.find((candidate) => candidate.id === shelter.id);
                              const route = routeResultsByTarget[routeKey];
                              return (
                                <li key={shelter.id} className="ha-subcard rounded-2xl p-4">
                                  <div className="flex items-start justify-between gap-3">
                                    <div>
                                      <p className="text-sm font-medium tx-head">
                                        <span className="mr-2 font-mono text-xs tx-muted">{index + 1}.</span>
                                        {shelter.name}
                                      </p>
                                      <p className="mt-1 text-xs tx-muted">{shelter.matchReason}</p>
                                    </div>
                                    <span className="ha-pill pill-slate shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                                      {shelter.distanceKm.toFixed(1)} km
                                    </span>
                                  </div>
                                  <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                                    <span className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                      Remaining capacity: {shelter.remainingCapacity}
                                    </span>
                                    <span className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                      Suitability: {shelter.suitabilityMatchScore.toFixed(0)}%
                                    </span>
                                    {shelter.matchingNeeds.length > 0 && (
                                      <span className="col-span-2 rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 tx-body">
                                        Matching needs: {shelter.matchingNeeds.join(', ')}
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-3 flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() => void handleShelterRecommendation(shelter.id)}
                                      disabled={recommendingShelterId !== null || recommendedShelterId === shelter.id}
                                      className="btn-teal rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-55"
                                    >
                                      {recommendingShelterId === shelter.id
                                        ? 'Recording...'
                                        : recommendedShelterId === shelter.id
                                          ? 'Recommended'
                                          : 'Recommend for request'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isCalculatingRoute || !shelterLocation}
                                      onClick={() => shelterLocation && void calculateRouteForTarget(
                                        routeKey,
                                        [
                                          resourceMatchResult.requestSummary.latitude,
                                          resourceMatchResult.requestSummary.longitude,
                                        ],
                                        [shelterLocation.latitude, shelterLocation.longitude],
                                      )}
                                      className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-45"
                                    >
                                      {calculatingRouteTarget === routeKey ? 'Calculating...' : 'Calculate Route'}
                                    </button>
                                  </div>
                                  {!shelterLocation && (
                                    <p className="mt-2 text-[11px] tx-muted">Shelter location is unavailable.</p>
                                  )}
                                  {route && <RouteSummary route={route} />}
                                  {routeErrorsByTarget[routeKey] && (
                                    <p role="alert" className="fg-red mt-2 text-[11px]">
                                      {routeErrorsByTarget[routeKey]}
                                    </p>
                                  )}
                                </li>
                              );
                            })}
                          </ol>
                        )}
                      </section>

                      {resourceMatchResult.alternatives?.length > 0 && (
                        <section className="ha-attn mt-6 rounded-3xl p-5" aria-labelledby="alternative-allocation-heading">
                          <div>
                            <p className="fg-amber text-[11px] font-medium uppercase tracking-wider">Fallback planning</p>
                            <h3 id="alternative-allocation-heading" className="mt-1 text-sm font-semibold tx-head">
                              Alternative Allocation Recommendations
                            </h3>
                          </div>
                          <div className="mt-4 grid gap-3 md:grid-cols-2">
                            {resourceMatchResult.alternatives.map((alternative) => (
                              <article key={`${alternative.type}-${alternative.inventoryItemId ?? alternative.title}`} className="ha-subcard rounded-2xl p-4">
                                <div className="flex items-start justify-between gap-3">
                                  <div>
                                    <p className="text-sm font-semibold tx-head">{alternative.title}</p>
                                    <p className="mt-1.5 text-xs leading-relaxed tx-muted">{alternative.explanation}</p>
                                  </div>
                                  {alternative.quantity > 0 && (
                                    <span className="ha-pill pill-amber shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                                      {alternative.quantity} units
                                    </span>
                                  )}
                                </div>
                                {alternative.tradeoffs?.length > 0 && (
                                  <ul className="mt-3 list-disc space-y-1 pl-5 text-[11px] tx-body">
                                    {alternative.tradeoffs.map((tradeoff) => (
                                      <li key={tradeoff}>{tradeoff}</li>
                                    ))}
                                  </ul>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleAlternativeAction(alternative)}
                                  className="ha-pill pill-teal mt-4 rounded-full px-3.5 py-1.5 text-xs font-medium transition hover:brightness-110"
                                >
                                  {alternative.actionLabel}
                                </button>
                              </article>
                            ))}
                          </div>
                        </section>
                      )}
                    </>
                  ) : (
                    <p className="py-12 text-center text-sm tx-muted" role="status">No recommendations are available.</p>
                  )}

                  <div className="ha-bt mt-6 flex justify-end pt-4">
                    <button
                      type="button"
                      onClick={() => setResourceMatchRequestId(null)}
                      className="btn-ghost rounded-full px-4 py-2 text-xs font-medium"
                    >
                      Close
                    </button>
                  </div>
                </section>
              </div>
            )}
          </div>
          {isFieldVolunteer && (
            <nav
              className="ha-card fixed inset-x-0 bottom-0 z-40 grid min-h-[56px] grid-cols-3 rounded-none border-x-0 border-b-0 px-2 pt-1 md:hidden"
              style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
              aria-label="Volunteer navigation"
            >
              <button
                type="button"
                onClick={() => setMobileVolunteerTab('missions')}
                aria-current={mobileVolunteerTab === 'missions' ? 'page' : undefined}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium ${
                  mobileVolunteerTab === 'missions' ? 'tx-head' : 'tx-muted'
                }`}
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9ZM12 12l9-4.5M12 12v9m0-9L3 7.5" />
                </svg>
                Missions
              </button>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium tx-muted"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4 11.5-11.5Z" />
                </svg>
                Report
              </button>
              <button
                type="button"
                onClick={() => setMobileVolunteerTab('profile')}
                aria-current={mobileVolunteerTab === 'profile' ? 'page' : undefined}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium ${
                  mobileVolunteerTab === 'profile' ? 'tx-head' : 'tx-muted'
                }`}
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M20 21a8 8 0 0 0-16 0m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" />
                </svg>
                Profile
              </button>
            </nav>
          )}
        </div>
      </main>

      {/* Decline Task Modal */}
      {declineRequestId && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="decline-task-heading"
            onSubmit={(event) => void submitDecline(event)}
            className={`${panelClass} w-full max-w-lg space-y-4 p-6 shadow-2xl`}
          >
            <div>
              <h2 id="decline-task-heading" className="text-lg font-semibold tx-head">Decline task</h2>
              <p className="mt-1 text-sm tx-muted">Provide a reason so the coordinator can reassign this task.</p>
            </div>
            <div>
              <label htmlFor="decline-reason" className="block text-xs font-medium tx-muted">
                Reason
              </label>
              <textarea
                id="decline-reason"
                value={declineReason}
                onChange={(event) => setDeclineReason(event.target.value)}
                required
                maxLength={500}
                rows={4}
                className={`${textareaClass} mt-2 resize-y`}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeclineRequestId(null)}
                className="btn-ghost rounded-full px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!declineReason.trim() || Boolean(updatingStatusByRequest[declineRequestId])}
                className="btn-red rounded-full px-4 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
              >
                {updatingStatusByRequest[declineRequestId] ? 'Declining...' : 'Confirm Decline'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Complete Task Modal */}
      {completionRequestId && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="completion-details-heading"
            onSubmit={(event) => void submitCompletion(event)}
            className={`${panelClass} w-full max-w-lg space-y-4 p-6 shadow-2xl`}
          >
            <div>
              <h2 id="completion-details-heading" className="text-lg font-semibold tx-head">Complete task</h2>
              <p className="mt-1 text-sm tx-muted">Record notes and the time spent on this mission.</p>
            </div>
            <div>
              <label htmlFor="completion-notes" className="block text-xs font-medium tx-muted">
                Completion notes (optional)
              </label>
              <textarea
                id="completion-notes"
                value={completionNotesDraft}
                onChange={(event) => setCompletionNotesDraft(event.target.value)}
                maxLength={2000}
                rows={4}
                className={`${textareaClass} mt-2 resize-y`}
              />
            </div>
            <div>
              <label htmlFor="hours-logged" className="block text-xs font-medium tx-muted">
                Hours spent (optional)
              </label>
              <input
                id="hours-logged"
                type="number"
                min="0"
                step="0.25"
                value={hoursLoggedDraft}
                onChange={(event) => setHoursLoggedDraft(event.target.value)}
                className={`${inputClass} mt-2`}
              />
            </div>
            {completionFormError && (
              <p role="alert" className="fg-red text-xs font-medium">{completionFormError}</p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCompletionRequestId(null)}
                className="btn-ghost rounded-full px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(updatingStatusByRequest[completionRequestId])}
                className="btn-teal rounded-full px-5 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
              >
                {updatingStatusByRequest[completionRequestId] ? 'Saving...' : 'Mark Resolved'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast Notification */}
      {notification && (
        <div
          role={notification.type === 'error' ? 'alert' : 'status'}
          aria-live={notification.type === 'error' ? 'assertive' : 'polite'}
          className={`ha-card fixed bottom-6 right-6 z-[1100] flex items-center gap-3 rounded-2xl px-4 py-3 text-sm shadow-xl ${
            notification.type === 'success'
              ? 'border-teal-500/35 tx-head'
              : 'border-red-500/35 tx-head'
          }`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full ${notification.type === 'success' ? 'bg-teal-400' : 'bg-red-400'}`} />
          <span>{notification.message}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="rounded-full p-1 tx-muted transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--tx-head)]"
            aria-label="Dismiss notification"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      <CaseTimelineModal request={timelineRequest} onClose={() => setTimelineRequest(null)} />
    </div>
  );
}

function SeverityBadge({ severity }: { severity: number | string }) {
  const numericSeverity = typeof severity === 'string' ? severityValues[severity] : severity;

  let pillClass = 'pill-teal';
  if (numericSeverity === 3) pillClass = 'pill-red';
  else if (numericSeverity === 2) pillClass = 'pill-amber';
  else if (numericSeverity === 0) pillClass = 'pill-slate';

  return (
    <span className={`ha-pill ${pillClass} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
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
      className="ha-icon-btn flex h-8 w-8 items-center justify-center rounded-full transition-colors"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}

function DetailRow({ label, value, color, mono }: { label: string; value: string; color?: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[11px] font-medium tx-muted">{label}</dt>
      <dd className={`truncate ${mono ? 'font-mono text-xs' : 'text-sm font-medium'} tx-head`} style={color ? { color } : undefined}>
        {value}
      </dd>
    </div>
  );
}