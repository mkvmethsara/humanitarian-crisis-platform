import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import axios from 'axios';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import { Link } from 'react-router-dom';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import { RequestStatusBadge } from './RequestStatus';
import AiDecisionReviewControl, { type AiDecisionAuditLog } from './AiDecisionReviewControl';
import AiRationalePopover from './AiRationalePopover';
import CaseTimelineModal from './CaseTimelineModal';
import { normalizeRequestStatus } from '../utils/requestStatus';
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
  getRequestMarkerIcon,
  type CalculatedRoute,
  type MapLayerKey,
  type MapLayerVisibility,
  type MapOperationalZone,
  type MapServiceCentre,
  type MapShelter,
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

interface Volunteer {
  id: number;
  userId: string | null;
  fullName: string;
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

const OVERDUE_THRESHOLD_MS = 2 * 60 * 60 * 1000;

const panelClass = 'ha-card rounded-2xl';
const metricValueClass = 'mt-3 font-sans text-[28px] font-bold leading-none tracking-tight tabular-nums tx-head';
//const metricTagClass = 'tx-faint font-mono text-[9px] tracking-[0.15em]';
//const labelClass = 'tx-faint font-mono text-[10px] uppercase tracking-[0.2em]';

const mapStyles = `
  .requests-map .leaflet-container { background: var(--map-bg); font-family: inherit; }
  .requests-map .leaflet-tile-pane { filter: grayscale(0.2) saturate(0.8); }
  :root[data-theme="dark"] .requests-map .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(0.9) contrast(0.88) saturate(0.6); }
  .requests-map .leaflet-control-attribution { background: var(--header-bg); color: var(--tx-muted); font-size: 10px; }
  .requests-map .leaflet-control-attribution a { color: var(--tx-faint); }
  .requests-map .leaflet-popup-content-wrapper { background: var(--surface); color: var(--tx-head); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--popup-shadow); }
  .requests-map .leaflet-popup-content { margin: 10px 14px; font-size: 12px; line-height: 1.5; }
  .requests-map .leaflet-popup-tip { background: var(--surface); }
  .requests-map .leaflet-popup-close-button { color: var(--tx-muted) !important; }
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

const formatCoordinates = ([lat, lng]: [number, number]) =>
  `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lng).toFixed(4)}°${lng >= 0 ? 'E' : 'W'}`;

const formatRequestId = (id: string) => `REQ-${id}`;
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
  const { userRole, userId } = useAuth();
  useSignalR();
  const isFieldVolunteer = userRole.toLowerCase() === 'fieldvolunteer';
  const isCoordinator = userRole.toLowerCase() === 'coordinator';
  const token = localStorage.getItem('jwt');
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [aiDecisionAuditLogs, setAiDecisionAuditLogs] = useState<AiDecisionAuditLog[]>([]);
  const [aiDecisionAuditError, setAiDecisionAuditError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(token !== null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : 'Your session has expired. Please log in to view requests.',
  );
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [timelineRequest, setTimelineRequest] = useState<{ id: string; title: string } | null>(null);
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  type PriorityQueueSort = 'priority' | 'latest' | 'oldest' | 'severity';
  type RecentLogSort = 'default' | 'latest' | 'oldest' | 'priority' | 'severity';
  const [priorityQueueSort, setPriorityQueueSort] = useState<PriorityQueueSort>('priority');
  const [recentLogSort, setRecentLogSort] = useState<RecentLogSort>('default');
  type CaseQuickFilter = 'all' | 'open' | 'overdue' | 'escalated' | 'unresolved';
  const [caseFilter, setCaseFilter] = useState<CaseQuickFilter>('all');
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
  const [mapShelters, setMapShelters] = useState<MapShelter[]>([]);
  const [mapServiceCentres, setMapServiceCentres] = useState<MapServiceCentre[]>([]);
  const [operationalZones, setOperationalZones] = useState<MapOperationalZone[]>([]);
  const [mapLayers, setMapLayers] = useState<MapLayerVisibility>(initialMapLayerVisibility);
  const [mapDataError, setMapDataError] = useState<string | null>(null);
  const [calculatedRoute, setCalculatedRoute] = useState<CalculatedRoute | null>(null);
  const [routeResultsByTarget, setRouteResultsByTarget] = useState<Record<string, CalculatedRoute>>({});
  const [routeErrorsByTarget, setRouteErrorsByTarget] = useState<Record<string, string>>({});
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
    if (!isCoordinator || !token) {
      return;
    }

    const controller = new AbortController();

    const fetchVolunteers = async () => {
      try {
        const response = await axiosClient.get<Volunteer[]>('/volunteers', {
          signal: controller.signal,
        });

        setVolunteers(
          Array.isArray(response.data)
            ? response.data.filter((volunteer) => Boolean(volunteer.userId))
            : [],
        );
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }

        console.error('Unable to load volunteers:', error);
        setErrorMessage('Unable to load volunteers for dispatch. Please try again.');
      }
    };

    void fetchVolunteers();
    return () => controller.abort();
  }, [isCoordinator, token]);

  const handleDispatch = async (requestId: string, volunteerId: string) => {
    if (normalizeRequestStatus(requests.find((request) => request.id === requestId)?.status) === 'CLOSED') {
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
    if (!volunteerProfile || isSavingProfile) {
      return;
    }

    setIsSavingProfile(true);
    setProfileError(null);
    setProfileSaved(false);
    try {
      const response = await axiosClient.put<VolunteerProfile>('/volunteers/me', {
        skills: volunteerProfile.skills,
        certifications: volunteerProfile.certifications,
        latitude: volunteerProfile.latitude,
        longitude: volunteerProfile.longitude,
        isAvailable,
        availableDays: volunteerProfile.availableDays,
        availableShift: volunteerProfile.availableShift,
      });
      setVolunteerProfile(response.data);
      setProfileSaved(true);
    } catch (error: unknown) {
      console.error('Unable to save volunteer profile:', error);
      setProfileError('Unable to save your profile. Please try again.');
    } finally {
      setIsSavingProfile(false);
    }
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

  const criticalRequestsCount = activeRequests.filter((request) => getNumericSeverity(request.severity) === 3).length;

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
    severityFilter === 'all' ? requests : requests.filter((request) => getNumericSeverity(request.severity) === severityFilter);

  const isUnresolvedCase = (request: AssistanceRequest) =>
    !['RESOLVED', 'CLOSED'].includes(normalizeRequestStatus(request.status));
  const caseFilteredRequests = filteredRequests.filter((request) => {
    if (caseFilter === 'open' || caseFilter === 'unresolved') return isUnresolvedCase(request);
    if (caseFilter === 'escalated') return Boolean(request.isEscalated);
    if (caseFilter === 'overdue') {
      if (!isUnresolvedCase(request) || !request.createdAt) return false;
      return Date.now() - new Date(request.createdAt).getTime() > OVERDUE_THRESHOLD_MS;
    }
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

  const selectedRequest = activeRequests.find((request) => request.id === selectedRequestId) ?? null;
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

  const focusRequest = (request: AssistanceRequest) => {
    setSelectedRequestId(request.id);
    setCalculatedRoute(null);
    setActiveRouteTarget(null);
    map?.flyTo(getRequestPosition(request), Math.max(map.getZoom(), 11), { duration: 0.8 });
  };

  const resetMapView = () => {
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

  const getMarkerIcon = (severityNumber: number | string) => {
    return getRequestMarkerIcon(severityNumber);
  };

  return (
    <div className="flex h-screen overflow-hidden ha-page font-sans antialiased">
      <style>{mapStyles}</style>
      <Sidebar activeTab="requests" criticalRequestsCount={criticalRequestsCount} />

      <main className="relative flex flex-1 flex-col overflow-hidden">
        <header className="ha-header flex h-16 flex-shrink-0 items-center justify-between px-8 sticky top-0 z-10 backdrop-blur">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">{isFieldVolunteer ? 'Active Field Missions' : 'Assistance Requests'}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="ha-card tx-body flex items-center gap-2 rounded-full px-3 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/60"></span>
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500"></span>
              </span>
              System connected
            </span>
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto p-8">
          <div className="mx-auto max-w-[1400px] space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">
                  {isFieldVolunteer ? 'Active Field Missions' : 'Assistance Requests'}
                </h1>
                <p className="mt-1 text-sm tx-muted">
                  {isFieldVolunteer
                    ? 'Coordinate and update your assigned field missions.'
                    : 'Review incoming requests, adjust severity, and view reported locations.'}
                </p>
              </div>
              {isFieldVolunteer ? (
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <Link
                    to="/"
                    className="ha-card tx-head rounded-lg px-3 py-2 text-xs font-medium transition hover:bg-[var(--surface-2)]"
                  >
                    Report Field Incident
                  </Link>
                  <label className="ha-card flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 transition hover:bg-[var(--surface-2)]">
                    <span className="text-xs font-medium tx-head">Duty Status</span>
                    <span className={`text-xs font-semibold ${volunteerProfile?.isAvailable ? 'text-emerald-500' : 'tx-muted'}`}>
                      {volunteerProfile?.isAvailable ? 'Online' : 'Offline'}
                    </span>
                    <input
                      type="checkbox"
                      checked={volunteerProfile?.isAvailable ?? false}
                      disabled={!volunteerProfile || isSavingProfile}
                      onChange={(event) => void saveVolunteerProfile(undefined, event.target.checked)}
                      className="peer sr-only"
                      aria-label="Toggle duty status"
                    />
                    <span
                      aria-hidden="true"
                      className={`relative h-5 w-9 rounded-full transition-colors ${volunteerProfile?.isAvailable ? 'bg-emerald-500/70' : 'bg-[var(--line-btn)]'} after:absolute after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform ${volunteerProfile?.isAvailable ? 'after:translate-x-4' : 'after:translate-x-0.5'}`}
                    ></span>
                  </label>
                </div>
              ) : null}
            </div>

            {isLoading && (
              <div role="status" className={`${panelClass} flex items-center gap-3 p-5 text-sm tx-body`}>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true"></span>
                Loading assistance requests...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="ha-card rounded-xl border-l-4 border-l-red-500 bg-[var(--tile-red-bg)] p-4 text-sm tx-head">
                {errorMessage}
              </div>
            )}
            {isCoordinator && aiDecisionAuditError && (
              <div role="alert" className="ha-card rounded-xl border-l-4 border-l-amber-500 p-4 text-sm tx-head">
                {aiDecisionAuditError}
              </div>
            )}

            {isFieldVolunteer && volunteerProfile && (
              <section aria-labelledby="volunteer-profile-heading" className={`${panelClass} p-5`}>
                <div className="mb-4">
                  <h2 id="volunteer-profile-heading" className="tx-head text-base font-semibold">Volunteer profile & availability</h2>
                  <p className="mt-1 text-xs tx-muted">Keep your skills, base location, and scheduling preferences current.</p>
                </div>
                <form className="grid gap-4 md:grid-cols-2" onSubmit={(event) => void saveVolunteerProfile(event)}>
                  <label className="grid gap-1 text-xs tx-muted">
                    Skills
                    <input
                      value={volunteerProfile.skills}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, skills: event.target.value });
                        setProfileSaved(false);
                      }}
                      className="ha-card rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-sm tx-head"
                    />
                  </label>
                  <label className="grid gap-1 text-xs tx-muted">
                    Certifications
                    <input
                      value={volunteerProfile.certifications ?? ''}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, certifications: event.target.value });
                        setProfileSaved(false);
                      }}
                      className="ha-card rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-sm tx-head"
                    />
                  </label>
                  <label className="grid gap-1 text-xs tx-muted">
                    Base latitude
                    <input
                      type="number"
                      step="any"
                      value={volunteerProfile.latitude}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, latitude: Number(event.target.value) });
                        setProfileSaved(false);
                      }}
                      className="ha-card rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-sm tx-head"
                    />
                  </label>
                  <label className="grid gap-1 text-xs tx-muted">
                    Base longitude
                    <input
                      type="number"
                      step="any"
                      value={volunteerProfile.longitude}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, longitude: Number(event.target.value) });
                        setProfileSaved(false);
                      }}
                      className="ha-card rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-sm tx-head"
                    />
                  </label>
                  <fieldset className="md:col-span-2">
                    <legend className="mb-2 text-xs tx-muted">Available days</legend>
                    <div className="flex flex-wrap gap-2">
                      {availableDays.map((day) => {
                        const selected = (volunteerProfile.availableDays ?? '')
                          .split(',')
                          .map((selectedDay) => selectedDay.trim())
                          .includes(day);
                        return (
                          <label key={day} className="ha-card flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2 text-xs tx-body">
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() => toggleAvailableDay(day)}
                              className="accent-[var(--primary)]"
                            />
                            {day}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                  <label className="grid gap-1 text-xs tx-muted md:col-span-2">
                    Preferred shift
                    <select
                      value={volunteerProfile.availableShift ?? ''}
                      onChange={(event) => {
                        setVolunteerProfile({ ...volunteerProfile, availableShift: event.target.value || null });
                        setProfileSaved(false);
                      }}
                      className="ha-card rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-sm tx-head"
                    >
                      <option value="">Select a shift</option>
                      {availableShifts.map((shift) => <option key={shift} value={shift}>{shift}</option>)}
                    </select>
                  </label>
                  <div className="flex items-center justify-between gap-3 md:col-span-2">
                    {profileError ? (
                      <p role="alert" className="text-sm text-red-500">{profileError}</p>
                    ) : profileSaved ? (
                      <p role="status" className="text-sm text-emerald-500">Profile saved.</p>
                    ) : <span />}
                    <button
                      type="submit"
                      disabled={isSavingProfile}
                      className="rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSavingProfile ? 'Saving...' : 'Save profile'}
                    </button>
                  </div>
                </form>
              </section>
            )}

            {!isFieldVolunteer && !isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className={`${panelClass} p-5`}>
                  <div className="flex items-start justify-between">
                    <p className="text-xs font-medium uppercase tracking-wide tx-muted">Active requests</p>
                  </div>
                  <p className={metricValueClass}>{String(activeRequests.length).padStart(2, '0')}</p>
                  <div className="mt-4 flex h-1.5 overflow-hidden rounded-full bg-[var(--line-btn)]" aria-hidden="true">
                    {severityCounts.map(({ severity, count }) =>
                      count > 0 ? (
                        <span
                          key={severity}
                          style={{ width: `${(count / activeRequests.length) * 100}%`, backgroundColor: severityColors[severity] }}
                        ></span>
                      ) : null,
                    )}
                  </div>
                  <div className="mt-3 flex justify-between font-mono text-[10px] uppercase tracking-wider tx-muted">
                    {severityCounts.map(({ severity, count }) => (
                      <span key={severity} className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: severityColors[severity] }}></span>
                        {count}
                      </span>
                    ))}
                  </div>
                </div>
                
                <div className={`${panelClass} p-5`}>
                  <div className="flex items-start justify-between">
                    <p className="text-xs font-medium uppercase tracking-wide tx-muted">Critical requests</p>
                  </div>
                  <p className={`${metricValueClass} ${criticalRequestsCount > 0 ? 'text-red-500' : 'tx-head'}`}>
                    {String(criticalRequestsCount).padStart(2, '0')}
                  </p>
                  <p className="mt-4 text-xs font-medium tx-muted">
                    {criticalRequestsCount > 0 ? 'Immediate dispatch required' : 'No critical requests'}
                  </p>
                </div>
                
                <div className={`${panelClass} p-5`}>
                  <div className="flex items-start justify-between">
                    <p className="text-xs font-medium uppercase tracking-wide tx-muted">Requests on map</p>
                  </div>
                  <p className={metricValueClass}>{String(activeRequests.length).padStart(2, '0')}</p>
                  <p className="mt-4 text-xs font-medium tx-muted">
                    <span className="font-semibold text-amber-500">{severityCounts[1].count}</span> high
                    <span className="mx-2 text-[var(--line-btn)]">|</span>
                    <span className="font-semibold text-cyan-500">{severityCounts[2].count + severityCounts[3].count}</span> stable
                  </p>
                </div>
              </div>
            )}

            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                {!isFieldVolunteer && (
                <section aria-labelledby="map-heading" className={`${panelClass} flex flex-col overflow-hidden`}>
                  <div className="flex flex-wrap items-center justify-between gap-3 ha-bb px-6 py-4">
                    <div>
                      <h2 id="map-heading" className="tx-head text-[15px] font-semibold">Live map</h2>
                      <MapLayerToggles layers={mapLayers} onToggle={toggleMapLayer} />
                    </div>
                    <span className="flex items-center gap-1.5 text-[11px] font-medium tx-muted">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true"></span>
                      Live
                    </span>
                  </div>

                  <div className="requests-map relative flex-1 min-h-[420px]">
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
                            <div className="ha-popup-sub text-xs mt-0.5">{severityLabels[getNumericSeverity(request.severity)] ?? request.severity} severity</div>
                          </Popup>
                        </Marker>
                      ))}
                      {calculatedRoute && (
                        <RoutePolyline route={calculatedRoute} />
                      )}
                      <OperationalMapOverlays
                        layers={mapLayers}
                        shelters={mapShelters}
                        serviceCentres={mapServiceCentres}
                        zones={operationalZones}
                      />
                    </MapContainer>
                    {mapDataError && (
                      <div role="status" className="absolute left-4 top-4 z-[500] rounded-lg ha-card px-3 py-2 text-[11px] tx-muted">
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
                        <div className="pointer-events-auto absolute bottom-4 left-4 w-72 rounded-xl ha-card p-4 shadow-lg">
                          <div className="flex items-start justify-between gap-3">
                            <p className="font-mono text-[10px] uppercase tracking-wider tx-muted">
                              {formatRequestId(selectedRequest.id)}
                            </p>
                            <button
                              type="button"
                              onClick={() => setSelectedRequestId(null)}
                              className="-mr-1 -mt-1 rounded p-1 tx-faint transition-colors hover:bg-[var(--hover)] hover:text-[var(--tx-body)]"
                              aria-label="Close request details"
                            >
                              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                <path d="M18 6 6 18M6 6l12 12" />
                              </svg>
                            </button>
                          </div>
                          <p className="mt-1.5 text-sm font-semibold tx-head">{selectedRequest.title}</p>
                          <dl className="mt-4 space-y-2 text-xs">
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
                            <div className="mt-4 border-t border-[var(--line)] pt-3">
                              <button
                                type="button"
                                disabled={isCalculatingRoute || !selectedAssignedVolunteer}
                                onClick={() => void calculateVolunteerRoute(selectedRequest)}
                                className="w-full rounded-lg border border-[var(--primary)] px-3 py-2 text-xs font-medium text-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-50"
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
                                <p role="alert" className="mt-2 text-[11px] text-red-500">
                                  {routeErrorsByTarget[assignedRouteKey(selectedRequest.id)]}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  
                  <div className="tx-body ha-bt flex flex-wrap items-center justify-center gap-x-7 gap-y-2 px-6 py-3.5 text-[11px] font-medium uppercase tracking-wider">
                    <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#ef4444]" /> Critical</span>
                    <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#f59e0b]" /> High</span>
                    <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#6aa9bc]" /> Medium</span>
                    <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#94a3b8]" /> Low</span>
                  </div>
                </section>
                )}

                {!isFieldVolunteer && (
                  <section aria-labelledby="queue-heading" className={`${panelClass} flex flex-col overflow-hidden`}>
                    <div className="ha-bb flex items-center justify-between gap-3 px-6 py-4">
                      <h2 id="queue-heading" className="tx-head text-[15px] font-semibold">Priority Queue</h2>
                      <select
                        aria-label="Sort priority queue"
                        value={priorityQueueSort}
                        onChange={(event) => setPriorityQueueSort(event.target.value as PriorityQueueSort)}
                        className="btn-ghost max-w-[190px] rounded-lg px-2.5 py-1.5 text-[11px] font-medium outline-none"
                      >
                        <option value="priority">Priority Score (High → Low)</option>
                        <option value="latest">Latest First</option>
                        <option value="oldest">Oldest First</option>
                        <option value="severity">Severity (Critical → Low)</option>
                      </select>
                    </div>
                    <ul className="flex-1 ha-divide overflow-y-auto">
                      {priorityQueue.map((request) => {
                        const isSelected = request.id === selectedRequestId;
                        return (
                          <li key={request.id}>
                            <button
                              type="button"
                              onClick={() => focusRequest(request)}
                              aria-pressed={isSelected}
                              className={`ha-row flex w-full items-center gap-4 px-6 py-4 text-left transition-colors ${
                                isSelected ? 'bg-[var(--surface-2)]' : ''
                              }`}
                            >
                              <span
                                className="h-10 w-1.5 flex-shrink-0 rounded-full"
                                style={{ backgroundColor: severityColors[getNumericSeverity(request.severity)] ?? severityColors[0] }}
                                aria-hidden="true"
                              ></span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium tx-head">{request.title}</span>
                                <span className="mt-1 block font-mono text-[10px] uppercase tracking-wider tx-muted">
                                  {formatRequestId(request.id)} · {request.crisisType}
                                </span>
                                {request.createdAt && (
                                  <span
                                    title={`Submitted ${formatLocalTimestamp(request.createdAt)}`}
                                    className="mt-1 flex items-center gap-1 text-[10px] tx-muted"
                                  >
                                    <svg className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6l4 2m6-2a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z"/>
                                    </svg>
                                    <span>{formatRelativeTimestamp(request.createdAt)} · {formatLocalTimestamp(request.createdAt)}</span>
                                  </span>
                                )}
                                <span className="mt-1 flex flex-wrap gap-1">
                                  {request.isEscalated && <span title={request.escalationReason ?? 'Escalated case'} className="ha-pill pill-red inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[9px] font-bold">ESCALATED</span>}
                                  {request.createdAt && isUnresolvedCase(request) && Date.now() - new Date(request.createdAt).getTime() > OVERDUE_THRESHOLD_MS && <span className="ha-pill pill-amber inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[9px] font-bold">OVERDUE</span>}
                                  {request.mergedIntoRequestId && <span title={`Target request ID: ${request.mergedIntoRequestId}`} className="ha-pill pill-violet inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[9px] font-bold">MERGED</span>}
                                </span>
                                <span className="mt-1 block font-mono text-[10px] font-semibold tx-head">
                                  Score: {request.priorityScore ?? 0}/100
                                </span>
                              </span>
                              <span className="flex flex-col items-end gap-1">
                                <SeverityBadge severity={request.severity} />
                                {pendingAiLogByRequest.has(request.id) && (
                                  <span className="ha-pill pill-amber rounded-full px-2 py-0.5 text-[9px] font-semibold">
                                    AI Suggested Pending Review
                                  </span>
                                )}
                                {request.isSuspicious && (
                                  <span title={request.anomalyReason ?? 'Coordinator review required'} className="ha-pill pill-red rounded-full px-2 py-0.5 text-[9px] font-semibold">
                                    Suspicious / Review Required
                                  </span>
                                )}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                      {priorityQueue.length === 0 && <li className="px-6 py-8 text-center text-sm tx-faint">No requests in queue.</li>}
                    </ul>
                  </section>
                )}
              </div>
            )}

            {!isLoading && !errorMessage && (
              <section id="requests-table" aria-labelledby="table-heading" className={`${panelClass} overflow-hidden`}>
                <div className="flex flex-wrap items-center justify-between gap-4 ha-bb px-6 py-4">
                  <div className="flex items-center gap-5">
                    <h2 id="table-heading" className="tx-head text-[15px] font-semibold">
                      {isFieldVolunteer
                        ? taskTab === 'assignments'
                          ? 'My Assignments'
                          : taskTab === 'available' ? 'Available Tasks' : 'Completed History'
                        : 'Recent logs'}
                    </h2>
                    
                    {isFieldVolunteer ? (
                      <div role="tablist" aria-label="Task views" className="flex gap-1 rounded-full bg-[var(--tab-track)] p-1">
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
                              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                                isActive ? 'bg-[var(--primary)] text-white shadow-sm' : 'tx-body hover:tx-head'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                      {isCoordinator && (
                        <div role="group" aria-label="Case quick filters" className="flex flex-wrap gap-1 rounded-full bg-[var(--tab-track)] p-1">
                          {(['all', 'open', 'overdue', 'escalated', 'unresolved'] as CaseQuickFilter[]).map((filter) => (
                            <button
                              key={filter}
                              type="button"
                              onClick={() => setCaseFilter(filter)}
                              className={`rounded-full px-2.5 py-1.5 text-xs font-medium ${
                                caseFilter === filter ? 'bg-[var(--primary)] text-white' : 'tx-body'
                              }`}
                            >
                              {filter[0].toUpperCase() + filter.slice(1)}
                            </button>
                          ))}
                        </div>
                      )}
                      <label className="text-xs tx-muted">
                        <span className="mr-2">Sort</span>
                        <select
                          value={recentLogSort}
                          onChange={(event) => setRecentLogSort(event.target.value as RecentLogSort)}
                          className="btn-ghost rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none"
                        >
                          <option value="default">Default</option>
                          <option value="latest">Latest First</option>
                          <option value="oldest">Oldest First</option>
                          <option value="priority">Highest Priority</option>
                          <option value="severity">Severity</option>
                        </select>
                      </label>
                      <div role="group" aria-label="Filter by severity" className="flex flex-wrap gap-1 rounded-full bg-[var(--tab-track)] p-1">
                        {(['all', 3, 2, 1, 0] as SeverityFilter[]).map((filter) => {
                          const isActive = severityFilter === filter;
                          return (
                            <button
                              key={filter}
                              type="button"
                              onClick={() => setSeverityFilter(filter)}
                              aria-pressed={isActive}
                              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                                isActive ? 'bg-[var(--primary)] text-white shadow-sm' : 'tx-body hover:tx-head'
                              }`}
                            >
                              {filter === 'all' ? 'All' : severityLabels[filter]}
                            </button>
                          );
                        })}
                      </div>
                      </div>
                    )}
                  </div>
                </div>
                <div className="ops-scroll overflow-x-auto">
                  {isFieldVolunteer && taskTab === 'completed' ? (
                    <div className="space-y-5 p-6">
                      {isLoadingVolunteerActivity && (
                        <p role="status" className="text-sm tx-muted">Loading completed task history...</p>
                      )}
                      {volunteerActivityError && (
                        <p role="alert" className="text-sm text-red-500">{volunteerActivityError}</p>
                      )}
                      {!volunteerProfile && !isLoadingVolunteerActivity && (
                        <p className="text-sm tx-muted">Loading volunteer profile...</p>
                      )}
                      {volunteerActivity && (
                        <>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <article className="ha-card rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
                              <p className="text-xs font-medium uppercase tracking-wide tx-muted">Missions completed</p>
                              <p className="mt-2 text-2xl font-semibold tx-head">
                                {volunteerActivity.totalMissionsCompleted}
                              </p>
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
                              No completed missions yet.
                            </p>
                          ) : (
                            <ol className="space-y-3">
                              {volunteerActivity.completedMissions.map((mission) => (
                                <li key={mission.id} className="ha-card rounded-xl border border-[var(--line)] p-4">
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
                  <table className="w-full text-left text-sm">
                    <thead className="ha-bb ha-thead">
                      <tr>
                        <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Request</th>
                        <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Submitted</th>
                        <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Severity</th>
                        <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Priority</th>
                        <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Location</th>
                        <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Contact</th>
                        <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">
                          {isFieldVolunteer ? 'Status' : 'Status / Override'}
                        </th>
                        {isFieldVolunteer && (
                          <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Actions</th>
                        )}
                        {isCoordinator && (
                          <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Lifecycle actions</th>
                        )}
                        {isCoordinator && (
                          <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Dispatch</th>
                        )}
                        {isCoordinator && (
                          <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Recommendations</th>
                        )}
                        <th scope="col" className="px-6 py-3 text-xs font-medium tx-muted">Timeline</th>
                      </tr>
                    </thead>
                    <tbody className="ha-divide">
                      {displayedRequests.map((request) => {
                        const isSelected = request.id === selectedRequestId;
                        const aiDecision = latestAiDecisionByRequest.get(request.id);
                        const pendingAiLog = pendingAiLogByRequest.get(request.id);
                        const requestStatus = normalizeRequestStatus(request.status);
                        const requestRouteKey = assignedRouteKey(request.id);
                        const assignedVolunteer = volunteers.find((volunteer) =>
                          volunteer.userId?.toLowerCase() === request.volunteerId?.toLowerCase());
                        const isResolved = requestStatus === 'RESOLVED';
                        const isClosed = requestStatus === 'CLOSED';
                        const isUpdatingStatus = Boolean(updatingStatusByRequest[request.id]);
                        const isPendingAcceptance = request.assignmentStatus === 'PendingAcceptance';
                        const isTaskAccepted = request.assignmentStatus === 'Accepted' ||
                          requestStatus === 'ACKNOWLEDGED' ||
                          requestStatus === 'EN ROUTE';
                        const evidenceUrl = request.evidenceFileUrl
                          ? resolveEvidenceUrl(request.evidenceFileUrl)
                          : null;
                        return (
                          <tr
                            key={request.id}
                            className={`ha-row transition-colors ${isSelected ? 'bg-[var(--surface-2)]' : ''}`}
                          >
                            <td className="px-6 py-4">
                              <button
                                type="button"
                                onClick={() => focusRequest(request)}
                                className="group text-left"
                              >
                                <span className="block text-sm font-medium tx-head group-hover:text-[var(--primary)] transition-colors">{request.title}</span>
                                <span className="mt-1 block font-mono text-[10px] uppercase tracking-wider tx-muted">
                                  {formatRequestId(request.id)} · {request.crisisType}
                                </span>
                                {isCoordinator && (
                                  <span className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                                    {aiDecision ? (
                                      <>
                                        <span className="tx-muted">
                                          AI: {aiDecision.aiRecommendation}
                                          {' · '}
                                          {Math.round(aiDecision.confidenceScore * 100)}%
                                        </span>
                                        <span
                                          className={`ha-pill ${
                                            aiDecision.humanOverrideApplied ? 'pill-amber' : 'pill-green'
                                          } inline-flex items-center rounded-full px-2 py-0.5 font-medium`}
                                        >
                                          {aiDecision.humanOverrideApplied ? 'Human Overridden' : 'AI Classified'}
                                        </span>
                                      </>
                                    ) : (
                                      <span className="tx-faint">No AI decision logged</span>
                                    )}
                                  </span>
                                )}
                              </button>
                              {isCoordinator && request.evidenceFileUrl && (
                                <a
                                  href={evidenceUrl ?? undefined}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-[var(--primary)] transition-colors hover:underline"
                                >
                                  {request.evidenceContentType?.startsWith('image/') && (
                                    <img
                                      src={evidenceUrl ?? undefined}
                                      alt=""
                                      className="h-10 w-10 rounded-md border border-[var(--border)] object-cover"
                                    />
                                  )}
                                  <span>View Evidence{request.evidenceFileName ? `: ${request.evidenceFileName}` : ''}</span>
                                </a>
                              )}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap">
                              {request.createdAt ? (
                                <span
                                  title={`Submitted ${formatLocalTimestamp(request.createdAt)} (${parseUtcTimestamp(request.createdAt)?.toISOString() ?? 'Invalid timestamp'})`}
                                  className="block"
                                >
                                  <span className="block text-xs font-medium tx-head">
                                    {formatRelativeTimestamp(request.createdAt)}
                                  </span>
                                  <span className="mt-1 block text-[10px] tx-muted">
                                    {formatLocalTimestamp(request.createdAt)}
                                  </span>
                                </span>
                              ) : (
                                <span className="text-[10px] tx-faint">Unknown</span>
                              )}
                            </td>
                            <td className="px-6 py-4">
                              <SeverityBadge severity={request.severity} />
                              <AiRationalePopover
                                recommendation={aiDecision?.aiRecommendation ?? request.aiRecommendation}
                                confidence={aiDecision?.confidenceScore ?? request.aiConfidence ?? request.confidence}
                                rationale={request.aiRationale ?? request.rationale}
                              />
                              {isCoordinator && pendingAiLog && (
                                <AiDecisionReviewControl
                                  auditLog={pendingAiLog}
                                  onReviewed={handleAiDecisionReviewed}
                                />
                              )}
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex flex-col items-start gap-1.5">
                                <span className="font-mono text-xs font-semibold tx-head">Score: {request.priorityScore ?? 0}/100</span>
                                {request.isSuspicious && (
                                  <span
                                    title={request.anomalyReason ?? 'Coordinator review required'}
                                    className="ha-pill pill-red rounded-full px-2.5 py-1 text-[11px] font-semibold"
                                  >
                                    Suspicious / Review Required
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-6 py-4 font-mono text-xs tx-muted">
                              {formatCoordinates(getRequestPosition(request))}
                            </td>
                            <td className="whitespace-nowrap px-6 py-4 tx-body text-xs font-medium">
                              {request.contactNumber ? (
                                <a href={`tel:${request.contactNumber}`} className="hover:text-[var(--primary)] transition-colors">
                                  {request.contactNumber}
                                </a>
                              ) : (
                                <span className="tx-faint">Not provided</span>
                              )}
                            </td>
                            <td className="px-6 py-4">
                              {isFieldVolunteer ? (
                                <div className="flex flex-col items-start gap-2">
                                  <RequestStatusBadge status={request.status} />
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {request.isEscalated && (
                                      <span
                                        title={request.escalationReason ?? 'Escalated case'}
                                        className="ha-pill pill-red inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold"
                                      >
                                        ESCALATED
                                      </span>
                                    )}
                                    {request.createdAt &&
                                      isUnresolvedCase(request) &&
                                      Date.now() - new Date(request.createdAt).getTime() > OVERDUE_THRESHOLD_MS && (
                                        <span className="ha-pill pill-amber inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold">
                                          OVERDUE
                                        </span>
                                      )}
                                    {request.mergedIntoRequestId && (
                                      <span
                                        title={`Target request ID: ${request.mergedIntoRequestId}`}
                                        className="ha-pill pill-violet inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold"
                                      >
                                        MERGED
                                      </span>
                                    )}
                                  </div>
                                  {isPendingAcceptance && (
                                    <span className="ha-pill pill-amber rounded-full px-2.5 py-1 text-[11px] font-medium">
                                      Awaiting your response
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedMission(request);
                                      setIsOpen(true);
                                    }}
                                    className="ha-link rounded-lg px-2.5 py-1.5 text-xs font-medium"
                                  >
                                    Details
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <label className="sr-only" htmlFor={`severity-${request.id}`}>Override severity for {request.title}</label>
                                  <div className="flex flex-col items-start gap-2">
                                    <RequestStatusBadge status={request.status} />
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {request.isEscalated && (
                                        <span
                                          title={request.escalationReason ?? 'Escalated case'}
                                          className="ha-pill pill-red inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold"
                                        >
                                          ESCALATED
                                        </span>
                                      )}
                                      {request.createdAt &&
                                        isUnresolvedCase(request) &&
                                        Date.now() - new Date(request.createdAt).getTime() > OVERDUE_THRESHOLD_MS && (
                                          <span className="ha-pill pill-amber inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold">
                                            OVERDUE
                                          </span>
                                        )}
                                      {request.mergedIntoRequestId && (
                                        <span
                                          title={`Target request ID: ${request.mergedIntoRequestId}`}
                                          className="ha-pill pill-violet inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold"
                                        >
                                          MERGED
                                        </span>
                                      )}
                                    </div>
                                    <select
                                      id={`severity-${request.id}`}
                                      value={severityLabels[getNumericSeverity(request.severity)] ?? ''}
                                      disabled={isClosed}
                                      onChange={(event) => void handleOverrideSeverity(request.id, event.target.value)}
                                      className="btn-ghost rounded-lg px-3 py-1.5 text-xs font-medium outline-none focus:border-[var(--primary)]"
                                    >
                                      {Object.keys(severityValues).map((severity) => <option key={severity} value={severity}>{severity}</option>)}
                                    </select>
                                  </div>
                                </>
                              )}
                            </td>
                            {isFieldVolunteer && (
                              <td className="px-6 py-4">
                                <div className="flex flex-wrap gap-2">
                                  {isPendingAcceptance && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isUpdatingStatus}
                                        onClick={() => void handleAcceptTask(request.id)}
                                        className="rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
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
                                        className="btn-red rounded-lg px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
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
                                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                                          requestStatus === 'EN ROUTE'
                                            ? 'bg-[var(--primary)] text-white shadow-sm'
                                            : 'btn-ghost'
                                        }`}
                                      >
                                        En Route
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isUpdatingStatus}
                                        onClick={() => openCompletionForm(request.id)}
                                        className="btn-green rounded-lg px-3 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40"
                                      >
                                        Resolve
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            )}
                            {isCoordinator && (
                              <td className="px-6 py-4" aria-busy={isUpdatingStatus}>
                                {!isClosed && (
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() => { setCaseActionError(null); setEscalationReason(request.escalationReason ?? ''); setEscalateRequest(request); }}
                                      className="rounded-lg border border-red-300 px-2.5 py-1.5 text-xs font-medium text-red-600"
                                    >
                                      Escalate
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => { setCaseActionError(null); setMergeTargetId(''); setMergeRequest(request); }}
                                      className="rounded-lg border border-violet-300 px-2.5 py-1.5 text-xs font-medium text-violet-600"
                                    >
                                      Merge Case
                                    </button>
                                    {!isResolved && (
                                      <button
                                        type="button"
                                        disabled={isUpdatingStatus}
                                        onClick={() => openCompletionForm(request.id)}
                                        className="rounded-lg bg-[var(--tile-green-fg)] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                                      >
                                        {isUpdatingStatus ? 'Updating...' : 'Resolve'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={isUpdatingStatus}
                                      onClick={() => void handleStatusChange(request.id, 'Closed')}
                                      className="btn-red rounded-lg px-3 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                      {isUpdatingStatus ? 'Updating...' : 'Close'}
                                    </button>
                                  </div>
                                )}
                              </td>
                            )}
                            {isCoordinator && (
                              <td className="px-6 py-4">
                                {request.volunteerId || normalizeRequestStatus(request.status) === 'ASSIGNED' ? (
                                  <div className="flex flex-col items-start gap-2">
                                    <span className="ha-pill pill-green inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium">
                                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                      Assigned
                                    </span>
                                    {request.volunteerId && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={isCalculatingRoute || !assignedVolunteer}
                                          onClick={() => void calculateVolunteerRoute(request)}
                                          className="rounded-lg border border-[var(--primary)] px-3 py-1.5 text-xs font-medium text-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-50"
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
                                          <p role="alert" className="max-w-40 text-[10px] text-red-500">
                                            {routeErrorsByTarget[requestRouteKey]}
                                          </p>
                                        )}
                                      </>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-2">
                                    <label className="sr-only" htmlFor={`volunteer-${request.id}`}>
                                      Select volunteer for {request.title}
                                    </label>
                                    <select
                                      id={`volunteer-${request.id}`}
                                      value={selectedVolunteerIds[request.id] ?? ''}
                                      disabled={isClosed || isUpdatingStatus}
                                      onChange={(event) =>
                                        setSelectedVolunteerIds((currentSelections) => ({
                                          ...currentSelections,
                                          [request.id]: event.target.value,
                                        }))
                                      }
                                      className="btn-ghost max-w-40 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none focus:border-[var(--primary)]"
                                    >
                                      <option value="">Select volunteer</option>
                                      {availableVolunteers.map((volunteer) => (
                                        <option key={volunteer.id} value={volunteer.userId ?? ''}>
                                          {volunteer.fullName}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={isClosed || isUpdatingStatus || !selectedVolunteerIds[request.id]}
                                      onClick={() => void handleDispatch(request.id, selectedVolunteerIds[request.id] ?? '')}
                                      className="rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                      Dispatch
                                    </button>
                                  </div>
                                )}
                              </td>
                            )}
                            {isCoordinator && (
                              <td className="px-6 py-4">
                                <button
                                  type="button"
                                  onClick={() => setResourceMatchRequestId(request.id)}
                                  className="rounded-lg border border-[var(--primary)] px-3 py-1.5 text-xs font-medium text-[var(--primary)] transition-colors hover:bg-[var(--surface-2)]"
                                >
                                  Smart Match
                                </button>
                              </td>
                            )}
                            <td className="whitespace-nowrap px-6 py-4">
                              <button
                                type="button"
                                onClick={() => setTimelineRequest({ id: request.id, title: request.title })}
                                className="rounded-lg border border-[var(--primary)] px-3 py-1.5 text-xs font-medium text-[var(--primary)] transition-colors hover:bg-[var(--surface-2)]"
                              >
                                View Timeline
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {displayedRequests.length === 0 && (
                    <p className="px-6 py-10 text-center text-sm tx-faint">
                      {requests.length === 0
                        ? 'No assistance requests found.'
                        : isFieldVolunteer && taskTab === 'available'
                          ? 'No available tasks match this severity.'
                          : isFieldVolunteer
                            ? 'No assignments match this severity.'
                            : 'No requests match this severity.'}
                    </p>
                  )}
                    </>
                  )}
                </div>
              </section>
            )}

            {isCoordinator && escalateRequest && (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm">
                <div role="dialog" aria-modal="true" className={`${panelClass} w-full max-w-md space-y-4 p-6 shadow-2xl`}>
                  <h2 className="text-lg font-semibold tx-head">Escalate Case</h2>
                  <p className="text-sm tx-muted">{escalateRequest.title}</p>
                  <textarea
                    value={escalationReason}
                    onChange={(event) => setEscalationReason(event.target.value)}
                    placeholder="Reason for escalation"
                    className="min-h-24 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] p-3 text-sm tx-head"
                  />
                  {caseActionError && <p className="text-xs text-red-500">{caseActionError}</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEscalateRequest(null)} className="btn-ghost rounded-lg px-4 py-2 text-xs">Cancel</button>
                    <button type="button" onClick={() => void handleEscalateCase()} className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white">Confirm Escalation</button>
                  </div>
                </div>
              </div>
            )}

            {isCoordinator && mergeRequest && (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm">
                <div role="dialog" aria-modal="true" className={`${panelClass} w-full max-w-md space-y-4 p-6 shadow-2xl`}>
                  <h2 className="text-lg font-semibold tx-head">Merge Case</h2>
                  <p className="text-sm tx-muted">Merge <strong>{mergeRequest.title}</strong> into an active request.</p>
                  <select
                    value={mergeTargetId}
                    onChange={(event) => setMergeTargetId(event.target.value)}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] p-2.5 text-sm tx-head"
                  >
                    <option value="">Select active target request</option>
                    {requests.filter((request) =>
                      request.id !== mergeRequest.id &&
                      !['RESOLVED', 'CLOSED'].includes(normalizeRequestStatus(request.status)))
                      .map((request) => (
                        <option key={request.id} value={request.id}>#{formatRequestId(request.id)} - {request.title}</option>
                      ))}
                  </select>
                  {caseActionError && <p className="text-xs text-red-500">{caseActionError}</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setMergeRequest(null)} className="btn-ghost rounded-lg px-4 py-2 text-xs">Cancel</button>
                    <button type="button" onClick={() => void handleMergeCase()} className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-bold text-white">Merge Case</button>
                  </div>
                </div>
              </div>
            )}
            
            {isFieldVolunteer && isOpen && selectedMission && (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm">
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
                      className="rounded-lg p-1.5 tx-muted transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--tx-head)]"
                      aria-label="Close mission details"
                    >
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                  <dl className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2">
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
                  <div className="mt-6">
                    <label htmlFor="mission-notes" className="text-xs font-medium uppercase tracking-wider tx-muted">Mission Notes</label>
                    <textarea
                      id="mission-notes"
                      readOnly
                      value={selectedMission.description || 'No emergency context provided.'}
                      rows={4}
                      className="mt-2 w-full resize-none rounded-xl border border-[var(--line-btn)] bg-[var(--surface)] p-3 text-sm leading-relaxed tx-body outline-none focus:border-[var(--primary)]"
                    />
                  </div>
                  <div className="mt-6 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        setSelectedMission(null);
                      }}
                      className="btn-ghost rounded-lg px-4 py-2 text-xs font-medium"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            )}

            {isCoordinator && resourceMatchRequestId && (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm sm:p-6">
                <section
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="resource-match-heading"
                  className={`${panelClass} max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6 shadow-2xl`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wider tx-muted">Smart Match</p>
                      <h2 id="resource-match-heading" className="mt-1 text-lg font-semibold tx-head">
                        {requests.find((request) => request.id === resourceMatchRequestId)?.title ?? 'Resource recommendations'}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setResourceMatchRequestId(null)}
                      className="rounded-lg p-1.5 tx-muted transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--tx-head)]"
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
                    <p className="py-12 text-center text-sm text-red-500" role="alert">{resourceMatchError}</p>
                  ) : resourceMatchResult ? (
                    <>
                    <div className="mt-6 grid gap-6 lg:grid-cols-2">
                      <section aria-labelledby="recommended-volunteers-heading">
                        <h3 id="recommended-volunteers-heading" className="text-sm font-semibold tx-head">
                          Recommended volunteers
                        </h3>
                        {resourceMatchResult.recommendedVolunteers.length === 0 ? (
                          <p className="mt-4 rounded-xl border border-[var(--line)] p-4 text-sm tx-faint">
                            No volunteer recommendations available.
                          </p>
                        ) : (
                          <ol className="mt-3 space-y-3">
                            {resourceMatchResult.recommendedVolunteers.map((volunteer, index) => {
                              const routeKey = recommendedVolunteerRouteKey(resourceMatchResult.assistanceRequestId, volunteer.id);
                              const volunteerLocation = volunteers.find((candidate) => candidate.id === volunteer.id);
                              const route = routeResultsByTarget[routeKey];
                              return (
                              <li key={volunteer.id} className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
                                <div className="flex items-start justify-between gap-3">
                                  <div>
                                    <p className="text-sm font-medium tx-head">
                                      <span className="mr-2 font-mono text-xs tx-muted">{index + 1}.</span>
                                      {volunteer.fullName}
                                    </p>
                                    <p className="mt-1 text-xs tx-body">{volunteer.skills || 'Skills not listed'}</p>
                                  </div>
                                  <span className="shrink-0 rounded-full bg-[var(--surface)] px-2.5 py-1 text-xs font-medium tx-muted">
                                    {typeof (volunteer.distanceKm ?? volunteer.distance) === 'number'
                                      ? `${(volunteer.distanceKm ?? volunteer.distance)?.toFixed(1)} km`
                                      : 'Distance unavailable'}
                                  </span>
                                </div>
                                <p className="mt-3 text-xs leading-relaxed tx-muted">{volunteer.matchReason}</p>
                                {volunteer.constraintBreakdown && (
                                  <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                                    <span className="rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
                                      Skill: {volunteer.constraintBreakdown.skillMatch ? 'Match' : 'Secondary'}
                                    </span>
                                    <span className="rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
                                      Workload: {volunteer.constraintBreakdown.workloadAvailable ? 'Available' : 'Busy'}
                                    </span>
                                    <span className="rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
                                      Distance: {volunteer.constraintBreakdown.proximityStatus}
                                    </span>
                                    <span className="rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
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
                                  className="mt-3 rounded-lg border border-[var(--primary)] px-3 py-2 text-xs font-medium text-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {calculatingRouteTarget === routeKey ? 'Calculating...' : 'Calculate Route'}
                                </button>
                                {!volunteerLocation && (
                                  <p className="mt-2 text-[11px] tx-muted">Volunteer location is unavailable.</p>
                                )}
                                {route && <RouteSummary route={route} />}
                                {routeErrorsByTarget[routeKey] && (
                                  <p role="alert" className="mt-2 text-[11px] text-red-500">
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
                          <p className="mt-4 rounded-xl border border-[var(--line)] p-4 text-sm tx-faint">
                            No inventory recommendations available.
                          </p>
                        ) : (
                          <ul className="mt-3 space-y-3">
                            {resourceMatchResult.recommendedInventoryItems.map((item) => (
                              <li key={item.id} className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
                                <div className="flex items-start justify-between gap-3">
                                  <p className="text-sm font-medium tx-head">{item.name}</p>
                                  <span className="shrink-0 rounded-full bg-[var(--surface)] px-2.5 py-1 text-xs font-medium tx-muted">
                                    Qty: {item.quantity}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs tx-body">{item.location || 'Location unavailable'}</p>
                                <p className="mt-3 text-xs leading-relaxed tx-muted">{item.matchReason}</p>
                                {item.constraintBreakdown && (
                                  <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                                    <span className="rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
                                      Stock: {item.constraintBreakdown.stockAvailable ? 'Available' : 'Short'}
                                    </span>
                                    <span className="rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
                                      Distance: {item.constraintBreakdown.proximityStatus}
                                    </span>
                                    <span className="rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
                                      Threshold: {item.constraintBreakdown.thresholdSafe ? 'Protected' : 'Breached'}
                                    </span>
                                    <span className="rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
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
                      <div className="flex flex-wrap items-end justify-between gap-2">
                        <div>
                          <h3 id="recommended-shelters-heading" className="text-sm font-semibold tx-head">
                            Recommended shelters
                          </h3>
                          <p className="mt-1 text-xs tx-muted">
                            Active shelters with open capacity, ranked by suitability and distance.
                          </p>
                        </div>
                      </div>
                      {resourceMatchResult.recommendedShelters.length === 0 ? (
                        <p className="mt-4 rounded-xl border border-[var(--line)] p-4 text-sm tx-faint">
                          No active shelters with remaining capacity are available.
                        </p>
                      ) : (
                        <ol className="mt-3 grid gap-3 md:grid-cols-2">
                          {resourceMatchResult.recommendedShelters.map((shelter, index) => {
                            const routeKey = recommendedShelterRouteKey(resourceMatchResult.assistanceRequestId, shelter.id);
                            const shelterLocation = mapShelters.find((candidate) => candidate.id === shelter.id);
                            const route = routeResultsByTarget[routeKey];
                            return (
                            <li key={shelter.id} className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4">
                              <div className="flex items-start justify-between gap-3">
                                <div>
                                  <p className="text-sm font-medium tx-head">
                                    <span className="mr-2 font-mono text-xs tx-muted">{index + 1}.</span>
                                    {shelter.name}
                                  </p>
                                  <p className="mt-1 text-xs tx-muted">{shelter.matchReason}</p>
                                </div>
                                <span className="shrink-0 rounded-full bg-[var(--surface)] px-2.5 py-1 text-xs font-medium tx-muted">
                                  {shelter.distanceKm.toFixed(1)} km
                                </span>
                              </div>
                              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                                <span className="rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
                                  Remaining capacity: {shelter.remainingCapacity}
                                </span>
                                <span className="rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
                                  Suitability: {shelter.suitabilityMatchScore.toFixed(0)}%
                                </span>
                                {shelter.matchingNeeds.length > 0 && (
                                  <span className="col-span-2 rounded-lg bg-[var(--surface)] px-2.5 py-2 tx-body">
                                    Matching needs: {shelter.matchingNeeds.join(', ')}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleShelterRecommendation(shelter.id)}
                                disabled={recommendingShelterId !== null || recommendedShelterId === shelter.id}
                                className="mt-3 rounded-lg border border-[var(--primary)] px-3 py-2 text-xs font-medium text-[var(--primary)] transition-colors hover:bg-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-60"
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
                                className="ml-2 mt-3 rounded-lg border border-[var(--primary)] px-3 py-2 text-xs font-medium text-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {calculatingRouteTarget === routeKey ? 'Calculating...' : 'Calculate Route'}
                              </button>
                              {!shelterLocation && (
                                <p className="mt-2 text-[11px] tx-muted">Shelter location is unavailable.</p>
                              )}
                              {route && <RouteSummary route={route} />}
                              {routeErrorsByTarget[routeKey] && (
                                <p role="alert" className="mt-2 text-[11px] text-red-500">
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
                      <section className="mt-6 rounded-2xl border border-amber-500/30 bg-[var(--tile-amber-bg)] p-5" aria-labelledby="alternative-allocation-heading">
                        <div>
                          <p className="text-[10px] font-medium uppercase tracking-wider text-amber-500">Fallback planning</p>
                          <h3 id="alternative-allocation-heading" className="mt-1 text-sm font-semibold tx-head">
                            Alternative Allocation Recommendations
                          </h3>
                        </div>
                        <div className="mt-4 grid gap-3 md:grid-cols-2">
                          {resourceMatchResult.alternatives.map((alternative) => (
                            <article key={`${alternative.type}-${alternative.inventoryItemId ?? alternative.title}`} className="ha-card rounded-xl border border-[var(--line)] p-4">
                              <div className="flex items-start justify-between gap-3">
                                <div>
                                  <p className="text-sm font-semibold tx-head">{alternative.title}</p>
                                  <p className="mt-2 text-xs leading-relaxed tx-muted">{alternative.explanation}</p>
                                </div>
                                {alternative.quantity > 0 && (
                                  <span className="shrink-0 rounded-full bg-[var(--surface)] px-2.5 py-1 text-xs font-medium tx-muted">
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
                                className="mt-4 rounded-lg border border-[var(--primary)] px-3 py-2 text-xs font-medium text-[var(--primary)] transition-colors hover:bg-[var(--surface-2)]"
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
                  <div className="mt-6 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setResourceMatchRequestId(null)}
                      className="btn-ghost rounded-lg px-4 py-2 text-xs font-medium"
                    >
                      Close
                    </button>
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      </main>
      {declineRequestId && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="decline-task-heading"
            onSubmit={(event) => void submitDecline(event)}
            className={`${panelClass} w-full max-w-lg p-6 shadow-2xl`}
          >
            <h2 id="decline-task-heading" className="text-lg font-semibold tx-head">Decline task</h2>
            <p className="mt-1 text-sm tx-muted">Provide a reason so the coordinator can reassign this task.</p>
            <label htmlFor="decline-reason" className="mt-5 block text-xs font-medium tx-muted">
              Reason
            </label>
            <textarea
              id="decline-reason"
              value={declineReason}
              onChange={(event) => setDeclineReason(event.target.value)}
              required
              maxLength={500}
              rows={4}
              className="ha-card mt-2 w-full resize-y rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-3 text-sm tx-head outline-none focus:border-[var(--primary)]"
            />
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeclineRequestId(null)}
                className="btn-ghost rounded-lg px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!declineReason.trim() || Boolean(updatingStatusByRequest[declineRequestId])}
                className="btn-red rounded-lg px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {updatingStatusByRequest[declineRequestId] ? 'Declining...' : 'Confirm Decline'}
              </button>
            </div>
          </form>
        </div>
      )}
      {completionRequestId && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="completion-details-heading"
            onSubmit={(event) => void submitCompletion(event)}
            className={`${panelClass} w-full max-w-lg p-6 shadow-2xl`}
          >
            <h2 id="completion-details-heading" className="text-lg font-semibold tx-head">Complete task</h2>
            <p className="mt-1 text-sm tx-muted">Record notes and the time spent on this mission.</p>
            <label htmlFor="completion-notes" className="mt-5 block text-xs font-medium tx-muted">
              Completion notes (optional)
            </label>
            <textarea
              id="completion-notes"
              value={completionNotesDraft}
              onChange={(event) => setCompletionNotesDraft(event.target.value)}
              maxLength={2000}
              rows={4}
              className="ha-card mt-2 w-full resize-y rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-3 text-sm tx-head outline-none focus:border-[var(--primary)]"
            />
            <label htmlFor="hours-logged" className="mt-4 block text-xs font-medium tx-muted">
              Hours spent (optional)
            </label>
            <input
              id="hours-logged"
              type="number"
              min="0"
              step="0.25"
              value={hoursLoggedDraft}
              onChange={(event) => setHoursLoggedDraft(event.target.value)}
              className="ha-card mt-2 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-sm tx-head outline-none focus:border-[var(--primary)]"
            />
            {completionFormError && (
              <p role="alert" className="mt-3 text-sm text-red-500">{completionFormError}</p>
            )}
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setCompletionRequestId(null)}
                className="btn-ghost rounded-lg px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(updatingStatusByRequest[completionRequestId])}
                className="btn-green rounded-lg px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {updatingStatusByRequest[completionRequestId] ? 'Saving...' : 'Mark Resolved'}
              </button>
            </div>
          </form>
        </div>
      )}
      {notification && (
        <div
          role={notification.type === 'error' ? 'alert' : 'status'}
          aria-live={notification.type === 'error' ? 'assertive' : 'polite'}
          className={`ha-card fixed bottom-6 right-6 z-[1100] flex items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl ${
            notification.type === 'success'
              ? 'border-emerald-500/40 bg-[var(--tile-green-bg)] tx-head'
              : 'border-red-500/40 bg-[var(--tile-red-bg)] tx-head'
          }`}
        >
          <span>{notification.message}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="rounded p-1 tx-muted transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--tx-head)]"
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
  
  let pillClass = 'pill-green';
  if (numericSeverity === 3) pillClass = 'pill-red';
  else if (numericSeverity === 2) pillClass = 'pill-amber';

  return (
    <span className={`ha-pill ${pillClass} inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true"></span>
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
      className="btn-ghost flex h-8 w-8 items-center justify-center rounded-lg backdrop-blur-sm transition-colors"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}

function DetailRow({ label, value, color, mono }: { label: string; value: string; color?: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[11px] font-medium tx-muted">{label}</dt>
      <dd className={`truncate ${mono ? 'font-mono text-xs' : 'text-sm font-medium'} tx-head`} style={color ? { color } : undefined}>
        {value}
      </dd>
    </div>
  );
}