import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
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
}

const defaultCenter: [number, number] = [6.9271, 79.8612];
const maxEvidenceFileSize = 5 * 1024 * 1024;
const allowedEvidenceExtensions = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
const triageTags = [
  'Medical Emergency',
  'Trapped',
  'Need Evacuation',
  'No Food/Water',
  'Need Shelter',
  'Transportation',
  'Accessibility Assistance',
];
const requestStatusSteps = [
  { value: 'Pending', label: 'Pending' },
  { value: 'Verified', label: 'Verified' },
  { value: 'Assigned', label: 'Assigned' },
  { value: 'Acknowledged', label: 'Acknowledged' },
  { value: 'EnRoute', label: 'En route' },
  { value: 'Resolved', label: 'Resolved' },
  { value: 'Closed', label: 'Closed' },
];
const forgivingMarkerIcon = L.divIcon({
  className: 'bg-transparent border-0',
  html: '<div class="p-4"><div class="h-6 w-6 rounded-full border-2 border-white bg-teal-600 shadow-lg"></div></div>',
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
  .public-crisis-map .leaflet-control-zoom a {
    width: 38px;
    height: 38px;
    line-height: 38px;
    font-size: 20px;
    color: #0f172a !important;
    background-color: #ffffff !important;
    border-color: #e2e8f0 !important;
  }
  .public-crisis-map .leaflet-control-zoom a:hover {
    background-color: #f8fafc !important;
  }
  .public-crisis-map .leaflet-bar {
    border: 1px solid #cbd5e1 !important;
    box-shadow: 0 2px 6px rgb(15 23 42 / 8%) !important;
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
  done,
}: {
  number: number;
  title: string;
  hint: string;
  badge: 'Required' | 'Optional';
  done: boolean;
}) => (
  <div className="flex items-start gap-3">
    <div
      className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-sm font-bold text-white transition-colors ${
        done ? 'bg-teal-600' : 'bg-slate-900'
      }`}
      aria-hidden="true"
    >
      {done ? <CheckIcon className="h-4 w-4" /> : number}
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold tracking-tight text-slate-900">
          <span className="sr-only">Step {number}: </span>
          {title}
        </h3>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            badge === 'Required'
              ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-600/20'
              : 'bg-slate-100 text-slate-500'
          }`}
        >
          {badge}
        </span>
      </div>
      <p className="mt-0.5 text-sm text-slate-500">{hint}</p>
    </div>
  </div>
);

const fieldClasses =
  'w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 transition focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20';

const availableShelterPlaces = (shelter: Shelter) =>
  Math.max(0, shelter.totalCapacity - shelter.currentOccupancy);

function CrisisReportingDashboardContent() {
  const { userRole } = useAuth();
  const { language, setLanguage, t } = useI18n();

  // --- Form & Map State ---
  const [position, setPosition] = useState<L.LatLng | null>(null);
  const [flyToTarget, setFlyToTarget] = useState<{ latlng: L.LatLng; zoom: number } | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [isLocationFallback, setIsLocationFallback] = useState(false);
  const [locationSearch, setLocationSearch] = useState('');
  const [selectedTriageTags, setSelectedTriageTags] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmMissingContact, setConfirmMissingContact] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [submittedRequestId, setSubmittedRequestId] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [trackingId, setTrackingId] = useState('');
  const [trackedRequest, setTrackedRequest] = useState<PublicAssistanceRequestTracking | null>(null);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [isTracking, setIsTracking] = useState(false);
  const [feedbackRating, setFeedbackRating] = useState(0);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const locationFallbackInputRef = useRef<HTMLInputElement>(null);
  const evidenceInputRef = useRef<HTMLInputElement>(null);
  const [selectedEvidence, setSelectedEvidence] = useState<File | null>(null);
  const [evidencePreviewUrl, setEvidencePreviewUrl] = useState<string | null>(null);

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

      setSubmittedRequestId(response.data.id);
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

  const handleTrackRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTrackingError(null);
    setTrackedRequest(null);
    setFeedbackRating(0);
    setFeedbackComment('');
    setFeedbackError(null);

    const requestId = trackingId.trim();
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
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-600/20">
          <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
          Full
        </span>
      );
    }
    const ratio = current / total;
    if (ratio >= 0.8) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-600/20">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Near capacity
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-600/20">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
        Available
      </span>
    );
  };

  const topAlert = alerts[0] ?? null;

  return (
    <div className="min-h-screen bg-white font-sans text-slate-900 antialiased">
      <style>{cleanMapControlsCss}</style>

      {/* Top Navigation */}
      <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-8">
            <a href="#" className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
              </div>
              Human Aid
            </a>
            <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
              <a href="#report-form" className="transition hover:text-slate-900">Request Help</a>
              <a href="#track-request" className="transition hover:text-slate-900">Track Request</a>
              <a href="#safety-alerts" className="transition hover:text-slate-900">Safety Alerts</a>
              <a href="#shelters" className="transition hover:text-slate-900">Shelters</a>
            </nav>
          </div>

          <div className="flex items-center gap-3 text-sm font-medium text-slate-700">
            <label className="hidden items-center sm:flex">
              <span className="sr-only">Language</span>
              <select
                value={language}
                onChange={(event) => setLanguage(event.target.value as 'en' | 'si' | 'ta')}
                className="cursor-pointer rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 focus:border-teal-600 focus:outline-none"
              >
                <option value="en">English</option>
                <option value="si">සිංහල</option>
                <option value="ta">தமிழ்</option>
              </select>
            </label>
            <a
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              {t('staffSignIn')} <span aria-hidden="true">→</span>
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-14 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">

        {/* Compact, Clean Hero */}
        <section className="mx-auto max-w-4xl text-center">
          {topAlert && (
            <button
              type="button"
              onClick={() => setSelectedAlert(topAlert)}
              className="mb-5 inline-flex max-w-full items-center gap-2.5 rounded-full bg-slate-900 py-1.5 pl-2 pr-4 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800"
            >
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  topAlert.severity === 'Critical'
                    ? 'bg-red-500 text-white'
                    : topAlert.severity === 'Warning'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-teal-400 text-slate-950'
                }`}
              >
                {topAlert.severity}
              </span>
              <span className="truncate">{topAlert.title}</span>
              <span className="text-slate-400" aria-hidden="true">›</span>
            </button>
          )}

          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            {t('heroTitle')}{' '}
            <span className="text-teal-600">{t('heroSubtitle')}</span>
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-base text-slate-500 sm:text-lg">
            {t('heroDescription')}
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <a
              href="#report-form"
              className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
            >
              {t('getHelp')}
            </a>
            <a
              href="#track-request"
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
            >
              {t('trackRequest')}
            </a>
          </div>

          <p className="mx-auto mt-5 inline-flex items-center gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-2 text-xs font-medium text-amber-900">
            <svg className="h-4 w-4 flex-shrink-0 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span>{t('emergencyNotice')}</span>
          </p>
        </section>

        {/* Primary SOS Form (Above the fold / First core action) */}
        <section id="report-form" className="scroll-mt-20">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">{t('submitHeading')}</h2>
              <p className="mt-1 text-sm text-slate-500">
                {t('submitDescription')} <strong className="font-semibold text-slate-800">{t('onlyStepRequired')}</strong>
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">

            {/* LEFT: STEP 1 WHERE */}
            <div
              role="group"
              aria-label="Step 1: Where are you?"
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
            >
              <StepHeader
                number={1}
                title={t('stepWhere')}
                hint={t('stepWhereHint')}
                badge={t('required') as 'Required'}
                done={!!position}
              />

              <button
                type="button"
                onClick={handleUseMyLocation}
                className="flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-slate-900/20"
              >
                <svg className="h-5 w-5 text-teal-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                {t('useLocation')}
              </button>

              <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400" aria-hidden="true">
                <span className="h-px flex-1 bg-slate-200" />
                {isLocationFallback ? t('typeLocation') : t('chooseMap')}
                <span className="h-px flex-1 bg-slate-200" />
              </div>

              {isLocationFallback ? (
                <input
                  ref={locationFallbackInputRef}
                  type="text"
                  placeholder="Type your city, street, or landmark..."
                  aria-label="Location"
                  value={locationSearch}
                  onChange={(event) => setLocationSearch(event.target.value)}
                  className="h-12 w-full rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-sm font-medium text-slate-900 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              ) : (
                <div className="space-y-3">
                  <input
                    type="text"
                    placeholder="Search for a city, street, or landmark..."
                    aria-label="Search map location"
                    value={locationSearch}
                    onChange={(event) => setLocationSearch(event.target.value)}
                    className={`${fieldClasses} h-11`}
                  />
                  <div className="public-crisis-map relative isolate z-0 h-[340px] overflow-hidden rounded-xl border border-slate-200 bg-slate-50 sm:h-[400px]">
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

              <div
                aria-live="polite"
                className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-semibold ${
                  position
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-amber-200 bg-amber-50/70 text-amber-900'
                }`}
              >
                {position ? <CheckIcon className="h-4 w-4 flex-shrink-0 text-emerald-600" /> : null}
                <span>
                  Location:{' '}
                  {position ? (
                    <span className="font-mono text-xs">{position.lat.toFixed(4)}, {position.lng.toFixed(4)}</span>
                  ) : (
                    <span>Click map to set</span>
                  )}
                </span>
              </div>
            </div>

            {/* RIGHT: STEPS 2-4 + CLEAN INLINE SUBMIT */}
            <div className="space-y-4">
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm">

                {/* STEP 2: WHAT */}
                <div role="group" aria-label="Step 2: What do you need?" className="space-y-4 p-5 sm:p-6">
                  <StepHeader
                    number={2}
                    title={t('stepWhat')}
                    hint={t('stepWhatHint')}
                    badge={t('optional') as 'Optional'}
                    done={selectedTriageTags.length > 0}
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
                          className={`flex min-h-[48px] w-full items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition sm:last:col-span-2 ${
                            isSelected
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border ${
                              isSelected ? 'border-teal-400 bg-teal-400 text-slate-950' : 'border-slate-300 bg-white'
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
                <div role="group" aria-label="Step 3: Tell us more" className="space-y-4 p-5 sm:p-6">
                  <StepHeader
                    number={3}
                    title={t('stepDetails')}
                    hint={t('stepDetailsHint')}
                    badge={t('optional') as 'Optional'}
                    done={false}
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
                      {t('additionalDetails')} <span className="font-normal text-slate-400">({t('optional')})</span>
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
                      <span className="ml-1 font-normal text-slate-400">(Optional)</span>
                    </label>
                    <input
                      ref={evidenceInputRef}
                      id="evidenceFile"
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf"
                      onChange={handleEvidenceChange}
                      className="block w-full rounded-xl border border-slate-300 bg-white p-1.5 text-sm text-slate-600 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-slate-100 file:px-3.5 file:py-2 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200 focus:border-teal-600 focus:outline-none"
                    />
                    {selectedEvidence && (
                      <div className="mt-2.5 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                        {evidencePreviewUrl ? (
                          <img
                            src={evidencePreviewUrl}
                            alt="Selected evidence preview"
                            className="h-12 w-12 rounded-lg object-cover"
                          />
                        ) : (
                          <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-slate-200 text-xs font-bold text-slate-700">
                            PDF
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-800">
                          {selectedEvidence.name}
                        </span>
                        <button
                          type="button"
                          onClick={handleRemoveEvidence}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* STEP 4: CONTACT */}
                <div role="group" aria-label="Step 4: How can we reach you?" className="space-y-3 p-5 sm:p-6">
                  <StepHeader
                    number={4}
                    title={t('stepContact')}
                    hint={t('stepContactHint')}
                    badge={t('optional') as 'Optional'}
                    done={!!formData.contactNumber.trim()}
                  />
                  <div>
                    <label htmlFor="contactNumber" className="mb-1.5 block text-xs font-semibold text-slate-700">
                      {t('contactNumber')} <span className="font-normal text-slate-400">({t('optional')})</span>
                    </label>
                    <input
                      id="contactNumber" name="contactNumber" type="tel" inputMode="tel" autoComplete="tel"
                      className={`${fieldClasses} h-12 text-base`}
                      placeholder="Example: +94 77 123 4567"
                      value={formData.contactNumber} onChange={handleInputChange}
                    />
                    <p className="mt-1.5 text-xs text-slate-400">Provided to response coordinators only.</p>
                  </div>
                </div>
              </div>

              {/* SUBMIT CARD: Non-overlapping, clean inline footer of the form */}
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                {feedback && (
                  <div
                    role={feedback.type === 'error' ? 'alert' : 'status'}
                    className={`rounded-xl border px-3.5 py-2.5 text-sm font-semibold ${
                      feedback.type === 'success'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                    }`}
                  >
                    {feedback.message}
                    {feedback.type === 'success' && submittedRequestId && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs">Request ID: {submittedRequestId}</span>
                        <button
                          type="button"
                          onClick={handleCopyRequestId}
                          className="rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          Copy ID
                        </button>
                        {copyMessage && <span className="text-xs font-medium">{copyMessage}</span>}
                      </div>
                    )}
                  </div>
                )}

                {confirmMissingContact && (
                  <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                    No contact number entered. Add one in Step 4, or click again to send without it.
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`flex min-h-[52px] w-full items-center justify-center rounded-xl bg-teal-600 px-5 py-3 text-base font-bold text-white shadow-sm transition hover:bg-teal-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-600/30 disabled:cursor-wait disabled:bg-slate-400 ${
                    confirmMissingContact ? 'ring-2 ring-amber-500 ring-offset-2' : ''
                  }`}
                >
                  {isSubmitting
                    ? t('submitting')
                    : confirmMissingContact
                      ? 'Submit without contact info? (Click again to confirm)'
                      : t('submitRequest')}
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Track Your Request (Clean secondary section below the SOS form) */}
        <section id="track-request" aria-labelledby="track-request-heading" className="scroll-mt-20 rounded-2xl border border-slate-200 bg-slate-50/50 p-6 sm:p-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 id="track-request-heading" className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              {t('trackHeading')}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {t('trackDescription')}
            </p>
            <form onSubmit={handleTrackRequest} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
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
                className="h-12 flex-shrink-0 rounded-xl bg-slate-900 px-6 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-wait disabled:bg-slate-400"
              >
                {isTracking ? t('lookingUp') : t('trackRequest')}
              </button>
            </form>

            {isTracking && (
              <p role="status" className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-slate-600">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" aria-hidden="true" />
                Looking up your request...
              </p>
            )}
            {trackingError && (
              <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-800">
                {trackingError}
              </p>
            )}
          </div>

          {trackedRequest && (
            <div className="mt-6 border-t border-slate-200 pt-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-lg font-bold text-slate-900">{trackedRequest.title}</h3>
                <p className="text-xs font-medium text-slate-500">
                  {trackedRequest.crisisType} · {trackedRequest.severity} severity
                  {trackedRequest.createdAt && ` · Submitted ${new Date(trackedRequest.createdAt).toLocaleString()}`}
                </p>
              </div>
              <ol aria-label="Request progress" className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
                {requestStatusSteps.map((step, index) => {
                  const activeIndex = requestStatusSteps.findIndex(
                    (item) => item.value.toLowerCase() === trackedRequest.status.toLowerCase(),
                  );
                  const isComplete = index < activeIndex;
                  const isCurrent = index === activeIndex;
                  return (
                    <li
                      key={step.value}
                      aria-current={isCurrent ? 'step' : undefined}
                      className={`rounded-xl border px-2 py-2.5 text-center text-xs font-semibold ${
                        isCurrent
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : isComplete
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-500'
                      }`}
                    >
                      <span className="block text-[10px] opacity-75">
                        {isComplete ? t('complete') : isCurrent ? t('current') : `Step ${index + 1}`}
                      </span>
                      {step.value === 'Pending' ? t('pending')
                        : step.value === 'Verified' ? t('verified')
                        : step.value === 'Assigned' ? t('assigned')
                        : step.value === 'Acknowledged' ? t('acknowledged')
                        : step.value === 'EnRoute' ? t('enRoute')
                        : step.value === 'Resolved' ? t('resolved')
                        : t('closed')}
                    </li>
                  );
                })}
              </ol>

              {trackedRequest.hasFeedback ? (
                <p role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
                  Thank you for your feedback.
                </p>
              ) : trackedRequest.status === 'Resolved' || trackedRequest.status === 'Closed' ? (
                <form onSubmit={handleSubmitRequestFeedback} className="mt-6 space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                  <h4 className="text-base font-bold text-slate-900">How was the assistance you received?</h4>
                  <fieldset>
                    <legend className="mb-2 text-xs font-semibold text-slate-600">Rate your experience (1 to 5 stars)</legend>
                    <div className="flex gap-2">
                      {[1, 2, 3, 4, 5].map((rating) => (
                        <button
                          key={rating}
                          type="button"
                          aria-label={`${rating} ${rating === 1 ? 'star' : 'stars'}`}
                          aria-pressed={feedbackRating === rating}
                          onClick={() => setFeedbackRating(rating)}
                          className={`flex h-10 w-10 items-center justify-center rounded-lg border text-xl transition ${
                            feedbackRating >= rating
                              ? 'border-amber-400 bg-amber-50 text-amber-500'
                              : 'border-slate-200 bg-white text-slate-300 hover:border-slate-300'
                          }`}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <div>
                    <label htmlFor="feedbackComment" className="mb-1 block text-xs font-semibold text-slate-700">
                      Comment <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <textarea
                      id="feedbackComment"
                      rows={3}
                      maxLength={1000}
                      value={feedbackComment}
                      onChange={(event) => setFeedbackComment(event.target.value)}
                      className={`${fieldClasses} py-2.5`}
                      placeholder="Share anything that could help us improve."
                    />
                  </div>
                  {feedbackError && (
                    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-800">
                      {feedbackError}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={feedbackRating < 1 || isSubmittingFeedback}
                    className="rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {isSubmittingFeedback ? 'Submitting feedback...' : 'Submit feedback'}
                  </button>
                </form>
              ) : null}
            </div>
          )}
        </section>

        {/* Live Safety Alerts */}
        <section id="safety-alerts" className="scroll-mt-20 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">Live updates</p>
              <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Active Safety Alerts</h2>
            </div>
            {userRole === 'Coordinator' && (
              <button
                type="button"
                onClick={() => setShowPublishAlert((open) => !open)}
                className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                {showPublishAlert ? 'Close Alert Publisher' : '+ Publish Public Alert'}
              </button>
            )}
          </div>

          {userRole === 'Coordinator' && showPublishAlert && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 sm:p-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">Coordinator area</p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">Publish Public Alert</h3>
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
                    className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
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
            <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-5 text-sm text-slate-500">
              {t('noAlerts')}
            </div>
          ) : (
            <div className="space-y-3">
              {alerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`flex flex-col items-start justify-between gap-4 rounded-2xl border p-5 md:flex-row md:items-center ${
                    alert.severity === 'Critical'
                      ? 'border-red-200 bg-red-50/50'
                      : alert.severity === 'Warning'
                        ? 'border-amber-200 bg-amber-50/50'
                        : 'border-sky-200 bg-sky-50/50'
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    <div className="mt-0.5 rounded-xl bg-white p-2 text-slate-700 shadow-sm ring-1 ring-slate-200/80">
                      <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {t('liveAlert')} · {alert.severity} · {alert.region}
                      </p>
                      <h3 className="mt-0.5 text-base font-bold text-slate-900">{alert.title}</h3>
                      <p className="mt-1 text-sm text-slate-600">{alert.message}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAlert(alert)}
                    className="whitespace-nowrap rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
                  >
                    {t('viewGuidance')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Public Shelter & Service Centres Directory */}
        <section id="shelters" className="scroll-mt-20 border-t border-slate-200 pt-10">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">Approved locations</p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{t('shelterHeading')}</h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-1">
                {(['Shelters', 'Service Centres'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setDirectoryTab(tab)}
                    className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                      directoryTab === tab
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab === 'Shelters' ? t('shelters') : t('serviceCentres')}
                  </button>
                ))}
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={openOnly}
                  onChange={(event) => setOpenOnly(event.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                {t('openNow')}
              </label>
            </div>
          </div>

          {directoryTab === 'Service Centres' && (
            <div className="mt-5 flex flex-wrap gap-2">
              {['All', 'MedicalClinic', 'FoodDistribution', 'WaterPoint', 'AccessibilityHub'].map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setServiceFilter(filter)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                    serviceFilter === filter
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {filter === 'All' ? 'All service types' : filter.replace(/([A-Z])/g, ' $1').trim()}
                </button>
              ))}
            </div>
          )}

          <div className="mt-6">
            {directoryTab === 'Shelters' ? (
              isLoadingShelters ? (
                <div className="text-sm text-slate-500">{t('loadingShelters')}</div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {shelters.length === 0 ? (
                    <div className="col-span-full text-sm text-slate-500">{t('noShelters')}</div>
                  ) : (
                    shelters.map((shelter) => {
                      const availableBeds = Math.max(0, shelter.totalCapacity - shelter.currentOccupancy);
                      return (
                        <div key={shelter.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300">
                          <div className="mb-3 flex items-start justify-between">
                            {getOccupancyBadge(shelter.currentOccupancy, shelter.totalCapacity)}
                          </div>
                          <h3 className="text-base font-bold text-slate-900">{shelter.name}</h3>
                          <p className="mt-1 text-xs text-slate-500">{shelter.location || `${shelter.latitude}, ${shelter.longitude}`}</p>
                          <div className="mt-4 border-t border-slate-100 pt-3 text-sm">
                            <span className="font-semibold text-slate-900">{availableBeds} places available</span>
                            <p className="mt-1 text-xs text-slate-500">Contact: {shelter.contactNumber || 'Ask at the centre'}</p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {serviceCentres
                  .filter((centre) => !openOnly || centre.isOpen)
                  .filter((centre) => serviceFilter === 'All' || centre.centreType === serviceFilter)
                  .map((centre) => (
                    <div key={centre.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${
                          centre.isOpen
                            ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                            : 'bg-red-50 text-red-700 ring-red-600/20'
                        }`}
                      >
                        {centre.isOpen ? 'Open' : 'Closed'}
                      </span>
                      <h3 className="mt-3 text-base font-bold text-slate-900">{centre.name}</h3>
                      <p className="mt-1 text-xs text-slate-500">{centre.address}</p>
                      <p className="mt-2 text-xs font-semibold text-teal-700">{centre.centreType.replace(/([A-Z])/g, ' $1').trim()}</p>
                      <p className="mt-2 text-xs text-slate-600">Hours: {centre.operatingHours || 'Not provided'}</p>
                      <p className="mt-0.5 text-xs text-slate-600">Tel: {centre.contactNumber || 'Not provided'}</p>
                    </div>
                  ))}
                {serviceCentres.filter((centre) => (!openOnly || centre.isOpen) && (serviceFilter === 'All' || centre.centreType === serviceFilter)).length === 0 && (
                  <div className="col-span-full text-sm text-slate-500">No service centres match this filter.</div>
                )}
              </div>
            )}
          </div>

          <div className="public-crisis-map mt-6 h-80 overflow-hidden rounded-2xl border border-slate-200 shadow-sm">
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
        </section>

        {/* How It Works */}
        <section className="border-t border-slate-200 pt-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">What happens next</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">A clear path from request to response</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Submitting a request shares your information with authorised coordinators for review. It does not guarantee that resources are immediately available.
          </p>
          <div className="mt-6 grid gap-6 md:grid-cols-3">
            {[
              { n: 1, t: 'Tell us what happened', d: 'Share the help needed and select your location on the map.' },
              { n: 2, t: 'A coordinator reviews it', d: 'A person checks urgency and available options.' },
              { n: 3, t: 'Track any updates', d: 'Use your request ID to see the latest status.' },
            ].map((s) => (
              <div className="flex items-start gap-3.5" key={s.n}>
                <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  {s.n}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">{s.t}</h3>
                  <p className="mt-1 text-sm text-slate-500">{s.d}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Safety Guidance Modal (Clean light theme) */}
      {selectedAlert && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="safety-guidance-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelectedAlert(null);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 text-slate-800 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">{selectedAlert.region}</p>
                <h2 id="safety-guidance-title" className="mt-1 text-xl font-bold text-slate-900">{selectedAlert.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAlert(null)}
                aria-label={t('close')}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-lg font-semibold text-slate-600 hover:bg-slate-100"
              >
                ×
              </button>
            </div>
            <p className="mt-3 text-sm text-slate-600">{selectedAlert.message}</p>
            <h3 className="mt-5 text-sm font-bold text-slate-900">{t('safetyGuidance')}</h3>
            <div className="mt-2.5 space-y-2.5">
              {(selectedAlert.safetyGuidance || 'Stay away from danger, follow local authority instructions, and move to an approved shelter if advised.')
                .split('\n')
                .filter(Boolean)
                .map((step, index) => (
                  <div key={`${step}-${index}`} className="flex gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                      {index + 1}
                    </span>
                    <p className="text-sm text-slate-700">{step}</p>
                  </div>
                ))}
            </div>
            <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
              <p className="font-bold">Sri Lanka emergency hotlines</p>
              <p className="mt-0.5 text-xs">Police: 119 · Ambulance / Suwa Seriya: 1990 · Disaster Management: 117</p>
            </div>
          </div>
        </div>
      )}

      <AiSupportDrawer />

      {/* Clean Minimal Footer */}
      <footer className="mt-16 border-t border-slate-200 bg-slate-50/70 py-8 text-slate-600">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-900 text-white">
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            </div>
            Human Aid
            <span className="font-normal text-slate-400">· Humanitarian assistance coordination prototype</span>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-500">
            <a href="#shelters" className="hover:text-slate-900">Find a Shelter</a>
            <a href="#safety-alerts" className="hover:text-slate-900">Safety Alerts</a>
            <a href="#track-request" className="hover:text-slate-900">Track Request</a>
            <span className="text-slate-400">University project · No live services connected</span>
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