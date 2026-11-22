import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';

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
  totalCapacity: number;
  currentOccupancy: number;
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
const triageTags = ['Medical Emergency', 'Trapped', 'Need Evacuation', 'No Food/Water', 'Need Shelter'];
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
  html: '<div class="p-4"><div class="h-7 w-7 rounded-full border-2 border-white bg-[#0f4a66] shadow-lg"></div></div>',
  iconSize: [60, 60],
  iconAnchor: [30, 30],
});

// Fix default Leaflet marker icons in Vite
const iconDefault = L.Icon.Default.prototype as L.Icon.Default & { _getIconUrl?: () => string };
delete iconDefault._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// Presentation only: enlarges Leaflet's zoom buttons so they are easy to hit under stress (Fitts's Law).
const largeMapControlsCss = `
  .leaflet-touch .leaflet-control-zoom a { width: 52px; height: 52px; line-height: 52px; font-size: 28px; color: #0f172a; }
  .leaflet-touch .leaflet-bar { border: 2px solid #334155; }
  .crisis-map .leaflet-tile-pane { filter: brightness(0.6) invert(1) contrast(3) hue-rotate(200deg) saturate(0.3); }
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

  return position ? <Marker position={position} icon={forgivingMarkerIcon} /> : null;
};

const MapController = ({ onMapReady }: { onMapReady: (map: L.Map) => void }) => {
  const map = useMap();

  useEffect(() => {
    onMapReady(map);
  }, [map, onMapReady]);

  return null;
};

// --- Presentational helpers (no state, no logic) ---
const CheckIcon = ({ className = 'h-6 w-6' }: { className?: string }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.5" d="M5 13l4 4L19 7" />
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
      className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-xl font-extrabold text-white ${
        done ? 'bg-green-800' : 'bg-[#0f4a66]'
      }`}
      aria-hidden="true"
    >
      {done ? <CheckIcon className="h-6 w-6" /> : number}
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-xl font-extrabold leading-tight text-slate-900 sm:text-2xl">
          <span className="sr-only">Step {number}: </span>
          {title}
        </h3>
        <span className={`text-sm font-bold ${badge === 'Required' ? 'text-[#0f4a66]' : 'text-slate-700'}`}>{badge}</span>
      </div>
      <p className="mt-0.5 text-base text-slate-800">{hint}</p>
    </div>
  </div>
);

const fieldClasses =
  'w-full rounded-xl border-2 border-slate-500 bg-white px-4 text-lg font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-600 focus:border-[#0f4a66] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#0f4a66]/30';

export default function CrisisReportingDashboard() {
  const { userRole } = useAuth();
  // --- Form & Map State ---
  const [position, setPosition] = useState<L.LatLng | null>(null);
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

  const [formData, setFormData] = useState<AssistanceRequestForm>({
    title: '',
    description: '',
    crisisType: 'Flood',
    severity: '0',
    contactNumber: '',
  });

  // --- Shelter State ---
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [isLoadingShelters, setIsLoadingShelters] = useState(true);

  useEffect(() => {
    if (isLocationFallback) {
      locationFallbackInputRef.current?.focus();
    }
  }, [isLocationFallback]);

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

  // --- Fetch Shelters (Unauthenticated GET) ---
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
        map?.flyTo(currentPosition, 16);
        setFeedback(null);
      },
      () => {
        setIsLocationFallback(true);
        setFeedback({
          message: 'Unable to access your location. Please allow location access or select a location on the map.',
          type: 'error',
        });
      },
    );
  };

  // --- Form Submit (Unauthenticated POST) ---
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

    const payload = {
      title: `${formData.crisisType} - Auto Generated`,
      description: [selectedTriageTags.join(', '), formData.description.trim()].filter(Boolean).join('\n\n'),
      crisisType: formData.crisisType,
      severity: severityNames[formData.severity] ?? 'Low',
      latitude: position.lat,
      longitude: position.lng,
      contactNumber: formData.contactNumber.trim() || null,
      status: 'Pending',
    };

    try {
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
      setTrackingError('Enter a valid request ID in GUID format.');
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

  // --- Helper: Semantic Shelter Badges (AAA-contrast text colours) ---
  const getOccupancyBadge = (current: number, total: number) => {
    if (total === 0 || current >= total) {
      return (
        <span className="inline-flex items-center px-3 py-1.5 rounded-full text-sm font-bold bg-red-50 text-red-900 border-2 border-red-800">
          <span className="w-2 h-2 rounded-full bg-red-800 mr-2"></span>
          Full
        </span>
      );
    }
    const ratio = current / total;
    if (ratio >= 0.8) {
      return (
        <span className="inline-flex items-center px-3 py-1.5 rounded-full text-sm font-bold bg-orange-50 text-orange-950 border-2 border-orange-800">
          <span className="w-2 h-2 rounded-full bg-orange-800 mr-2"></span>
          Near capacity
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-3 py-1.5 rounded-full text-sm font-bold bg-green-50 text-green-950 border-2 border-green-800">
        <span className="w-2 h-2 rounded-full bg-green-800 mr-2"></span>
        Available
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-base text-slate-900">
      <style>{largeMapControlsCss}</style>

      {/* Top Navigation */}
      <header className="bg-white border-b-2 border-slate-300 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-8">
            <div className="flex items-center font-bold text-xl tracking-tight text-slate-900">
              <div className="w-8 h-8 bg-[#0f4a66] rounded-md mr-2 flex items-center justify-center text-white">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"></path></svg>
              </div>
              Human Aid
            </div>
          </div>
          <div className="flex items-center space-x-4 text-base font-semibold text-slate-800">
            <span className="hidden sm:inline hover:text-slate-900 cursor-pointer">Aa Larger text</span>
            <span className="hidden sm:inline hover:text-slate-900 cursor-pointer">English ▾</span>
            <a href="/login" className="px-4 py-2 text-slate-900 bg-white border-2 border-slate-600 rounded-lg hover:bg-slate-100 transition-colors flex items-center">
              Staff Sign In <span className="ml-2">→</span>
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-12">

        {/* Hero: compact. Headline + safety note side by side so the form starts above the fold. */}
        <section className="mx-auto max-w-6xl">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.15fr_1fr] lg:items-end">
            <div>
              <p className="mb-2 text-sm font-bold uppercase tracking-widest text-[#0f4a66]">Humanitarian Assistance</p>
              <h1 className="text-3xl font-extrabold leading-tight text-slate-900 sm:text-4xl lg:text-5xl">
                Help is available.<br className="hidden sm:block" /> Tell us what you need.
              </h1>
              <p className="mt-3 max-w-xl text-lg text-slate-800">
                Send a request for medical support, food, water, shelter, transport or rescue. You do not need an account to ask for help.
              </p>
            </div>
            <p className="flex items-start rounded-xl border border-amber-800 bg-amber-50 p-4 text-base font-semibold text-amber-950">
              <svg className="mr-3 mt-0.5 h-6 w-6 flex-shrink-0 text-amber-900" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>
              If someone is in immediate danger, contact your local emergency services. Human Aid does not replace emergency services.
            </p>
          </div>

          {/* Only needed when the form is below the fold (phones / tablets) */}
          <button
            type="button"
            className="mt-5 flex min-h-[64px] w-full items-center justify-between rounded-xl bg-[#0f4a66] px-5 text-left text-white transition-colors hover:bg-[#0c3d55] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#0f4a66]/40 focus-visible:ring-offset-2 lg:hidden"
            onClick={() => document.getElementById('report-form')?.scrollIntoView({ behavior: 'smooth' })}
          >
            <span>
              <span className="block text-xl font-extrabold leading-tight">Get Help</span>
              <span className="block text-base">Start an assistance request</span>
            </span>
            <svg className="h-6 w-6 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 14l-7 7m0 0l-7-7m7 7V3"></path></svg>
          </button>

          <div className="hidden">
            <a href="#shelters" className="flex items-center p-5 hover:bg-slate-50 rounded-xl transition-colors group">
              <div className="w-12 h-12 bg-green-50 text-green-600 rounded-xl flex items-center justify-center mr-4">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"></path></svg>
              </div>
              <div className="flex-1">
                <h3 className="font-bold text-slate-900 group-hover:text-[#026aa2] transition-colors">Find a Shelter</h3>
                <p className="text-sm text-slate-500">View sample capacity and access details</p>
              </div>
            </a>
            <a href="#" className="flex items-center p-5 hover:bg-slate-50 rounded-xl transition-colors group">
              <div className="flex-1">
                <h3 className="font-bold text-slate-900 group-hover:text-[#026aa2] transition-colors">View Safety Alerts</h3>
                <p className="text-sm text-slate-500">Read verified guidance for affected areas</p>
              </div>
            </a>
            <a href="#" className="flex items-center p-5 hover:bg-slate-50 rounded-xl transition-colors group">
              <div className="flex-1">
                <h3 className="font-bold text-slate-900 group-hover:text-[#026aa2] transition-colors">Track My Request</h3>
                <p className="text-sm text-slate-500">Use your reference and verification details</p>
              </div>
            </a>
          </div>
        </section>

        <section id="track-request" aria-labelledby="track-request-heading" className="mx-auto max-w-6xl rounded-2xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
          <div className="max-w-3xl">
            <h2 id="track-request-heading" className="text-2xl font-extrabold text-slate-900 sm:text-3xl">
              Track Your Request
            </h2>
            <p className="mt-1 text-lg text-slate-800">
              Enter the request ID shown after you submit your SOS request.
            </p>
            <form onSubmit={handleTrackRequest} className="mt-5 flex flex-col gap-3 sm:flex-row">
              <label className="sr-only" htmlFor="trackingId">Request ID</label>
              <input
                id="trackingId"
                type="text"
                autoComplete="off"
                value={trackingId}
                onChange={(event) => setTrackingId(event.target.value)}
                placeholder="Request ID (GUID)"
                className={`${fieldClasses} min-h-14 font-mono`}
              />
              <button
                type="submit"
                disabled={isTracking}
                className="min-h-14 flex-shrink-0 rounded-xl bg-[#0f4a66] px-6 text-lg font-extrabold text-white hover:bg-[#0c3d55] disabled:cursor-wait disabled:bg-slate-600"
              >
                {isTracking ? 'Looking up...' : 'Track request'}
              </button>
            </form>

            {isTracking && (
              <p role="status" className="mt-4 flex items-center gap-3 text-base font-semibold text-slate-800">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-[#0f4a66]" aria-hidden="true" />
                Looking up your request...
              </p>
            )}
            {trackingError && (
              <p role="alert" className="mt-4 rounded-lg border border-red-800 bg-red-50 px-4 py-3 font-semibold text-red-950">
                {trackingError}
              </p>
            )}

            {trackedRequest && (
              <div className="mt-6 border-t border-slate-300 pt-5">
                <h3 className="text-xl font-extrabold text-slate-900">{trackedRequest.title}</h3>
                <p className="mt-1 text-base text-slate-800">
                  {trackedRequest.crisisType} · {trackedRequest.severity} severity
                  {trackedRequest.createdAt && ` · Submitted ${new Date(trackedRequest.createdAt).toLocaleString()}`}
                </p>
                <ol aria-label="Request progress" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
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
                        className={`rounded-lg border-2 px-2 py-3 text-center text-sm font-bold ${
                          isCurrent
                            ? 'border-[#0f4a66] bg-[#0f4a66] text-white'
                            : isComplete
                              ? 'border-green-800 bg-green-50 text-green-950'
                              : 'border-slate-300 bg-slate-50 text-slate-700'
                        }`}
                      >
                        <span className="block text-xs">{isComplete ? 'Complete' : isCurrent ? 'Current' : `Step ${index + 1}`}</span>
                        {step.label}
                      </li>
                    );
                  })}
                </ol>

                {trackedRequest.hasFeedback ? (
                  <p role="status" className="mt-6 rounded-lg border border-green-800 bg-green-50 px-4 py-3 font-bold text-green-950">
                    Thank you for your feedback.
                  </p>
                ) : trackedRequest.status === 'Resolved' || trackedRequest.status === 'Closed' ? (
                  <form onSubmit={handleSubmitRequestFeedback} className="mt-6 space-y-4 rounded-xl bg-slate-50 p-4">
                    <h4 className="text-lg font-extrabold text-slate-900">How was the assistance you received?</h4>
                    <fieldset>
                      <legend className="mb-2 font-semibold text-slate-800">Rate your experience (1 to 5 stars)</legend>
                      <div className="flex gap-2">
                        {[1, 2, 3, 4, 5].map((rating) => (
                          <button
                            key={rating}
                            type="button"
                            aria-label={`${rating} ${rating === 1 ? 'star' : 'stars'}`}
                            aria-pressed={feedbackRating === rating}
                            onClick={() => setFeedbackRating(rating)}
                            className={`min-h-12 min-w-12 rounded-lg border-2 text-3xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#0f4a66]/30 ${
                              feedbackRating >= rating
                                ? 'border-amber-700 bg-amber-50 text-amber-700'
                                : 'border-slate-400 bg-white text-slate-500'
                            }`}
                          >
                            ★
                          </button>
                        ))}
                      </div>
                    </fieldset>
                    <div>
                      <label htmlFor="feedbackComment" className="mb-1 block font-semibold text-slate-800">
                        Comment <span className="font-normal">(optional)</span>
                      </label>
                      <textarea
                        id="feedbackComment"
                        rows={3}
                        maxLength={1000}
                        value={feedbackComment}
                        onChange={(event) => setFeedbackComment(event.target.value)}
                        className={`${fieldClasses} py-3`}
                        placeholder="Share anything that could help us improve."
                      />
                    </div>
                    {feedbackError && (
                      <p role="alert" className="rounded-lg border border-red-800 bg-red-50 px-4 py-3 font-semibold text-red-950">
                        {feedbackError}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={feedbackRating < 1 || isSubmittingFeedback}
                      className="min-h-12 rounded-xl bg-green-800 px-5 py-3 font-extrabold text-white hover:bg-green-900 disabled:cursor-not-allowed disabled:bg-slate-500"
                    >
                      {isSubmittingFeedback ? 'Submitting feedback...' : 'Submit feedback'}
                    </button>
                  </form>
                ) : null}
              </div>
            )}
          </div>
        </section>

        {/* Request form.
            Desktop: split view. LEFT = Step 1 (location, stays in view). RIGHT = Steps 2-4 + send bar.
            Mobile: one column, same order, send bar floats at the bottom. */}
        <section id="report-form" className="mx-auto max-w-6xl scroll-mt-20">
          <div className="mb-5">
            <h2 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">Submit an Assistance Request</h2>
            <p className="mt-1 text-lg text-slate-800">
              Work through the steps in order. <strong>Only Step 1 is required.</strong>
            </p>
          </div>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">

            {/* LEFT: STEP 1 WHERE (the only mandatory input) */}
            <div
              role="group"
              aria-label="Step 1: Where are you?"
              className="space-y-4 rounded-2xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6 lg:[@media(min-height:820px)]:sticky lg:[@media(min-height:820px)]:top-20"
            >
              <StepHeader
                number={1}
                title="Where are you?"
                hint="Tap the button. Your phone will find you."
                badge="Required"
                done={!!position}
              />

              <button
                type="button"
                onClick={handleUseMyLocation}
                className="flex min-h-[80px] w-full items-center justify-center gap-3 rounded-xl bg-[#0f4a66] px-6 py-4 text-xl font-extrabold text-white shadow-md transition-colors hover:bg-[#0c3d55] active:bg-[#0a3347] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#0f4a66]/40 focus-visible:ring-offset-2"
              >
                <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
                Use My Location
              </button>

              <div className="flex items-center gap-3 text-sm font-bold uppercase tracking-wider text-slate-700" aria-hidden="true">
                <span className="h-px flex-1 bg-slate-300" />
                {isLocationFallback ? 'Type where you are' : 'or choose on the map'}
                <span className="h-px flex-1 bg-slate-300" />
              </div>

              {isLocationFallback ? (
                <input
                  ref={locationFallbackInputRef}
                  type="text"
                  placeholder="Type your city, street, or landmark..."
                  aria-label="Location"
                  value={locationSearch}
                  onChange={(event) => setLocationSearch(event.target.value)}
                  className="h-16 w-full rounded-xl border-2 border-amber-800 bg-amber-50 px-4 text-lg font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-amber-700/40"
                />
              ) : (
                <div className="space-y-3">
                  <input
                    type="text"
                    placeholder="Search for a city, street, or landmark..."
                    aria-label="Search map location"
                    value={locationSearch}
                    onChange={(event) => setLocationSearch(event.target.value)}
                    className={`${fieldClasses} h-14`}
                  />
                  <div className="crisis-map relative isolate z-0 h-[320px] overflow-hidden rounded-xl border-2 border-slate-500 bg-slate-100 sm:h-[380px]">
                    <MapContainer center={defaultCenter} zoom={7} className="h-full w-full">
                      <TileLayer
                        attribution='&copy; OpenStreetMap contributors'
                        url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
                      />
                      <MapController onMapReady={setMap} />
                      <LocationMarker position={position} setPosition={setPosition} />
                    </MapContainer>
                  </div>
                </div>
              )}

              {/* Always-visible confirmation of what the system knows */}
              <div
                aria-live="polite"
                className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-lg font-bold ${
                  position
                    ? 'border-green-800 bg-green-50 text-green-950'
                    : 'border-amber-800 bg-amber-50 text-amber-950'
                }`}
              >
                {position ? <CheckIcon className="h-6 w-6 flex-shrink-0" /> : null}
                <span>
                  Location:{' '}
                  {position ? (
                    <span>{position.lat.toFixed(4)}, {position.lng.toFixed(4)}</span>
                  ) : (
                    <span>Click map to set</span>
                  )}
                </span>
              </div>
            </div>

            {/* RIGHT: STEPS 2-4 + SEND. "contents" on mobile so the send bar sticks relative to the whole form. */}
            <div className="contents lg:block lg:space-y-4">
              <div className="divide-y divide-slate-200 rounded-2xl border border-slate-300 bg-white shadow-sm">

                {/* STEP 2: WHAT */}
                <div role="group" aria-label="Step 2: What do you need?" className="space-y-4 p-5 sm:p-6">
                  <StepHeader
                    number={2}
                    title="What do you need?"
                    hint="Tap everything that applies."
                    badge="Optional"
                    done={selectedTriageTags.length > 0}
                  />
                  <span className="sr-only">What do you need help with?</span>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label="Emergency triage needs">
                    {triageTags.map((tag) => {
                      const isSelected = selectedTriageTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => handleTriageTag(tag)}
                          className={`flex min-h-[68px] w-full items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-lg font-bold leading-snug transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-[#0f4a66]/40 focus-visible:ring-offset-2 sm:last:col-span-2 ${
                            isSelected
                              ? 'border-[#0f4a66] bg-[#0f4a66] text-white'
                              : 'border-slate-500 bg-white text-slate-900 hover:bg-slate-100'
                          }`}
                        >
                          <span
                            className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md border-2 ${
                              isSelected ? 'border-white bg-white text-[#0f4a66]' : 'border-slate-600 bg-white'
                            }`}
                            aria-hidden="true"
                          >
                            {isSelected ? <CheckIcon className="h-5 w-5" /> : null}
                          </span>
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* STEP 3: DETAILS */}
                <div role="group" aria-label="Step 3: Tell us more" className="space-y-5 p-5 sm:p-6">
                  <StepHeader
                    number={3}
                    title="Tell us more"
                    hint="Pick the closest match. Skip what you are unsure about."
                    badge="Optional"
                    done={false}
                  />

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="crisisType" className="mb-1.5 block text-base font-extrabold text-slate-900">Crisis Type</label>
                      <select
                        id="crisisType" name="crisisType"
                        className={`${fieldClasses} h-14`}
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
                      <label htmlFor="severity" className="mb-1.5 block text-base font-extrabold text-slate-900">Estimated Severity</label>
                      <select
                        id="severity" name="severity"
                        className={`${fieldClasses} h-14`}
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
                    <label htmlFor="description" className="mb-1.5 block text-base font-extrabold text-slate-900">
                      Additional Details <span className="font-semibold text-slate-700">(Optional)</span>
                    </label>
                    <input
                      id="description" name="description" type="text"
                      className={`${fieldClasses} h-14`}
                      placeholder="Add any other important details..."
                      value={formData.description} onChange={handleInputChange}
                    />
                  </div>
                </div>

                {/* STEP 4: CONTACT */}
                <div role="group" aria-label="Step 4: How can we reach you?" className="space-y-4 p-5 sm:p-6">
                  <StepHeader
                    number={4}
                    title="How can we reach you?"
                    hint="So a coordinator can call if they need more information."
                    badge="Optional"
                    done={!!formData.contactNumber.trim()}
                  />
                  <div>
                    <label htmlFor="contactNumber" className="mb-1.5 block text-base font-extrabold text-slate-900">
                      Emergency Contact Number <span className="font-semibold text-slate-700">(Optional)</span>
                    </label>
                    <input
                      id="contactNumber" name="contactNumber" type="tel" inputMode="tel" autoComplete="tel"
                      className={`${fieldClasses} h-16 text-xl`}
                      placeholder="Example: +94 77 123 4567"
                      value={formData.contactNumber} onChange={handleInputChange}
                    />
                    <p className="mt-2 text-sm text-slate-800">Provided to response coordinators only.</p>
                  </div>
                </div>
              </div>

              {/* SEND: slim floating card, always within thumb reach */}
              <div className="sticky bottom-3 z-40 space-y-2 rounded-2xl border border-slate-300 bg-white p-3 shadow-[0_8px_30px_rgba(15,23,42,0.2)]">
                {feedback && (
                  <div
                    role={feedback.type === 'error' ? 'alert' : 'status'}
                    className={`rounded-lg border px-3 py-2 text-base font-bold leading-snug ${
                      feedback.type === 'success'
                        ? 'border-green-800 bg-green-50 text-green-950'
                        : 'border-red-800 bg-red-50 text-red-950'
                    }`}
                  >
                    {feedback.message}
                    {feedback.type === 'success' && submittedRequestId && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm">Request ID: {submittedRequestId}</span>
                        <button
                          type="button"
                          onClick={handleCopyRequestId}
                          className="rounded-md border border-green-900 px-3 py-1 text-sm font-extrabold underline hover:bg-green-100"
                        >
                          Copy ID
                        </button>
                        {copyMessage && <span className="text-sm font-semibold">{copyMessage}</span>}
                      </div>
                    )}
                  </div>
                )}

                {confirmMissingContact && (
                  <div role="alert" className="rounded-lg border border-amber-800 bg-amber-50 px-3 py-2 text-base font-bold leading-snug text-amber-950">
                    No contact number entered. Add one in Step 4, or tap again to send without it.
                  </div>
                )}

                <div className="text-base font-bold text-slate-900 lg:hidden">
                  Location:{' '}
                  {position ? (
                    <span className="text-green-900">{position.lat.toFixed(4)}, {position.lng.toFixed(4)}</span>
                  ) : (
                    <span className="text-red-900">Click map to set</span>
                  )}
                </div>

                <button
                  type="submit" disabled={isSubmitting}
                  className={`min-h-[72px] w-full rounded-xl bg-green-800 px-5 py-3 text-xl font-extrabold leading-snug text-white shadow-md transition-colors hover:bg-green-900 focus:outline-none focus-visible:ring-4 focus-visible:ring-green-800/40 focus-visible:ring-offset-2 disabled:cursor-wait disabled:bg-slate-600 ${confirmMissingContact ? 'ring-4 ring-amber-600 ring-offset-2' : ''}`}
                >
                  {isSubmitting ? 'Submitting...' : confirmMissingContact ? 'Submit without contact info? (Tap again to confirm)' : 'Submit Request'}
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Safety Alert Banner (moved below the form: useful, but not a decision the user must make first) */}
        <section className="mx-auto max-w-6xl">
          <div className="bg-orange-50 border-2 border-orange-800 rounded-2xl p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start">
              <div className="p-2 bg-orange-100 text-orange-900 rounded-lg mr-4 mt-1 md:mt-0">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>
              </div>
              <div>
                <p className="text-sm font-bold text-orange-950 tracking-wider uppercase mb-1">Verified Sample Alert • High</p>
                <h3 className="text-xl font-bold text-slate-900">Flood warning for low-lying areas near Kelani River</h3>
                <p className="text-slate-900 text-base mt-1">Avoid flooded roads and move essential items to a higher level. Follow instructions from local authorities.</p>
              </div>
            </div>
            <button className="whitespace-nowrap min-h-[56px] px-5 py-3 bg-white border-2 border-slate-700 rounded-xl text-base font-bold text-slate-900 hover:bg-slate-100">
              View safety guidance
            </button>
          </div>
        </section>

        {/* Process Indicators */}
        <section className="mx-auto max-w-6xl py-8 border-t-2 border-slate-300">
          <p className="text-sm font-bold text-[#0f4a66] tracking-widest uppercase mb-3">What happens next</p>
          <h2 className="text-3xl font-extrabold text-slate-900 mb-3">A clear path from request to response</h2>
          <p className="text-slate-800 mb-8">Submitting a request shares your information with authorised coordinators for review. It does not guarantee that resources are immediately available.</p>
          <div className="grid gap-6 md:grid-cols-3">
            {[
              { n: 1, t: 'Tell us what happened', d: 'Share the help needed and select your location on the map.' },
              { n: 2, t: 'A coordinator reviews it', d: 'A person checks urgency and available options.' },
              { n: 3, t: 'Track any updates', d: 'Use your request ID to see the latest status.' },
            ].map((s) => (
              <div className="flex" key={s.n}>
                <div className="w-11 h-11 bg-[#0f4a66] text-white font-extrabold rounded-full flex items-center justify-center flex-shrink-0 mt-1">{s.n}</div>
                <div className="ml-5">
                  <h3 className="font-bold text-slate-900 text-xl">{s.t}</h3>
                  <p className="text-slate-800 text-base mt-1">{s.d}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Public Shelter Feed */}
        <section id="shelters" className="py-6 border-t-2 border-slate-300">
          <div className="flex justify-between items-end mb-8">
            <div>
              <p className="text-sm font-bold text-[#0f4a66] tracking-widest uppercase mb-2">Sample Information</p>
              <h2 className="text-3xl font-extrabold text-slate-900">Nearby shelters and service points</h2>
            </div>
            <a href="#" className="hidden md:flex items-center text-base font-bold text-[#0f4a66] underline hover:text-[#0c3d55]">
              View all shelters <span className="ml-1">→</span>
            </a>
          </div>

          {isLoadingShelters ? (
            <div className="text-slate-800 font-medium">Loading safe shelter locations...</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {shelters.length === 0 ? (
                <div className="col-span-full text-slate-800">No active shelters found in the region.</div>
              ) : (
                shelters.slice(0, 3).map(shelter => {
                  const availableBeds = Math.max(0, shelter.totalCapacity - shelter.currentOccupancy);
                  return (
                    <div key={shelter.id} className="bg-white rounded-2xl border-2 border-slate-400 p-6 flex flex-col justify-between">
                      <div>
                        <div className="flex justify-between items-start mb-6">
                          {getOccupancyBadge(shelter.currentOccupancy, shelter.totalCapacity)}
                          <span className="text-sm text-slate-700 font-medium">Updated just now</span>
                        </div>
                        <h3 className="font-bold text-xl text-slate-900">{shelter.name}</h3>
                        <p className="text-slate-800 text-base mt-2 flex items-start">
                          <svg className="w-5 h-5 mr-1.5 mt-0.5 text-slate-700 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
                          {shelter.location || shelter.gps || 'Location coordinates on map'}
                        </p>
                      </div>
                      <div className="mt-8 pt-4 border-t-2 border-slate-200">
                        <p className="text-base text-slate-800">
                          <span className="font-bold text-slate-900">{availableBeds} places</span> shown in this fictional sample
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>
      </main>

      <nav aria-label="Secondary navigation" className="border-t-2 border-slate-300 bg-white px-4 py-5">
        <div className="mx-auto flex max-w-7xl flex-wrap justify-center gap-x-8 gap-y-2 text-base font-bold text-slate-900">
          <a href="#shelters" className="py-2 underline hover:text-[#0f4a66]">Find a Shelter</a>
          <a href="#" className="py-2 underline hover:text-[#0f4a66]">View Safety Alerts</a>
          <a href="#track-request" className="py-2 underline hover:text-[#0f4a66]">Track My Request</a>
        </div>
      </nav>

      {/* Footer (light theme, AAA contrast) */}
      <footer className="bg-slate-100 border-t-2 border-slate-300 text-slate-900 py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row justify-between items-center gap-6">
          <div>
            <div className="flex items-center font-bold text-xl text-slate-900 mb-2">
              <div className="w-6 h-6 bg-[#0f4a66] rounded flex items-center justify-center text-white mr-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"></path></svg>
              </div>
              Human Aid
            </div>
            <p className="text-sm text-slate-800">Humanitarian assistance coordination prototype</p>
          </div>
          <div className="flex flex-wrap justify-center gap-6 text-base font-bold">
            <a href="#" className="underline hover:text-[#0f4a66] transition-colors">Privacy</a>
            <a href="#" className="underline hover:text-[#0f4a66] transition-colors">Accessibility</a>
            <a href="#" className="underline hover:text-[#0f4a66] transition-colors">Help</a>
            <span className="font-medium text-slate-800">University project • No live services connected</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
