import React, { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { OpenStreetMapProvider } from 'leaflet-geosearch';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import { I18nProvider, useI18n } from '../context/I18nContext';
import AiSupportDrawer from './AiSupportDrawer';
import '../context/useTheme';

interface AssistanceRequestForm {
  title: string;
  description: string;
  crisisType: string;
  severity: string;
  contactNumber: string;
}

const severityNames: Record<string, string> = {
  '0': 'Low',
  '1': 'Medium',
  '2': 'High',
  '3': 'Critical',
};

interface Shelter {
  id: number;
  name: string;
  location?: string;
  gps?: string;
  latitude: number;
  longitude: number;
  totalCapacity: number;
  currentOccupancy: number;
  contactNumber: string;
}

interface PublicAlert {
  id: string;
  title: string;
  message: string;
  severity: 'Info' | 'Warning' | 'Critical';
  region: string;
  safetyGuidance: string;
  isActive: boolean;
  createdAt: string;
  expiresAt: string | null;
}

interface ServiceCentre {
  id: string;
  name: string;
  centreType: 'MedicalClinic' | 'FoodDistribution' | 'WaterPoint' | 'AccessibilityHub';
  address: string;
  latitude: number;
  longitude: number;
  operatingHours: string;
  contactNumber: string;
  isOpen: boolean;
}

interface PublicAssistanceRequestTracking {
  id: string;
  title: string;
  crisisType: string;
  status: string;
  severity: string;
  createdAt: string | null;
  hasFeedback: boolean;
  assignedVolunteerName?: string | null;
  assignedVolunteerContact?: string | null;
}

const defaultCenter: [number, number] = [6.9271, 79.8612];
const maxEvidenceFileSize = 5 * 1024 * 1024;
const allowedEvidenceExtensions = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
const submittedRequestsStorageKey = 'humanaid_submitted_requests';
const maxSavedRequests = 15;
const triageTags = [
  'Medical Emergency',
  'Trapped',
  'Need Evacuation',
  'No Food/Water',
  'Need Shelter',
  'Transportation',
  'Accessibility Assistance',
];

interface SavedSOSRequest {
  id: string;
  submittedAt: string;
  category: string;
  location?: string;
}

function isSavedSOSRequest(value: unknown): value is SavedSOSRequest {
  if (!value || typeof value !== 'object') return false;
  const request = value as Record<string, unknown>;
  return typeof request.id === 'string'
    && request.id.trim().length > 0
    && typeof request.submittedAt === 'string'
    && Number.isFinite(Date.parse(request.submittedAt))
    && typeof request.category === 'string'
    && request.category.trim().length > 0
    && (request.location === undefined || typeof request.location === 'string');
}

function readSavedSOSRequests(): SavedSOSRequest[] {
  try {
    const stored = window.localStorage.getItem(submittedRequestsStorageKey);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];

    const seen = new Set<string>();
    return parsed.filter((item): item is SavedSOSRequest => {
      if (!isSavedSOSRequest(item) || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }).slice(0, maxSavedRequests);
  } catch {
    return [];
  }
}

function writeSavedSOSRequests(requests: SavedSOSRequest[]) {
  try {
    window.localStorage.setItem(submittedRequestsStorageKey, JSON.stringify(requests));
  } catch (error) {
    console.error('Failed to save submitted SOS requests to localStorage:', error);
  }
}

function saveSubmittedSOSRequest(
  requestId: string,
  category: string,
  location: string,
  currentRequests: SavedSOSRequest[],
): SavedSOSRequest[] {
  if (!requestId.trim() || !category.trim()) return currentRequests;

  const savedRequest: SavedSOSRequest = {
    id: requestId,
    submittedAt: new Date().toISOString(),
    category,
    ...(location ? { location } : {}),
  };
  const seen = new Set<string>();
  const updatedRequests = [savedRequest, ...currentRequests, ...readSavedSOSRequests()]
    .filter((request) => {
      if (seen.has(request.id)) return false;
      seen.add(request.id);
      return true;
    })
    .slice(0, maxSavedRequests);
  writeSavedSOSRequests(updatedRequests);
  return updatedRequests;
}

const requestStatusSteps = [
  { value: 'Pending', label: 'Pending' },
  { value: 'Assigned', label: 'Assigned' },
  { value: 'Acknowledged', label: 'Acknowledged' },
  { value: 'EnRoute', label: 'En route' },
  { value: 'Resolved', label: 'Resolved' },
  { value: 'Closed', label: 'Closed' },
];
const forgivingMarkerIcon = L.divIcon({
  className: 'bg-transparent border-0',
  html: '<div class="p-4"><div class="h-6 w-6 rounded-full border-2 border-white bg-teal-600 shadow-md"></div></div>',
  iconSize: [56, 56],
  iconAnchor: [28, 28],
});

// Fix default Leaflet marker icons in Vite
const iconDefault = L.Icon.Default.prototype as L.Icon.Default & { _getIconUrl?: () => string };
delete iconDefault._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// Clean, high-contrast light zoom controls for both public maps
const cleanMapControlsCss = `
  @media (prefers-reduced-motion: no-preference) {
    html {
      scroll-behavior: smooth;
    }
  }
  .public-crisis-map .leaflet-control-zoom a {
    width: 36px;
    height: 36px;
    line-height: 36px;
    font-size: 18px;
    color: #0f172a !important;
    background-color: #ffffff !important;
    border-color: #cbd5e1 !important;
  }
  .public-crisis-map .leaflet-control-zoom a:hover {
    background-color: #f8fafc !important;
  }
  .public-crisis-map .leaflet-bar {
    border: 1px solid #cbd5e1 !important;
    box-shadow: 0 1px 2px rgb(15 23 42 / 8%) !important;
  }
`;

const LocationMarker = ({
  position,
  setPosition,
}: {
  position: L.LatLng | null;
  setPosition: (latlng: L.LatLng) => void;
}) => {
  useMapEvents({
    click(event) {
      setPosition(event.latlng);
    },
  });

  return position ? (
    <Marker
      position={position}
      icon={forgivingMarkerIcon}
      draggable
      eventHandlers={{
        dragend(event) {
          setPosition(event.target.getLatLng());
        },
      }}
    />
  ) : null;
};

const MapController = ({
  onMapReady,
  flyToTarget,
}: {
  onMapReady: (map: L.Map) => void;
  flyToTarget: { latlng: L.LatLng; zoom: number } | null;
}) => {
  const map = useMap();

  useEffect(() => {
    onMapReady(map);
  }, [map, onMapReady]);

  useEffect(() => {
    if (flyToTarget) {
      map.flyTo(flyToTarget.latlng, flyToTarget.zoom, { animate: true, duration: 1.2 });
    }
  }, [map, flyToTarget]);

  return null;
};

const CheckIcon = ({ className = 'h-4 w-4' }: { className?: string }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
  </svg>
);

const StepHeader = ({
  number,
  title,
  hint,
  badge,
}: {
  number: number;
  title: string;
  hint: string;
  badge: 'Required' | 'Optional';
}) => (
  <div>
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
        <span className="sr-only">Step {number}: </span>
        {title}
      </h3>
      <span
        className={`text-xs font-semibold ${
          badge === 'Required' ? 'text-teal-700' : 'text-slate-400'
        }`}
      >
        {badge}
      </span>
    </div>
    <p className="mt-1 text-sm text-slate-500">{hint}</p>
  </div>
);

const fieldClasses =
  'w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-500 transition-colors focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20';

const availableShelterPlaces = (shelter: Shelter) =>
  Math.max(0, shelter.totalCapacity - shelter.currentOccupancy);

const locationSearchProvider = new OpenStreetMapProvider();
type LocationSearchResult = Awaited<ReturnType<typeof locationSearchProvider.search>>[number];

function CrisisReportingDashboardContent() {
  const { userRole } = useAuth();
  const { language, setLanguage, t } = useI18n();

  // --- Form & Map State ---
  const [activeStep, setActiveStep] = useState<1 | 2 | 3 | 4>(1);
  const [position, setPosition] = useState<L.LatLng | null>(null);
  const [flyToTarget, setFlyToTarget] = useState<{ latlng: L.LatLng; zoom: number } | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [isLocationFallback, setIsLocationFallback] = useState(false);
  const [locationSearch, setLocationSearch] = useState('');
  const [locationSearchResults, setLocationSearchResults] = useState<LocationSearchResult[]>([]);
  const [isSearchingLocations, setIsSearchingLocations] = useState(false);
  const [isLocationSearchOpen, setIsLocationSearchOpen] = useState(false);
  const [locationSearchError, setLocationSearchError] = useState(false);
  const [selectedTriageTags, setSelectedTriageTags] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmMissingContact, setConfirmMissingContact] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [submittedRequestId, setSubmittedRequestId] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [savedRequests, setSavedRequests] = useState<SavedSOSRequest[]>(readSavedSOSRequests);
  const [showAllRecentRequests, setShowAllRecentRequests] = useState(false);
  const [confirmClearRecentRequests, setConfirmClearRecentRequests] = useState(false);
  const [copiedRecentRequestId, setCopiedRecentRequestId] = useState<string | null>(null);
  const [copyFailedRecentRequestId, setCopyFailedRecentRequestId] = useState<string | null>(null);
  const [trackingId, setTrackingId] = useState('');
  const [trackedRequest, setTrackedRequest] = useState<PublicAssistanceRequestTracking | null>(null);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [isTracking, setIsTracking] = useState(false);
  const [feedbackRating, setFeedbackRating] = useState(0);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const locationFallbackInputRef = useRef<HTMLInputElement>(null);
  const locationSearchContainerRef = useRef<HTMLDivElement>(null);
  const locationSearchDebounceRef = useRef<number | null>(null);
  const locationSearchRequestIdRef = useRef(0);
  const locationSearchAbortRef = useRef<AbortController | null>(null);
  const locationSearchSelectionRef = useRef<string | null>(null);
  const evidenceInputRef = useRef<HTMLInputElement>(null);
  const [selectedEvidence, setSelectedEvidence] = useState<File | null>(null);
  const [evidencePreviewUrl, setEvidencePreviewUrl] = useState<string | null>(null);

  const performLocationSearch = useCallback(async (query: string) => {
    const normalizedQuery = query.trim();
    if (normalizedQuery.length < 3) {
      return;
    }

    locationSearchAbortRef.current?.abort();
    const controller = new AbortController();
    locationSearchAbortRef.current = controller;
    const requestId = ++locationSearchRequestIdRef.current;
    setIsLocationSearchOpen(true);
    setIsSearchingLocations(true);
    setLocationSearchError(false);

    try {
      const results = await locationSearchProvider.search({
        query: normalizedQuery,
        signal: controller.signal,
      });
      if (requestId === locationSearchRequestIdRef.current) {
        setLocationSearchResults(results);
      }
    } catch (error) {
      if (!controller.signal.aborted && requestId === locationSearchRequestIdRef.current) {
        console.error('Failed to search map locations:', error);
        setLocationSearchResults([]);
        setLocationSearchError(true);
      }
    } finally {
      if (requestId === locationSearchRequestIdRef.current) {
        locationSearchAbortRef.current = null;
        setIsSearchingLocations(false);
      }
    }
  }, []);

  const closeLocationSearch = useCallback(() => {
    if (locationSearchDebounceRef.current !== null) {
      window.clearTimeout(locationSearchDebounceRef.current);
      locationSearchDebounceRef.current = null;
    }
    locationSearchAbortRef.current?.abort();
    locationSearchAbortRef.current = null;
    locationSearchRequestIdRef.current += 1;
    setIsLocationSearchOpen(false);
    setIsSearchingLocations(false);
  }, []);
  const isLocationSearchVisible =
    isLocationSearchOpen &&
    activeStep === 1 &&
    !isLocationFallback &&
    locationSearch.trim().length >= 3;

  const [formData, setFormData] = useState<AssistanceRequestForm>({
    title: '',
    description: '',
    crisisType: 'Flood',
    severity: '0',
    contactNumber: '',
  });

  // --- Shelter & Alerts State ---
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [isLoadingShelters, setIsLoadingShelters] = useState(true);
  const [serviceCentres, setServiceCentres] = useState<ServiceCentre[]>([]);
  const [alerts, setAlerts] = useState<PublicAlert[]>([]);
  const [selectedAlert, setSelectedAlert] = useState<PublicAlert | null>(null);
  const [directoryTab, setDirectoryTab] = useState<'Shelters' | 'Service Centres'>('Shelters');
  const [serviceFilter, setServiceFilter] = useState('All');
  const [openOnly, setOpenOnly] = useState(false);
  const [showPublishAlert, setShowPublishAlert] = useState(false);
  const [publishFeedback, setPublishFeedback] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [isPublishingAlert, setIsPublishingAlert] = useState(false);
  const [alertDraft, setAlertDraft] = useState({
    title: '',
    message: '',
    severity: 'Warning',
    region: '',
    safetyGuidance: '',
    expiresAt: '',
  });

  useEffect(() => {
    if (activeStep === 1 && map) {
      const timer = window.setTimeout(() => {
        map.invalidateSize();
      }, 50);
      return () => window.clearTimeout(timer);
    }
  }, [activeStep, map]);

  useEffect(() => {
    if (locationSearchSelectionRef.current !== null) {
      const selectedLabel = locationSearchSelectionRef.current;
      locationSearchSelectionRef.current = null;
      if (locationSearch === selectedLabel) {
        return;
      }
    }

    const query = locationSearch.trim();
    if (locationSearchDebounceRef.current !== null) {
      window.clearTimeout(locationSearchDebounceRef.current);
      locationSearchDebounceRef.current = null;
    }
    locationSearchAbortRef.current?.abort();
    locationSearchAbortRef.current = null;
    locationSearchRequestIdRef.current += 1;

    if (activeStep !== 1 || isLocationFallback || query.length < 3) {
      return;
    }

    locationSearchDebounceRef.current = window.setTimeout(() => {
      locationSearchDebounceRef.current = null;
      void performLocationSearch(query);
    }, 375);

    return () => {
      if (locationSearchDebounceRef.current !== null) {
        window.clearTimeout(locationSearchDebounceRef.current);
        locationSearchDebounceRef.current = null;
      }
      locationSearchAbortRef.current?.abort();
      locationSearchRequestIdRef.current += 1;
    };
  }, [activeStep, isLocationFallback, locationSearch, performLocationSearch]);

  useEffect(() => {
    if (!isLocationSearchVisible) {
      return;
    }

    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !locationSearchContainerRef.current?.contains(event.target)
      ) {
        closeLocationSearch();
      }
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [closeLocationSearch, isLocationSearchVisible]);

  useEffect(() => {
    if (isLocationFallback) {
      locationFallbackInputRef.current?.focus();
    }
  }, [isLocationFallback]);

  useEffect(() => {
    if (!selectedEvidence || !/\.(jpe?g|png|webp)$/i.test(selectedEvidence.name)) {
      setEvidencePreviewUrl(null);
      return;
    }

    const previewUrl = URL.createObjectURL(selectedEvidence);
    setEvidencePreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [selectedEvidence]);

  useEffect(() => {
    if (userRole !== 'Citizen') {
      return;
    }

    const controller = new AbortController();
    axiosClient
      .get<{ phoneNumber: string }>('/citizen/profile', { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted && response.data.phoneNumber) {
          setFormData((previous) => ({
            ...previous,
            contactNumber: response.data.phoneNumber,
          }));
        }
      })
      .catch((error: unknown) => {
        if (!axios.isCancel(error)) {
          console.error('Failed to load citizen contact information:', error);
        }
      });

    return () => controller.abort();
  }, [userRole]);

  useEffect(() => {
    const fetchShelters = async () => {
      try {
        const response = await axiosClient.get<Shelter[]>('/shelters');
        setShelters(response.data);
      } catch (error) {
        console.error('Failed to fetch public shelters:', error);
      } finally {
        setIsLoadingShelters(false);
      }
    };
    fetchShelters();
  }, []);

  useEffect(() => {
    const fetchLiveDirectory = async () => {
      try {
        const [alertResponse, centreResponse] = await Promise.all([
          axiosClient.get<PublicAlert[]>('/alerts/active'),
          axiosClient.get<ServiceCentre[]>('/servicecentres'),
        ]);
        setAlerts(alertResponse.data);
        setServiceCentres(centreResponse.data);
      } catch (error) {
        console.error('Failed to fetch public alerts or service centres:', error);
      }
    };
    fetchLiveDirectory();
  }, []);

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = event.target;
    if (name === 'contactNumber' && value.trim()) {
      setConfirmMissingContact(false);
    }
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleTriageTag = (tag: string) => {
    setSelectedTriageTags((previous) =>
      previous.includes(tag) ? previous.filter((item) => item !== tag) : [...previous, tag],
    );
  };

  const handleEvidenceChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      return;
    }

    const extension = file.name.split('.').pop()?.toLowerCase();
    if (file.size === 0 || file.size > maxEvidenceFileSize) {
      setSelectedEvidence(null);
      setFeedback({ message: 'Evidence must be a non-empty file no larger than 5 MB.', type: 'error' });
      event.target.value = '';
      return;
    }

    if (!extension || !allowedEvidenceExtensions.includes(extension)) {
      setSelectedEvidence(null);
      setFeedback({ message: 'Choose a JPG, JPEG, PNG, WEBP, or PDF file.', type: 'error' });
      event.target.value = '';
      return;
    }

    setFeedback(null);
    setSelectedEvidence(file);
  };

  const handleRemoveEvidence = () => {
    setSelectedEvidence(null);
    if (evidenceInputRef.current) {
      evidenceInputRef.current.value = '';
    }
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setIsLocationFallback(true);
      setFeedback({
        message: 'Location services are not available in this browser. Please select your location on the map.',
        type: 'error',
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const currentPosition = L.latLng(coords.latitude, coords.longitude);
        setIsLocationFallback(false);
        setPosition(currentPosition);
        setFlyToTarget({ latlng: currentPosition, zoom: 16 });
        setFeedback(null);
      },
      () => {
        setIsLocationFallback(true);
        setFeedback({
          message: 'Unable to access your location. Please allow location access or select a location on the map.',
          type: 'error',
        });
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);

    if (!formData.contactNumber.trim() && !confirmMissingContact) {
      setConfirmMissingContact(true);
      return;
    }

    setConfirmMissingContact(false);

    if (!position) {
      setActiveStep(1);
      setFeedback({
        message: 'Please select a precise location on the map before submitting.',
        type: 'error',
      });
      return;
    }

    setIsSubmitting(true);

    try {
      let evidenceMetadata = {};
      if (selectedEvidence) {
        const uploadForm = new FormData();
        uploadForm.append('file', selectedEvidence);
        const uploadResponse = userRole === 'Citizen'
          ? await axiosClient.post<{ fileUrl: string; fileName: string; contentType: string }>(
            '/assistancerequests/evidence',
            uploadForm,
          )
          : await axios.post<{ fileUrl: string; fileName: string; contentType: string }>(
            'http://localhost:5129/api/assistancerequests/evidence',
            uploadForm,
          );
        evidenceMetadata = {
          evidenceFileUrl: uploadResponse.data.fileUrl,
          evidenceFileName: uploadResponse.data.fileName,
          evidenceContentType: uploadResponse.data.contentType,
        };
      }

      const payload = {
        title: `${formData.crisisType} - Auto Generated`,
        description: [selectedTriageTags.join(', '), formData.description.trim()].filter(Boolean).join('\n\n'),
        crisisType: formData.crisisType,
        severity: severityNames[formData.severity] ?? 'Low',
        latitude: position.lat,
        longitude: position.lng,
        contactNumber: formData.contactNumber.trim() || null,
        status: 'Pending',
        preferredLanguage: language,
        ...evidenceMetadata,
      };

      const response = userRole === 'Citizen'
        ? await axiosClient.post<{ id: string }>('/assistancerequests', payload)
        : await axios.post<{ id: string }>('http://localhost:5129/api/assistancerequests', payload);

      const requestId = response.data.id;
      setSubmittedRequestId(requestId);
      if (typeof requestId === 'string' && requestId.trim()) {
        const savedLocation = locationSearch.trim() || formData.description.trim().slice(0, 100);
        setSavedRequests(
          saveSubmittedSOSRequest(requestId, formData.crisisType, savedLocation, savedRequests),
        );
      }
      setCopyMessage(null);
      setFeedback({
        message: 'Assistance request submitted successfully. Help is on the way.',
        type: 'success',
      });
      setFormData((previous) => ({
        title: '',
        description: '',
        crisisType: 'Flood',
        severity: '0',
        contactNumber: userRole === 'Citizen' ? previous.contactNumber : '',
      }));
      setSelectedTriageTags([]);
      setSelectedEvidence(null);
      if (evidenceInputRef.current) {
        evidenceInputRef.current.value = '';
      }
      setConfirmMissingContact(false);
      setPosition(null);
      setActiveStep(1);
    } catch (error: unknown) {
      const axiosError = error as { response?: { data?: { message?: string } } };
      console.error('Submission failed:', error);
      setFeedback({
        message: axiosError.response?.data?.message || 'Unable to submit the request. Please check your connection and try again.',
        type: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyRequestId = async () => {
    if (!submittedRequestId) return;

    try {
      await navigator.clipboard.writeText(submittedRequestId);
      setCopyMessage('Request ID copied.');
    } catch {
      setCopyMessage('Unable to copy automatically. Please select and copy the ID.');
    }
  };

  const handleTrackRequest = async (
    event?: React.FormEvent<HTMLFormElement>,
    requestIdOverride?: string,
  ) => {
    event?.preventDefault();
    setTrackingError(null);
    setTrackedRequest(null);
    setFeedbackRating(0);
    setFeedbackComment('');
    setFeedbackError(null);

    const requestId = (requestIdOverride ?? trackingId).trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
      setTrackingError('Enter a valid request ID.');
      return;
    }

    setIsTracking(true);
    try {
      const response = await axiosClient.get<PublicAssistanceRequestTracking>(
        `/assistancerequests/${requestId}/track`,
      );
      setTrackedRequest(response.data);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        setTrackingError('No request was found with that ID. Check the ID and try again.');
      } else {
        setTrackingError('Unable to look up this request. Please check your connection and try again.');
      }
    } finally {
      setIsTracking(false);
    }
  };

  const handleCopySavedRequestId = async (requestId: string) => {
    try {
      await navigator.clipboard.writeText(requestId);
      setCopiedRecentRequestId(requestId);
      setCopyFailedRecentRequestId(null);
      window.setTimeout(() => setCopiedRecentRequestId(null), 1500);
    } catch {
      setCopyFailedRecentRequestId(requestId);
      setCopiedRecentRequestId(null);
      window.setTimeout(() => setCopyFailedRecentRequestId(null), 1500);
    }
  };

  const handleTrackSavedRequest = (requestId: string) => {
    setTrackingId(requestId);
    document.getElementById('track-request')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    void handleTrackRequest(undefined, requestId);
  };

  const removeSavedRequest = (requestId: string) => {
    const updatedRequests = savedRequests.filter((request) => request.id !== requestId);
    setSavedRequests(updatedRequests);
    writeSavedSOSRequests(updatedRequests);
  };

  const clearSavedRequests = () => {
    setSavedRequests([]);
    writeSavedSOSRequests([]);
    setConfirmClearRecentRequests(false);
    setShowAllRecentRequests(false);
  };

  const handleSubmitRequestFeedback = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trackedRequest || feedbackRating < 1 || feedbackRating > 5) return;

    setFeedbackError(null);
    setIsSubmittingFeedback(true);
    try {
      await axiosClient.post(`/assistancerequests/${trackedRequest.id}/feedback`, {
        rating: feedbackRating,
        comment: feedbackComment.trim() || null,
      });
      setTrackedRequest((request) => (request ? { ...request, hasFeedback: true } : request));
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 400) {
        setFeedbackError(
          typeof error.response.data === 'string'
            ? error.response.data
            : 'Feedback could not be submitted. Please refresh the request status and try again.',
        );
      } else {
        setFeedbackError('Unable to submit feedback. Please check your connection and try again.');
      }
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  const handlePublishAlert = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPublishFeedback(null);
    setIsPublishingAlert(true);
    try {
      await axiosClient.post('/alerts', {
        title: alertDraft.title.trim(),
        message: alertDraft.message.trim(),
        severity: alertDraft.severity,
        region: alertDraft.region.trim(),
        safetyGuidance: alertDraft.safetyGuidance.trim(),
        expiresAt: alertDraft.expiresAt ? new Date(alertDraft.expiresAt).toISOString() : null,
      });
      setAlertDraft({
        title: '',
        message: '',
        severity: 'Warning',
        region: '',
        safetyGuidance: '',
        expiresAt: '',
      });
      setPublishFeedback({ message: 'Public alert published successfully.', type: 'success' });
      const response = await axiosClient.get<PublicAlert[]>('/alerts/active');
      setAlerts(response.data);
    } catch (error: unknown) {
      const axiosError = error as { response?: { data?: unknown } };
      setPublishFeedback({
        message: typeof axiosError.response?.data === 'string'
          ? axiosError.response.data
          : 'Unable to publish the public alert.',
        type: 'error',
      });
    } finally {
      setIsPublishingAlert(false);
    }
  };

  const getOccupancyBadge = (current: number, total: number) => {
    if (total === 0 || current >= total) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-800">
          <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
          Full
        </span>
      );
    }
    const ratio = current / total;
    if (ratio >= 0.8) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Near capacity
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
        Available
      </span>
    );
  };

  const topAlert = alerts[0] ?? null;

  const wizardSteps: Array<{ step: 1 | 2 | 3 | 4; title: string; subtitle: string; done: boolean }> = [
    { step: 1, title: t('stepWhere'), subtitle: t('required'), done: !!position },
    { step: 2, title: t('stepWhat'), subtitle: selectedTriageTags.length > 0 ? `${selectedTriageTags.length} selected` : t('optional'), done: selectedTriageTags.length > 0 },
    { step: 3, title: t('stepDetails'), subtitle: formData.crisisType, done: !!(formData.description.trim() || selectedEvidence) },
    { step: 4, title: t('stepContact'), subtitle: formData.contactNumber.trim() ? 'Added' : t('optional'), done: !!formData.contactNumber.trim() },
  ];

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased [color-scheme:light]">
      <style>{cleanMapControlsCss}</style>

      {/* Clean Minimal Top Navigation */}
      <header className="sticky top-0 z-50 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-8">
            <a href="#" className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 text-white">
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
              </div>
              Human Aid
            </a>
            <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
              <a href="#report-form" className="transition-colors hover:text-slate-900">{t('getHelp')}</a>
              <a href="#track-request" className="transition-colors hover:text-slate-900">{t('trackRequest')}</a>
              <a href="#safety-alerts" className="transition-colors hover:text-slate-900">Safety Alerts</a>
              <a href="#shelters" className="transition-colors hover:text-slate-900">{t('shelters')}</a>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700 sm:gap-2.5">
            <label className="flex items-center">
              <span className="sr-only">Language</span>
              <select
                value={language}
                onChange={(event) => setLanguage(event.target.value as 'en' | 'si' | 'ta')}
                className="min-h-[36px] w-[72px] cursor-pointer rounded-full border border-slate-300 bg-white px-1.5 py-1 text-[10px] font-semibold text-slate-800 transition-colors hover:bg-slate-50 focus:border-teal-600 focus:outline-none sm:w-auto sm:px-3 sm:text-xs"
              >
                <option value="en">English</option>
                <option value="si">සිංහල</option>
                <option value="ta">தமிழ்</option>
              </select>
            </label>
            <a
              href="/login"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-semibold text-slate-900 transition-colors hover:bg-slate-50 sm:gap-1.5 sm:px-4 sm:text-xs"
            >
              {t('staffSignIn')} <span aria-hidden="true">→</span>
            </a>
          </div>
        </div>
      </header>

      <nav aria-label="Quick navigation" className="sticky top-16 z-40 grid grid-cols-4 border-b border-slate-200 bg-white px-2 py-1 md:hidden">
        <a href="#report-form" className="flex min-h-10 items-center justify-center rounded-lg text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50">SOS</a>
        <a href="#track-request" className="flex min-h-10 items-center justify-center rounded-lg text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50">Track</a>
        <a href="#safety-alerts" className="flex min-h-10 items-center justify-center rounded-lg text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50">Alerts</a>
        <a href="#shelters" className="flex min-h-10 items-center justify-center rounded-lg text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50">Shelters</a>
      </nav>

      {/* FIRST SCREEN: Unified Split Card Workspace */}
      <section id="report-form" className="scroll-mt-28 px-4 py-3 sm:px-6 sm:py-8 lg:px-8 md:scroll-mt-16">
        <div className="mx-auto max-w-6xl">
          <form
            onSubmit={handleSubmit}
            className="grid grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:grid-cols-12"
          >
            {/* LEFT PANEL: Calm Context + Vertical Clickable Step Rail + Hotlines */}
            <aside className="flex flex-col justify-between border-b border-slate-200 bg-gradient-to-b from-slate-50 via-teal-50/40 to-slate-50 p-4 sm:p-7 lg:col-span-5 lg:border-b-0 lg:border-r lg:p-8">
              <div>
                {topAlert && (
                  <button
                    type="button"
                    onClick={() => setSelectedAlert(topAlert)}
                    className="mb-4 inline-flex max-w-full items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1.5 pr-3 text-xs font-medium text-slate-800 transition-colors hover:border-slate-300"
                  >
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        topAlert.severity === 'Critical'
                          ? 'bg-red-600 text-white'
                          : topAlert.severity === 'Warning'
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-teal-600 text-white'
                      }`}
                    >
                      {topAlert.severity}
                    </span>
                    <span className="truncate">{topAlert.title}</span>
                    <span className="text-slate-400" aria-hidden="true">›</span>
                  </button>
                )}

                <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-3xl lg:leading-tight">
                  {t('heroTitle')}{' '}
                  <span className="text-teal-700">{t('heroSubtitle')}</span>
                </h1>
                <h2 className="sr-only">{t('submitHeading')}</h2>
                <p className="mt-1.5 text-xs leading-snug text-slate-600 sm:mt-2 sm:text-sm sm:leading-relaxed">
                  {t('heroDescription')}
                </p>
                <p className="sr-only">
                  {t('submitDescription')} {t('onlyStepRequired')}
                </p>

                {/* Desktop Vertical Stepper Rail */}
                <nav aria-label="Assistance request steps" className="mt-7 hidden space-y-2 lg:block">
                  {wizardSteps.map((item) => {
                    const isCurrent = activeStep === item.step;
                    return (
                      <button
                        key={item.step}
                        type="button"
                        onClick={() => setActiveStep(item.step)}
                        aria-current={isCurrent ? 'step' : undefined}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                          isCurrent
                            ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200'
                            : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                        }`}
                      >
                        <span
                          className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            item.done
                              ? 'bg-emerald-600 text-white'
                              : isCurrent
                                ? 'bg-teal-600 text-white'
                                : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {item.done ? <CheckIcon className="h-3.5 w-3.5" /> : item.step}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{item.title}</span>
                          <span className="block text-xs text-slate-500">{item.subtitle}</span>
                        </span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              {/* Quiet Hotline Anchor (Desktop) */}
              <div className="mt-6 hidden border-t border-slate-200/80 pt-4 text-xs text-slate-600 lg:block">
                <p className="leading-relaxed text-slate-700">{t('emergencyNotice')}</p>
                <p className="mt-1.5 font-semibold text-slate-900">
                  119 Police · 1990 Ambulance · 117 Disaster Mgmt
                </p>
              </div>
            </aside>

            {/* RIGHT PANEL: Pure Interactive Step Workspace */}
            <div className="flex flex-col justify-between bg-white p-4 sm:p-7 lg:col-span-7 lg:p-8">
              <div>
                {/* Compact Mobile Step Indicator */}
                <div className="mb-4 flex items-center justify-between lg:hidden">
                  <span className="text-xs font-semibold text-teal-700">Step {activeStep} of 4</span>
                  <div className="flex items-center gap-1.5">
                    {([1, 2, 3, 4] as const).map((stepNumber) => (
                      <button
                        key={stepNumber}
                        type="button"
                        aria-label={`Step ${stepNumber}`}
                        onClick={() => setActiveStep(stepNumber)}
                        className={`h-2 rounded-full transition-all ${
                          activeStep === stepNumber ? 'w-6 bg-teal-600' : 'w-2 bg-slate-300'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* Global Feedback / Missing-Contact Banner at Top (Cleanly visible without pushing card off-screen) */}
                {(feedback || confirmMissingContact) && (
                  <div className="mb-4 space-y-2.5">
                    {feedback && (
                      <div
                        role={feedback.type === 'error' ? 'alert' : 'status'}
                        className={`rounded-xl border px-4 py-3 text-sm font-semibold ${
                          feedback.type === 'success'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            : 'border-red-300 bg-red-50 text-red-900'
                        }`}
                      >
                        <p>{feedback.message}</p>
                        {feedback.type === 'success' && submittedRequestId && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-medium text-emerald-950">
                              Request ID: {submittedRequestId}
                            </span>
                            <button
                              type="button"
                              onClick={handleCopyRequestId}
                              className="min-h-[32px] rounded-lg border border-emerald-400 bg-white px-3 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                            >
                              Copy ID
                            </button>
                            {copyMessage && <span className="text-xs font-medium">{copyMessage}</span>}
                          </div>
                        )}
                      </div>
                    )}

                    {confirmMissingContact && (
                      <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-950">
                        No contact number entered. Add one in Step 4, or click Submit again to send without it.
                      </div>
                    )}
                  </div>
                )}

                {savedRequests.length > 0 && (
                  <section aria-labelledby="recent-requests-heading" className="mb-4 min-w-0 rounded-xl border border-teal-200 bg-teal-50/60 p-3 sm:p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h2 id="recent-requests-heading" className="min-w-0 flex-1 text-sm font-bold text-slate-900">
                        {t('recentRequestsHeading')}
                      </h2>
                      {!confirmClearRecentRequests ? (
                        <button
                          type="button"
                          onClick={() => setConfirmClearRecentRequests(true)}
                          className="min-h-8 shrink-0 rounded-lg px-2 text-xs font-semibold text-slate-600 hover:bg-white hover:text-slate-900"
                        >
                          {t('clear')}
                        </button>
                      ) : (
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 text-xs">
                          <span className="font-medium text-slate-700">{t('clearAllQuestion')}</span>
                          <button
                            type="button"
                            onClick={clearSavedRequests}
                            className="min-h-8 shrink-0 rounded-lg px-2 font-semibold text-red-700 hover:bg-red-50"
                          >
                            {t('confirm')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClearRecentRequests(false)}
                            className="min-h-8 shrink-0 rounded-lg px-2 font-semibold text-slate-700 hover:bg-white"
                          >
                            {t('cancel')}
                          </button>
                        </div>
                      )}
                    </div>

                    <ul className="mt-2.5 space-y-2">
                      {(showAllRecentRequests ? savedRequests : savedRequests.slice(0, 3)).map((request) => (
                        <li key={request.id} className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
                          <div className="flex min-w-0 items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-sm font-semibold text-slate-900">
                                {request.category}
                                <span className="font-normal text-slate-500">
                                  {' · '}
                                  {new Intl.DateTimeFormat(language, {
                                    dateStyle: 'medium',
                                    timeStyle: 'short',
                                  }).format(new Date(request.submittedAt))}
                                </span>
                              </p>
                              {request.location && (
                                <p className="mt-0.5 break-words text-xs text-slate-600">{request.location}</p>
                              )}
                            </div>
                            <button
                              type="button"
                              aria-label={t('removeRequest')}
                              onClick={() => removeSavedRequest(request.id)}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-lg leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              ×
                            </button>
                          </div>
                          <div className="mt-2 flex min-w-0 flex-col items-stretch gap-2 sm:flex-row sm:items-center">
                            <div className="w-full min-w-0 rounded-lg bg-slate-50 px-2.5 py-2 text-xs text-slate-700 sm:flex-1">
                              <span className="font-sans">{t('requestId')}: </span>
                              <span className="break-all font-mono">{request.id}</span>
                            </div>
                            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center">
                              <button
                                type="button"
                                onClick={() => void handleCopySavedRequestId(request.id)}
                                className="min-h-10 w-full whitespace-nowrap rounded-lg border border-teal-300 px-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 sm:min-h-8 sm:w-auto"
                              >
                                {copiedRecentRequestId === request.id
                                  ? t('copied')
                                  : copyFailedRecentRequestId === request.id
                                    ? t('copyFailed')
                                    : t('copyId')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTrackSavedRequest(request.id)}
                                disabled={isTracking}
                                className="min-h-10 w-full whitespace-nowrap rounded-lg bg-teal-700 px-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-wait disabled:opacity-60 sm:min-h-8 sm:w-auto"
                              >
                                {t('trackStatus')}
                              </button>
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>

                    {savedRequests.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setShowAllRecentRequests((showing) => !showing)}
                        className="mt-2 min-h-8 rounded-lg px-2 text-xs font-semibold text-teal-800 hover:bg-white"
                      >
                        {showAllRecentRequests
                          ? t('showLess')
                          : t('showAllRequests').replace('{count}', String(savedRequests.length))}
                      </button>
                    )}
                  </section>
                )}

                {/* STEP 1: WHERE (Unified Map Toolbar — Zero Stacked Clutter) */}
                <div
                  role="group"
                  aria-label="Step 1: Where are you?"
                  className={activeStep === 1 ? 'space-y-4' : 'hidden'}
                >
                  <StepHeader
                    number={1}
                    title={t('stepWhere')}
                    hint={t('stepWhereHint')}
                    badge={t('required') as 'Required'}
                  />

                  {isLocationFallback ? (
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        onClick={handleUseMyLocation}
                        className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                      >
                        <svg className="h-4 w-4 text-teal-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                        </svg>
                        {t('useLocation')}
                      </button>
                      <input
                        ref={locationFallbackInputRef}
                        type="text"
                        placeholder="Type your city, street, or landmark..."
                        aria-label="Location"
                        value={locationSearch}
                        onChange={(event) => setLocationSearch(event.target.value)}
                        className="h-11 w-full rounded-xl border border-amber-400 bg-amber-50 px-3.5 text-sm font-medium text-slate-900 placeholder:text-slate-600 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                      />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* Single-row toolbar on desktop; thumb-first GPS button on top for mobile */}
                      <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
                        <div ref={locationSearchContainerRef} className="relative z-20 min-w-0 flex-1">
                          <input
                            type="text"
                            placeholder="Search for a city, street, or landmark..."
                            aria-label="Search map location"
                            aria-autocomplete="list"
                            aria-controls="crisis-location-search-results"
                            aria-expanded={isLocationSearchVisible}
                            aria-haspopup="listbox"
                            value={locationSearch}
                            onChange={(event) => {
                              const value = event.target.value;
                              setLocationSearch(value);
                              if (value.trim().length >= 3) {
                                setIsLocationSearchOpen(true);
                                setIsSearchingLocations(true);
                                setLocationSearchResults([]);
                                setLocationSearchError(false);
                              } else {
                                closeLocationSearch();
                                setLocationSearchResults([]);
                                setLocationSearchError(false);
                              }
                            }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' && locationSearch.trim().length >= 3) {
                                event.preventDefault();
                                if (locationSearchDebounceRef.current !== null) {
                                  window.clearTimeout(locationSearchDebounceRef.current);
                                  locationSearchDebounceRef.current = null;
                                }
                                void performLocationSearch(locationSearch);
                              } else if (event.key === 'Escape') {
                                closeLocationSearch();
                              }
                            }}
                            className={`${fieldClasses} h-11`}
                          />
                          {isLocationSearchVisible && (
                            <div
                              id="crisis-location-search-results"
                              className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl"
                            >
                              {isSearchingLocations ? (
                                <div role="status" aria-live="polite" className="px-3.5 py-3 text-sm text-slate-600">
                                  Searching locations...
                                </div>
                              ) : locationSearchError ? (
                                <div role="alert" className="px-3.5 py-3 text-sm text-red-700">
                                  Location search is unavailable. Please try again.
                                </div>
                              ) : locationSearchResults.length === 0 ? (
                                <div role="status" aria-live="polite" className="px-3.5 py-3 text-sm text-slate-600">
                                  No locations found
                                </div>
                              ) : (
                                <div role="listbox" aria-label="Location search results">
                                  {locationSearchResults.map((result, index) => (
                                    <button
                                      key={`${result.x}-${result.y}-${index}`}
                                      type="button"
                                      role="option"
                                      aria-selected={false}
                                      onClick={() => {
                                        const selectedPosition = L.latLng(result.y, result.x);
                                        setPosition(selectedPosition);
                                        setFlyToTarget({ latlng: selectedPosition, zoom: 16 });
                                        locationSearchSelectionRef.current = result.label;
                                        setLocationSearch(result.label);
                                        setLocationSearchResults([]);
                                        closeLocationSearch();
                                      }}
                                      className="block w-full px-3.5 py-2.5 text-left text-sm text-slate-800 hover:bg-teal-50 focus:bg-teal-50 focus:outline-none"
                                    >
                                      {result.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={handleUseMyLocation}
                          className="inline-flex min-h-[44px] flex-shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-slate-900/20"
                        >
                          <svg className="h-4 w-4 text-teal-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                          </svg>
                          {t('useLocation')}
                        </button>
                      </div>

                      <div className="public-crisis-map relative isolate z-0 h-[270px] overflow-hidden rounded-xl border border-slate-200 bg-slate-50 sm:h-[310px]">
                        <MapContainer center={defaultCenter} zoom={7} className="h-full w-full">
                          <TileLayer
                            attribution='&copy; OpenStreetMap contributors, Tiles style by Humanitarian OpenStreetMap Team'
                            url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
                          />
                          <MapController onMapReady={setMap} flyToTarget={flyToTarget} />
                          <LocationMarker position={position} setPosition={setPosition} />
                        </MapContainer>
                      </div>
                    </div>
                  )}

                  {/* Quiet Inline Coordinate Readout */}
                  <div
                    aria-live="polite"
                    className={`flex items-center gap-2 text-xs font-semibold ${
                      position ? 'text-emerald-800' : 'text-slate-500'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        position ? 'bg-emerald-600' : 'bg-amber-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      Location:{' '}
                      {position ? (
                        <span className="font-mono text-slate-900">{position.lat.toFixed(4)}, {position.lng.toFixed(4)}</span>
                      ) : (
                        <span>Click map to set</span>
                      )}
                    </span>
                  </div>
                </div>

                {/* STEP 2: WHAT */}
                <div
                  role="group"
                  aria-label="Step 2: What do you need?"
                  className={activeStep === 2 ? 'space-y-4' : 'hidden'}
                >
                  <StepHeader
                    number={2}
                    title={t('stepWhat')}
                    hint={t('stepWhatHint')}
                    badge={t('optional') as 'Optional'}
                  />
                  <span className="sr-only">What do you need help with?</span>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label="Emergency triage needs">
                    {triageTags.map((tag) => {
                      const isSelected = selectedTriageTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => handleTriageTag(tag)}
                          className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors sm:last:col-span-2 ${
                            isSelected
                              ? 'border-teal-600 bg-teal-50 text-teal-950 ring-1 ring-teal-600'
                              : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          <span
                            className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border ${
                              isSelected ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-400 bg-white'
                            }`}
                            aria-hidden="true"
                          >
                            {isSelected ? <CheckIcon className="h-3.5 w-3.5" /> : null}
                          </span>
                          {tag === 'Medical Emergency' ? t('triageMedical')
                            : tag === 'Trapped' ? t('triageTrapped')
                            : tag === 'Need Evacuation' ? t('triageEvacuation')
                            : tag === 'No Food/Water' ? t('triageFood')
                            : tag === 'Need Shelter' ? t('triageShelter')
                            : tag === 'Transportation' ? t('triageTransport')
                            : t('triageAccessibility')}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* STEP 3: DETAILS */}
                <div
                  role="group"
                  aria-label="Step 3: Tell us more"
                  className={activeStep === 3 ? 'space-y-4' : 'hidden'}
                >
                  <StepHeader
                    number={3}
                    title={t('stepDetails')}
                    hint={t('stepDetailsHint')}
                    badge={t('optional') as 'Optional'}
                  />

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="crisisType" className="mb-1.5 block text-xs font-semibold text-slate-700">{t('crisisType')}</label>
                      <select
                        id="crisisType" name="crisisType"
                        className={`${fieldClasses} h-11`}
                        value={formData.crisisType} onChange={handleInputChange}
                      >
                        <option value="Flood">Flood</option>
                        <option value="Earthquake">Earthquake</option>
                        <option value="Fire">Fire</option>
                        <option value="Medical">Medical Emergency</option>
                        <option value="Shelter">Requires Shelter</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="severity" className="mb-1.5 block text-xs font-semibold text-slate-700">{t('severity')}</label>
                      <select
                        id="severity" name="severity"
                        className={`${fieldClasses} h-11`}
                        value={formData.severity} onChange={handleInputChange}
                      >
                        <option value="0">Low / Precautionary</option>
                        <option value="1">Medium</option>
                        <option value="2">High</option>
                        <option value="3">Critical / Life-threatening</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="description" className="mb-1.5 block text-xs font-semibold text-slate-700">
                      {t('additionalDetails')} <span className="font-normal text-slate-500">({t('optional')})</span>
                    </label>
                    <input
                      id="description" name="description" type="text"
                      className={`${fieldClasses} h-11`}
                      placeholder="Add any other important details..."
                      value={formData.description} onChange={handleInputChange}
                    />
                  </div>

                  <div>
                    <label htmlFor="evidenceFile" className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Attach Supporting Evidence (Photo or PDF, max 5MB)
                      <span className="ml-1 font-normal text-slate-500">(Optional)</span>
                    </label>
                    <input
                      ref={evidenceInputRef}
                      id="evidenceFile"
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf"
                      onChange={handleEvidenceChange}
                      className="block w-full rounded-xl border border-dashed border-slate-300 bg-slate-50 p-2 text-xs text-slate-700 file:mr-3 file:min-h-[36px] file:cursor-pointer file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-3.5 file:py-1.5 file:text-xs file:font-semibold file:text-slate-800 hover:file:bg-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                    {selectedEvidence && (
                      <div className="mt-2.5 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                        {evidencePreviewUrl ? (
                          <img
                            src={evidencePreviewUrl}
                            alt="Selected evidence preview"
                            className="h-11 w-11 rounded-lg object-cover"
                          />
                        ) : (
                          <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-slate-200 text-xs font-bold text-slate-800">
                            PDF
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-800">
                          {selectedEvidence.name}
                        </span>
                        <button
                          type="button"
                          onClick={handleRemoveEvidence}
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* STEP 4: CONTACT */}
                <div
                  role="group"
                  aria-label="Step 4: How can we reach you?"
                  className={activeStep === 4 ? 'space-y-4' : 'hidden'}
                >
                  <StepHeader
                    number={4}
                    title={t('stepContact')}
                    hint={t('stepContactHint')}
                    badge={t('optional') as 'Optional'}
                  />
                  <div>
                    <label htmlFor="contactNumber" className="mb-1.5 block text-xs font-semibold text-slate-700">
                      {t('contactNumber')} <span className="font-normal text-slate-500">({t('optional')})</span>
                    </label>
                    <input
                      id="contactNumber" name="contactNumber" type="tel" inputMode="tel" autoComplete="tel"
                      className={`${fieldClasses} h-12 text-base`}
                      placeholder="Example: +94 77 123 4567"
                      value={formData.contactNumber} onChange={handleInputChange}
                    />
                    <p className="mt-2 text-xs text-slate-500">Provided to response coordinators only.</p>
                  </div>
                </div>
              </div>

              {/* Clean Minimal Action Footer */}
              <div className="mt-6 flex flex-col-reverse gap-2.5 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  {activeStep > 1 ? (
                    <button
                      type="button"
                      onClick={() => setActiveStep((step) => (step > 1 ? ((step - 1) as 1 | 2 | 3 | 4) : step))}
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 sm:w-auto"
                    >
                      <span aria-hidden="true">←</span> Back
                    </button>
                  ) : (
                    <p className="text-xs font-medium text-slate-500">
                      {t('onlyStepRequired')}
                    </p>
                  )}
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                  {activeStep < 4 ? (
                    <>
                      {position && (
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className={`min-h-[44px] rounded-full border border-teal-600 bg-white px-5 py-2 text-sm font-semibold text-teal-700 transition-colors hover:bg-teal-50 disabled:cursor-wait disabled:opacity-60 ${
                            confirmMissingContact ? 'ring-2 ring-amber-500 ring-offset-1' : ''
                          }`}
                        >
                          {isSubmitting
                            ? t('submitting')
                            : confirmMissingContact
                              ? 'Confirm & Submit'
                              : t('submitRequest')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveStep((step) => (step < 4 ? ((step + 1) as 1 | 2 | 3 | 4) : step))}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-teal-600 px-6 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-600/30"
                      >
                        <span>Next</span>
                        <span aria-hidden="true">→</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className={`inline-flex min-h-[46px] w-full items-center justify-center rounded-full bg-teal-600 px-7 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-600/30 disabled:cursor-wait disabled:bg-slate-400 sm:w-auto ${
                        confirmMissingContact ? 'ring-2 ring-amber-500 ring-offset-2' : ''
                      }`}
                    >
                      {isSubmitting
                        ? t('submitting')
                        : confirmMissingContact
                          ? 'Submit without contact info? (Click again to confirm)'
                          : t('submitRequest')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* SECONDARY TOOLS BELOW */}
      <main className="mx-auto max-w-6xl space-y-10 px-4 pb-12 pt-4 sm:px-6 lg:px-8">

        {/* Track Your Request */}
        <section id="track-request" aria-labelledby="track-request-heading" className="scroll-mt-28 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 md:scroll-mt-20">
          <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <h2 id="track-request-heading" className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                {t('trackHeading')}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {t('trackDescription')}
              </p>
            </div>

            <div className="lg:col-span-7">
              <form onSubmit={handleTrackRequest} className="flex flex-col gap-2.5 sm:flex-row">
                <label className="sr-only" htmlFor="trackingId">{t('requestId')}</label>
                <input
                  id="trackingId"
                  type="text"
                  autoComplete="off"
                  value={trackingId}
                  onChange={(event) => setTrackingId(event.target.value)}
                  placeholder="Enter your Request ID (e.g. 8f3a12bc-...)"
                  className={`${fieldClasses} h-12 font-mono`}
                />
                <button
                  type="submit"
                  disabled={isTracking}
                  className="min-h-[48px] flex-shrink-0 rounded-full bg-slate-900 px-6 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-wait disabled:bg-slate-400"
                >
                  {isTracking ? t('lookingUp') : t('trackRequest')}
                </button>
              </form>

              {isTracking && (
                <p role="status" className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-slate-700">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" aria-hidden="true" />
                  Looking up your request...
                </p>
              )}
              {trackingError && (
                <p role="alert" className="mt-3 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-900">
                  {trackingError}
                </p>
              )}
            </div>
          </div>

          {trackedRequest && (
            <div className="mt-6 border-t border-slate-200 pt-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-lg font-bold text-slate-900">{trackedRequest.title}</h3>
                <p className="text-xs font-medium text-slate-600">
                  {trackedRequest.crisisType} · {trackedRequest.severity} severity
                  {trackedRequest.createdAt && ` · Submitted ${new Date(trackedRequest.createdAt).toLocaleString()}`}
                </p>
              </div>
              <ol aria-label="Request progress" className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
                {requestStatusSteps.map((step, index) => {
                  const status = trackedRequest.status.toLowerCase();
                  const activeIndex = requestStatusSteps.findIndex(
                    (item) => item.value.toLowerCase() === (status === 'verified' ? 'pending' : status),
                  );
                  const isComplete = index < activeIndex;
                  const isCurrent = index === activeIndex;
                  return (
                    <li
                      key={step.value}
                      aria-current={isCurrent ? 'step' : undefined}
                      className={`rounded-xl border px-2 py-2.5 text-center text-xs font-semibold ${
                        isCurrent
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : isComplete
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      <span className="block text-[10px] opacity-85">
                        {isComplete ? t('complete') : isCurrent ? t('current') : `Step ${index + 1}`}
                      </span>
                      {step.value === 'Pending' ? t('pending')
                        : step.value === 'Assigned' ? t('assigned')
                        : step.value === 'Acknowledged' ? t('acknowledged')
                        : step.value === 'EnRoute' ? t('enRoute')
                        : step.value === 'Resolved' ? t('resolved')
                        : t('closed')}
                    </li>
                  );
                })}
              </ol>

              {(trackedRequest.assignedVolunteerName || trackedRequest.assignedVolunteerContact) && (
                <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50 p-4">
                  <h4 className="text-sm font-bold text-teal-950">Assigned Responder</h4>
                  {trackedRequest.assignedVolunteerName && (
                    <p className="mt-1 text-sm font-medium text-teal-900">
                      {trackedRequest.assignedVolunteerName}
                    </p>
                  )}
                  {trackedRequest.assignedVolunteerContact && (
                    <a
                      href={`tel:${trackedRequest.assignedVolunteerContact}`}
                      className="mt-1 inline-block text-sm font-semibold text-teal-800 underline underline-offset-2 hover:text-teal-950"
                    >
                      {trackedRequest.assignedVolunteerContact}
                    </a>
                  )}
                </div>
              )}

              {trackedRequest.hasFeedback ? (
                <p role="status" className="mt-5 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
                  Thank you for your feedback.
                </p>
              ) : trackedRequest.status === 'Resolved' || trackedRequest.status === 'Closed' ? (
                <form onSubmit={handleSubmitRequestFeedback} className="mt-6 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5">
                  <h4 className="text-base font-bold text-slate-900">How was the assistance you received?</h4>
                  <fieldset>
                    <legend className="mb-2 text-xs font-semibold text-slate-700">Rate your experience (1 to 5 stars)</legend>
                    <div className="flex gap-2">
                      {[1, 2, 3, 4, 5].map((rating) => (
                        <button
                          key={rating}
                          type="button"
                          aria-label={`${rating} ${rating === 1 ? 'star' : 'stars'}`}
                          aria-pressed={feedbackRating === rating}
                          onClick={() => setFeedbackRating(rating)}
                          className={`flex h-11 w-11 items-center justify-center rounded-lg border text-xl transition-colors ${
                            feedbackRating >= rating
                              ? 'border-amber-500 bg-amber-50 text-amber-600'
                              : 'border-slate-300 bg-white text-slate-400 hover:border-slate-400'
                          }`}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <div>
                    <label htmlFor="feedbackComment" className="mb-1 block text-xs font-semibold text-slate-700">
                      Comment <span className="font-normal text-slate-500">(optional)</span>
                    </label>
                    <textarea
                      id="feedbackComment"
                      rows={3}
                      maxLength={1000}
                      value={feedbackComment}
                      onChange={(event) => setFeedbackComment(event.target.value)}
                      className={`${fieldClasses} bg-white py-2.5`}
                      placeholder="Share anything that could help us improve."
                    />
                  </div>
                  {feedbackError && (
                    <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-900">
                      {feedbackError}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={feedbackRating < 1 || isSubmittingFeedback}
                    className="min-h-[44px] rounded-full bg-teal-600 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {isSubmittingFeedback ? 'Submitting feedback...' : 'Submit feedback'}
                  </button>
                </form>
              ) : null}
            </div>
          )}
        </section>

        {/* Live Safety Alerts */}
        <section id="safety-alerts" className="scroll-mt-28 space-y-4 md:scroll-mt-20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">Active Safety Alerts</h2>
            {userRole === 'Coordinator' && (
              <button
                type="button"
                onClick={() => setShowPublishAlert((open) => !open)}
                className="min-h-[38px] rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
              >
                {showPublishAlert ? 'Close Alert Publisher' : '+ Publish Public Alert'}
              </button>
            )}
          </div>

          {userRole === 'Coordinator' && showPublishAlert && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <h3 className="text-lg font-bold text-slate-900">Publish Public Alert</h3>
              <form onSubmit={handlePublishAlert} className="mt-4 grid gap-4 md:grid-cols-2">
                <label className="text-xs font-semibold text-slate-700">
                  Title
                  <input
                    required
                    value={alertDraft.title}
                    onChange={(event) => setAlertDraft((draft) => ({ ...draft, title: event.target.value }))}
                    className={`${fieldClasses} mt-1.5 h-11`}
                  />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Region
                  <input
                    required
                    value={alertDraft.region}
                    onChange={(event) => setAlertDraft((draft) => ({ ...draft, region: event.target.value }))}
                    className={`${fieldClasses} mt-1.5 h-11`}
                  />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Severity
                  <select
                    value={alertDraft.severity}
                    onChange={(event) => setAlertDraft((draft) => ({ ...draft, severity: event.target.value }))}
                    className={`${fieldClasses} mt-1.5 h-11`}
                  >
                    <option value="Info">Info</option>
                    <option value="Warning">Warning</option>
                    <option value="Critical">Critical</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Expires at
                  <input
                    type="datetime-local"
                    value={alertDraft.expiresAt}
                    onChange={(event) => setAlertDraft((draft) => ({ ...draft, expiresAt: event.target.value }))}
                    className={`${fieldClasses} mt-1.5 h-11`}
                  />
                </label>
                <label className="text-xs font-semibold text-slate-700 md:col-span-2">
                  Alert message
                  <textarea
                    required
                    rows={2}
                    value={alertDraft.message}
                    onChange={(event) => setAlertDraft((draft) => ({ ...draft, message: event.target.value }))}
                    className={`${fieldClasses} mt-1.5 py-2.5`}
                  />
                </label>
                <label className="text-xs font-semibold text-slate-700 md:col-span-2">
                  Safety guidance
                  <textarea
                    rows={3}
                    value={alertDraft.safetyGuidance}
                    onChange={(event) => setAlertDraft((draft) => ({ ...draft, safetyGuidance: event.target.value }))}
                    className={`${fieldClasses} mt-1.5 py-2.5`}
                  />
                </label>
                <div className="flex flex-wrap items-center gap-3 md:col-span-2">
                  <button
                    type="submit"
                    disabled={isPublishingAlert}
                    className="min-h-[44px] rounded-full bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
                  >
                    {isPublishingAlert ? 'Publishing...' : 'Publish Public Alert'}
                  </button>
                  {publishFeedback && (
                    <p
                      role={publishFeedback.type === 'error' ? 'alert' : 'status'}
                      className={`text-sm font-semibold ${
                        publishFeedback.type === 'error' ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {publishFeedback.message}
                    </p>
                  )}
                </div>
              </form>
            </div>
          )}

          {alerts.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
              {t('noAlerts')}
            </div>
          ) : (
            <div className={`grid grid-cols-1 gap-4 ${alerts.length > 1 ? 'md:grid-cols-2' : ''}`}>
              {alerts.map((alert) => {
                const isCritical = alert.severity === 'Critical';
                const isWarning = alert.severity === 'Warning';
                return (
                  <article
                    key={alert.id}
                    className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                            isCritical
                              ? 'bg-red-600 text-white'
                              : isWarning
                                ? 'bg-amber-400 text-slate-950'
                                : 'bg-teal-600 text-white'
                          }`}
                        >
                          {alert.severity}
                        </span>
                        <span className="text-xs font-medium text-slate-600">{alert.region}</span>
                        <span className="sr-only">{t('liveAlert')}</span>
                      </div>
                      <h3 className="mt-2.5 text-base font-bold text-slate-900">{alert.title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-slate-600">{alert.message}</p>
                    </div>

                    <div>
                      <button
                        type="button"
                        onClick={() => setSelectedAlert(alert)}
                        className="inline-flex min-h-[38px] items-center rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-50"
                      >
                        {t('viewGuidance')} →
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Public Shelter & Service Centres Directory */}
        <section id="shelters" className="scroll-mt-28 space-y-4 md:scroll-mt-20">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">{t('shelterHeading')}</h2>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex rounded-full border border-slate-200 bg-white p-1">
                {(['Shelters', 'Service Centres'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setDirectoryTab(tab)}
                    className={`min-h-[34px] rounded-full px-4 py-1 text-xs font-semibold transition-colors ${
                      directoryTab === tab
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    {tab === 'Shelters' ? t('shelters') : t('serviceCentres')}
                  </button>
                ))}
              </div>

              <label className="flex min-h-[38px] cursor-pointer items-center gap-2 rounded-full border border-slate-300 bg-white px-3.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={openOnly}
                  onChange={(event) => setOpenOnly(event.target.checked)}
                  className="h-4 w-4 cursor-pointer rounded border-slate-300 bg-white accent-teal-600 focus:ring-teal-600"
                />
                {t('openNow')}
              </label>
            </div>
          </div>

          {directoryTab === 'Service Centres' && (
            <div className="flex flex-wrap gap-2">
              {['All', 'MedicalClinic', 'FoodDistribution', 'WaterPoint', 'AccessibilityHub'].map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setServiceFilter(filter)}
                  className={`min-h-[34px] rounded-full border px-3.5 py-1 text-xs font-semibold transition-colors ${
                    serviceFilter === filter
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {filter === 'All' ? 'All service types' : filter.replace(/([A-Z])/g, ' $1').trim()}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            <div className="lg:col-span-6">
              {directoryTab === 'Shelters' ? (
                isLoadingShelters ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">{t('loadingShelters')}</div>
                ) : (
                  <div className="space-y-3">
                    {shelters.length === 0 ? (
                      <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">{t('noShelters')}</div>
                    ) : (
                      shelters.map((shelter) => {
                        const availableBeds = Math.max(0, shelter.totalCapacity - shelter.currentOccupancy);
                        return (
                          <div key={shelter.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                            <div className="flex items-center justify-between gap-2">
                              {getOccupancyBadge(shelter.currentOccupancy, shelter.totalCapacity)}
                              <span className="text-xs font-medium text-slate-600">
                                {availableBeds} places available
                              </span>
                            </div>
                            <h3 className="mt-2.5 text-base font-bold text-slate-900">{shelter.name}</h3>
                            <p className="mt-1 text-xs text-slate-600">{shelter.location || `${shelter.latitude}, ${shelter.longitude}`}</p>
                            <p className="mt-2.5 text-xs text-slate-700">
                              Contact: <span className="font-semibold text-slate-900">{shelter.contactNumber || 'Ask at the centre'}</span>
                            </p>
                          </div>
                        );
                      })
                    )}
                  </div>
                )
              ) : (
                <div className="space-y-3">
                  {serviceCentres
                    .filter((centre) => !openOnly || centre.isOpen)
                    .filter((centre) => serviceFilter === 'All' || centre.centreType === serviceFilter)
                    .map((centre) => (
                      <div key={centre.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              centre.isOpen
                                ? 'bg-emerald-50 text-emerald-800'
                                : 'bg-red-50 text-red-800'
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${centre.isOpen ? 'bg-emerald-600' : 'bg-red-600'}`} />
                            {centre.isOpen ? 'Open' : 'Closed'}
                          </span>
                          <span className="text-xs font-semibold text-teal-700">{centre.centreType.replace(/([A-Z])/g, ' $1').trim()}</span>
                        </div>
                        <h3 className="mt-2.5 text-base font-bold text-slate-900">{centre.name}</h3>
                        <p className="mt-1 text-xs text-slate-600">{centre.address}</p>
                        <p className="mt-2.5 text-xs text-slate-700">
                          Hours: <span className="font-semibold text-slate-900">{centre.operatingHours || 'Not provided'}</span> · Tel: <span className="font-semibold text-slate-900">{centre.contactNumber || 'Not provided'}</span>
                        </p>
                      </div>
                    ))}
                  {serviceCentres.filter((centre) => (!openOnly || centre.isOpen) && (serviceFilter === 'All' || centre.centreType === serviceFilter)).length === 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">No service centres match this filter.</div>
                  )}
                </div>
              )}
            </div>

            <div className="public-crisis-map relative isolate z-0 h-72 overflow-hidden rounded-2xl border border-slate-200 bg-white sm:h-80 lg:sticky lg:top-20 lg:col-span-6 lg:h-[380px]">
              <MapContainer center={defaultCenter} zoom={8} className="h-full w-full" scrollWheelZoom={false}>
                <TileLayer
                  attribution="&copy; OpenStreetMap contributors"
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                {directoryTab === 'Shelters'
                  ? shelters.map((shelter) => (
                      <Marker key={`s-${shelter.id}`} position={[shelter.latitude, shelter.longitude]}>
                        <Popup><strong>{shelter.name}</strong><br />{availableShelterPlaces(shelter)} places available</Popup>
                      </Marker>
                    ))
                  : serviceCentres
                      .filter((centre) => (!openOnly || centre.isOpen) && (serviceFilter === 'All' || centre.centreType === serviceFilter))
                      .map((centre) => (
                        <Marker key={`c-${centre.id}`} position={[centre.latitude, centre.longitude]}>
                          <Popup><strong>{centre.name}</strong><br />{centre.operatingHours}<br />{centre.isOpen ? 'Open now' : 'Closed'}</Popup>
                        </Marker>
                      ))}
              </MapContainer>
            </div>
          </div>
        </section>
      </main>

      {/* Safety Guidance Modal */}
      {selectedAlert && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="safety-guidance-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelectedAlert(null);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-800 shadow-lg sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">{selectedAlert.region}</p>
                <h2 id="safety-guidance-title" className="mt-1 text-xl font-bold text-slate-900">{selectedAlert.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAlert(null)}
                aria-label={t('close')}
                className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-lg font-semibold text-slate-700 hover:bg-slate-100"
              >
                ×
              </button>
            </div>
            <p className="mt-3 text-sm text-slate-700">{selectedAlert.message}</p>
            <h3 className="mt-5 text-sm font-bold text-slate-900">{t('safetyGuidance')}</h3>
            <div className="mt-2.5 space-y-2.5">
              {(selectedAlert.safetyGuidance || 'Stay away from danger, follow local authority instructions, and move to an approved shelter if advised.')
                .split('\n')
                .filter(Boolean)
                .map((step, index) => (
                  <div key={`${step}-${index}`} className="flex gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">
                      {index + 1}
                    </span>
                    <p className="text-sm text-slate-800">{step}</p>
                  </div>
                ))}
            </div>
            <div className="mt-5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-sm text-red-950">
              <p className="font-bold">Sri Lanka emergency hotlines</p>
              <p className="mt-0.5 text-xs font-medium">Police: 119 · Ambulance / Suwa Seriya: 1990 · Disaster Management: 117</p>
            </div>
          </div>
        </div>
      )}

      <AiSupportDrawer />

      {/* Clean Minimal Footer */}
      <footer className="border-t border-slate-200 bg-white py-7 pb-24 text-slate-600 sm:pb-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-teal-600 text-white">
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            </div>
            Human Aid
            <span className="font-normal text-slate-500">· Humanitarian assistance coordination prototype</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-5 text-xs font-medium text-slate-600">
            <a href="#shelters" className="hover:text-slate-900">Find a Shelter</a>
            <a href="#safety-alerts" className="hover:text-slate-900">Safety Alerts</a>
            <a href="#track-request" className="hover:text-slate-900">Track Request</a>
            <span className="text-slate-500">University project · No live services connected</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function CrisisReportingDashboard() {
  return (
    <I18nProvider>
      <CrisisReportingDashboardContent />
    </I18nProvider>
  );
}