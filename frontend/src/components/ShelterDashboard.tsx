import { useCallback, useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import axios from 'axios';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { GeoSearchControl, OpenStreetMapProvider } from 'leaflet-geosearch';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import 'leaflet/dist/leaflet.css';
import 'leaflet-geosearch/dist/geosearch.css';
import axiosClient from '../api/axiosClient';
import { countUnresolvedCriticalRequests } from '../utils/requestStatus';
import {
  initialMapLayerVisibility,
  MapLayerToggles,
  OperationalMapOverlays,
  RoutePolyline,
  getRequestMarkerIcon,
  shelterMarkerIcon,
  type CalculatedRoute,
  type MapLayerKey,
  type MapLayerVisibility,
  type MapOperationalZone,
  type MapServiceCentre,
} from './OperationalMapLayers';
import { useAuth } from '../context/AuthContext';
import '../context/useTheme';

interface Shelter {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  totalCapacity: number;
  currentOccupancy: number;
  contactNumber: string;
  facilities: string | null;
  isWheelchairAccessible: boolean;
  hasMedicalSupport: boolean;
  isFamilyFriendly: boolean;
  serviceAvailability: string;
  isActive: boolean;
  isFull: boolean;
}

interface ShelterFormData {
  name: string;
  latitude: string;
  longitude: string;
  totalCapacity: string;
  currentOccupancy: string;
  contactNumber: string;
  managerEmail: string;
  facilities: string;
  isWheelchairAccessible: boolean;
  hasMedicalSupport: boolean;
  isFamilyFriendly: boolean;
  serviceAvailability: string;
}

interface CriticalRequest {
  id: string;
  title: string;
  severity: number;
  latitude: number;
  longitude: number;
  status: number | string;
}

interface ShelterAllocation {
  id: number;
  shelterId: number;
  assistanceRequestId?: string | null;
  householdName: string;
  peopleCount: number;
  specialNeeds: string;
  allocatedAt: string;
  checkedOutAt?: string | null;
}

interface ShelterSupplyRequest {
  id: number;
  shelterId: number;
  resourceCategory: string;
  quantityNeeded: number;
  urgency: string;
  notes: string;
  status: string;
  requestedBy: string;
  createdAt: string;
}

interface ShelterManagerSuggestion {
  name: string;
  email: string;
  role: string;
  source: 'Staff' | 'Partner';
}

interface AdminUserContact {
  id: string;
  email: string | null;
  userName: string | null;
  role: string;
  isActive: boolean;
}

interface PartnerContact {
  id: string;
  name: string;
  contactPerson: string;
  contactEmail: string;
  isActive: boolean;
}

const initialFormData: ShelterFormData = {
  name: '',
  latitude: '',
  longitude: '',
  totalCapacity: '',
  currentOccupancy: '',
  contactNumber: '',
  managerEmail: '',
  facilities: '',
  isWheelchairAccessible: false,
  hasMedicalSupport: false,
  isFamilyFriendly: false,
  serviceAvailability: 'Open 24/7',
};

const inputClass =
  'w-full rounded-full border border-[var(--line-btn)] bg-[var(--surface-2)] px-4 py-2.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';
const textareaClass =
  'w-full rounded-2xl border border-[var(--line-btn)] bg-[var(--surface-2)] p-3.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';

const registrationMarkerIcon = L.divIcon({
  className: 'registration-location-marker',
  html: '<span></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

const shelterPluginStyles = `
  .registration-location-marker { background: transparent; border: 0; }
  .registration-location-marker span {
    display: block;
    width: 20px;
    height: 20px;
    border: 3px solid var(--surface);
    border-radius: 9999px;
    background: var(--primary);
    box-shadow: 0 0 0 4px rgba(20, 184, 166, 0.3), var(--popup-shadow);
  }
  .shelters-map .leaflet-control-geosearch form {
    border: 1px solid var(--line-btn) !important;
    background: var(--surface) !important;
    border-radius: 9999px !important;
    box-shadow: var(--shadow) !important;
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
    overflow: hidden;
  }
  .shelters-map .leaflet-control-geosearch form input {
    height: 36px !important;
    color: var(--tx-head) !important;
    background: transparent !important;
    font-size: 12px !important;
    padding-left: 14px !important;
  }
  .shelters-map .leaflet-control-geosearch form input::placeholder {
    color: var(--tx-faint) !important;
  }
  .shelters-map .leaflet-control-geosearch .results {
    margin-top: 6px;
    border: 1px solid var(--line) !important;
    border-radius: 16px !important;
    background: var(--surface) !important;
    color: var(--tx-body) !important;
    box-shadow: var(--popup-shadow) !important;
    backdrop-filter: blur(16px);
    overflow: hidden;
  }
  .shelters-map .leaflet-control-geosearch .results > * {
    border-bottom: 1px solid var(--line-soft) !important;
    padding: 8px 12px !important;
    font-size: 12px !important;
  }
  .shelters-map .leaflet-control-geosearch .results > *:hover,
  .shelters-map .leaflet-control-geosearch .results > *.active {
    background: var(--hover) !important;
    color: var(--tx-head) !important;
  }
  .shelters-map .leaflet-control-geosearch a.reset {
    color: var(--tx-muted) !important;
    background: transparent !important;
    border: 0 !important;
    line-height: 36px !important;
  }
`;

export async function deleteShelter(id: number) {
  const token = localStorage.getItem('jwt');
  return axiosClient.delete(`/Shelters/${id}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
}

export default function ShelterDashboard() {
  const { userRole } = useAuth();
  const isShelterManager = userRole.toLowerCase() === 'sheltermanager';

  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [formData, setFormData] = useState<ShelterFormData>(initialFormData);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [criticalRequestsCount, setCriticalRequestsCount] = useState(0);
  const [registrationLocation, setRegistrationLocation] = useState<[number, number] | null>(null);
  const [selectedShelter, setSelectedShelter] = useState<Shelter | null>(null);
  const [editShelter, setEditShelter] = useState<Shelter | null>(null);
  const [deleteShelterTarget, setDeleteShelterTarget] = useState<Shelter | null>(null);
  const [isDeletingShelter, setIsDeletingShelter] = useState(false);
  const [deleteShelterError, setDeleteShelterError] = useState<string | null>(null);
  const [deleteFeedback, setDeleteFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [allocationShelter, setAllocationShelter] = useState<Shelter | null>(null);
  const [allocations, setAllocations] = useState<ShelterAllocation[]>([]);
  const [allocationError, setAllocationError] = useState<string | null>(null);
  const [allocationForm, setAllocationForm] = useState({
    householdName: '',
    peopleCount: '1',
    assistanceRequestId: '',
    requiresWheelchair: false,
    requiresMedical: false,
  });
  const [supplyRequests, setSupplyRequests] = useState<ShelterSupplyRequest[]>([]);
  const [showSupplyReview, setShowSupplyReview] = useState(false);
  const [isLoadingSupplyRequests, setIsLoadingSupplyRequests] = useState(false);
  const [supplyReviewError, setSupplyReviewError] = useState<string | null>(null);
  const [updatingSupplyRequestId, setUpdatingSupplyRequestId] = useState<number | null>(null);
  const shelterMarkerRefs = useRef<Record<number, L.Marker | null>>({});
  const [routeRequests, setRouteRequests] = useState<CriticalRequest[]>([]);
  const [selectedRouteRequestId, setSelectedRouteRequestId] = useState('');
  const [mapServiceCentres, setMapServiceCentres] = useState<MapServiceCentre[]>([]);
  const [operationalZones, setOperationalZones] = useState<MapOperationalZone[]>([]);
  const [mapLayers, setMapLayers] = useState<MapLayerVisibility>(initialMapLayerVisibility);
  const [mapDataError, setMapDataError] = useState<string | null>(null);
  const [calculatedRoute, setCalculatedRoute] = useState<CalculatedRoute | null>(null);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [managerSuggestions, setManagerSuggestions] = useState<ShelterManagerSuggestion[]>([]);
  const [showManagerSuggestions, setShowManagerSuggestions] = useState(false);
  const [pickModeEnabled, setPickModeEnabled] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [registrationMap, setRegistrationMap] = useState<L.Map | null>(null);

  const fetchShelters = useCallback(async () => {
    try {
      if (isShelterManager) {
        const response = await axiosClient.get<Shelter>('/shelters/my-shelter');
        setShelters([response.data]);
      } else {
        const response = await axiosClient.get<Shelter[]>('/shelters');
        setShelters(response.data);
      }
      setErrorMessage(null);
    } catch (error: unknown) {
      console.error('Unable to load shelters:', error);
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        setErrorMessage('No shelter assigned yet. Please wait for the Coordinator to assign your facility.');
      } else {
        setErrorMessage('Unable to load shelters. Please try again later.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [isShelterManager]);

  useEffect(() => {
    void fetchShelters();
  }, [fetchShelters]);

  useEffect(() => {
    const fetchCriticalRequests = async () => {
      try {
        const response = await axiosClient.get<CriticalRequest[]>('/assistancerequests');
        const activeRequests = response.data.filter((request) =>
          typeof request.status === 'number'
            ? request.status !== 3 && request.status !== 4
            : !['resolved', 'closed'].includes(request.status.toLowerCase()));
        setRouteRequests(activeRequests);
        setSelectedRouteRequestId((current) =>
          activeRequests.some((request) => request.id === current)
            ? current
            : activeRequests[0]?.id ?? '');
        setCriticalRequestsCount(countUnresolvedCriticalRequests(response.data));
      } catch (error: unknown) {
        console.error('Unable to load critical request count:', error);
      }
    };

    void fetchCriticalRequests();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const fetchOperationalLayers = async () => {
      try {
        const [centresResponse, zonesResponse] = await Promise.all([
          axiosClient.get<MapServiceCentre[]>('/servicecentres', { signal: controller.signal }),
          axiosClient.get<MapOperationalZone[]>('/admin/crisis-events/map', { signal: controller.signal }),
        ]);
        if (controller.signal.aborted) return;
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
    const controller = new AbortController();
    const fetchManagerSuggestions = async () => {
      try {
        const [usersResult, partnersResult] = await Promise.all([
          axiosClient.get<AdminUserContact[]>('/admin/users', { signal: controller.signal }).catch(() => null),
          axiosClient.get<PartnerContact[]>('/partners', { signal: controller.signal }).catch(() => null),
        ]);
        if (controller.signal.aborted) return;

        const suggestions = new Map<string, ShelterManagerSuggestion>();
        usersResult?.data
          .filter((user) => user.isActive && user.email?.trim())
          .forEach((user) => {
            const email = user.email!.trim();
            suggestions.set(email.toLowerCase(), {
              name: user.userName?.trim() || email,
              email,
              role: user.role,
              source: 'Staff',
            });
          });
        partnersResult?.data
          .filter((partner) => partner.isActive && partner.contactEmail?.trim())
          .forEach((partner) => {
            const email = partner.contactEmail.trim();
            if (!suggestions.has(email.toLowerCase())) {
              suggestions.set(email.toLowerCase(), {
                name: partner.contactPerson?.trim() || partner.name,
                email,
                role: partner.name,
                source: 'Partner',
              });
            }
          });
        setManagerSuggestions(Array.from(suggestions.values()));
      } catch (error: unknown) {
        if (!axios.isCancel(error)) {
          console.error('Unable to load shelter manager suggestions:', error);
        }
      }
    };
    void fetchManagerSuggestions();
    return () => controller.abort();
  }, []);

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleCheckboxChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, checked } = event.target;
    setFormData((previous) => ({ ...previous, [name]: checked }));
  };

  const handleLocationSelected = useCallback((latitude: number, longitude: number) => {
    setRegistrationLocation([latitude, longitude]);
    setGpsStatus(null);
    setFormData((previous) => ({
      ...previous,
      latitude: latitude.toFixed(6),
      longitude: longitude.toFixed(6),
    }));
  }, []);

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS is not supported by this browser.');
      return;
    }
    setGpsStatus('Locating...');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        handleLocationSelected(latitude, longitude);
        registrationMap?.flyTo([latitude, longitude], Math.max(registrationMap.getZoom(), 15), { duration: 1.2 });
        if (position.coords.accuracy > 500) {
          const accuracyKm = (position.coords.accuracy / 1000).toFixed(1);
          setGpsStatus(`Approximate location (±${accuracyKm} km). Drag the pin or use Address Search for exact placement.`);
        } else {
          setGpsStatus('Current location selected.');
        }
      },
      (error) => {
        setGpsStatus(error.code === error.PERMISSION_DENIED
          ? 'Location permission was denied.'
          : 'Unable to determine your current location.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  };

  const managerQuery = formData.managerEmail.trim().toLowerCase();
  const filteredManagerSuggestions = managerSuggestions.filter((suggestion) =>
    !managerQuery ||
    suggestion.name.toLowerCase().includes(managerQuery) ||
    suggestion.email.toLowerCase().includes(managerQuery) ||
    suggestion.role.toLowerCase().includes(managerQuery));

  const handleInspectShelter = useCallback((shelter: Shelter) => {
    setSelectedShelter(shelter);
    document
      .querySelector('.shelters-map')
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const toggleMapLayer = (key: MapLayerKey) =>
    setMapLayers((current) => ({ ...current, [key]: !current[key] }));

  const calculateRouteToShelter = async (shelter: Shelter) => {
    const request = routeRequests.find((item) => item.id === selectedRouteRequestId);
    if (!request) {
      setRouteError('Select an open request before calculating a route.');
      return;
    }

    setIsCalculatingRoute(true);
    setRouteError(null);
    try {
      const response = await axiosClient.get<CalculatedRoute>('/routing/route', {
        params: {
          fromLat: request.latitude,
          fromLng: request.longitude,
          toLat: shelter.latitude,
          toLng: shelter.longitude,
        },
      });
      setCalculatedRoute(response.data);
    } catch (error: unknown) {
      console.error(`Unable to calculate route to shelter ${shelter.id}:`, error);
      setRouteError('Unable to calculate this route. Please try again.');
    } finally {
      setIsCalculatingRoute(false);
    }
  };

  const openAllocationModal = async (shelter: Shelter) => {
    setAllocationShelter(shelter);
    setAllocationError(null);
    setAllocationForm({
      householdName: '',
      peopleCount: '1',
      assistanceRequestId: '',
      requiresWheelchair: false,
      requiresMedical: false,
    });
    try {
      const response = await axiosClient.get<ShelterAllocation[]>(`/shelters/${shelter.id}/allocations`);
      setAllocations(response.data);
    } catch (error) {
      console.error('Unable to load shelter allocations:', error);
      setAllocations([]);
    }
  };

  const allocateHousehold = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!allocationShelter) return;
    setAllocationError(null);
    try {
      await axiosClient.post(`/shelters/${allocationShelter.id}/allocate`, {
        assistanceRequestId: allocationForm.assistanceRequestId.trim() || null,
        householdName: allocationForm.householdName.trim(),
        peopleCount: Number(allocationForm.peopleCount),
        requiresWheelchair: allocationForm.requiresWheelchair,
        requiresMedical: allocationForm.requiresMedical,
      });
      await fetchShelters();
      const response = await axiosClient.get<ShelterAllocation[]>(`/shelters/${allocationShelter.id}/allocations`);
      setAllocations(response.data);
      setAllocationForm((current) => ({ ...current, householdName: '', peopleCount: '1' }));
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const data = error.response?.data;
        setAllocationError(typeof data === 'string'
          ? data
          : (data as { message?: string })?.message || 'Allocation failed. The shelter may not have enough capacity.');
      } else {
        setAllocationError('Allocation failed unexpectedly.');
      }
    }
  };

  const checkoutAllocation = async (allocationId: number) => {
    if (!allocationShelter) return;
    setAllocationError(null);
    try {
      await axiosClient.post(`/shelters/${allocationShelter.id}/checkout/${allocationId}`);
      await fetchShelters();
      const response = await axiosClient.get<ShelterAllocation[]>(`/shelters/${allocationShelter.id}/allocations`);
      setAllocations(response.data);
    } catch {
      setAllocationError('Unable to check out this allocation.');
    }
  };

  const toggleShelterActive = async (shelter: Shelter) => {
    try {
      await axiosClient.put(`/shelters/${shelter.id}/deactivate`);
      await fetchShelters();
    } catch (error) {
      console.error('Unable to change shelter status:', error);
    }
  };

  const confirmDeleteShelter = async () => {
    if (!deleteShelterTarget) return;
    setIsDeletingShelter(true);
    setDeleteShelterError(null);
    try {
      await deleteShelter(deleteShelterTarget.id);
      setShelters((current) => current.filter((shelter) => shelter.id !== deleteShelterTarget.id));
      shelterMarkerRefs.current[deleteShelterTarget.id] = null;
      if (selectedShelter?.id === deleteShelterTarget.id) setSelectedShelter(null);
      setDeleteFeedback({
        type: 'success',
        message: `${deleteShelterTarget.name} was deleted successfully.`,
      });
      setDeleteShelterTarget(null);
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const data = error.response?.data;
        const message = typeof data === 'string'
          ? data
          : (data as { message?: string; detail?: string; title?: string })?.detail
            ?? (data as { message?: string; detail?: string; title?: string })?.message
            ?? (data as { message?: string; detail?: string; title?: string })?.title
            ?? 'Unable to delete the shelter.';
        setDeleteShelterError(message);
        setDeleteFeedback({ type: 'error', message });
      } else {
        const message = 'Unable to delete the shelter unexpectedly.';
        setDeleteShelterError(message);
        setDeleteFeedback({ type: 'error', message });
      }
    } finally {
      setIsDeletingShelter(false);
    }
  };

  const saveShelterEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editShelter) return;
    try {
      await axiosClient.put(`/shelters/${editShelter.id}`, editShelter);
      setEditShelter(null);
      await fetchShelters();
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const data = error.response?.data;
        setSubmitMessage(typeof data === 'string' ? data : 'Unable to update shelter. Check capacity and required fields.');
      }
    }
  };

  const openSupplyReview = async () => {
    setShowSupplyReview(true);
    setSupplyReviewError(null);
    setIsLoadingSupplyRequests(true);
    try {
      const response = await axiosClient.get<ShelterSupplyRequest[]>('/shelters/supply-requests');
      setSupplyRequests(response.data);
    } catch (error: unknown) {
      console.error('Unable to load supply requests:', error);
      setSupplyReviewError('Unable to load supply requests. Please try again.');
    } finally {
      setIsLoadingSupplyRequests(false);
    }
  };

  const updateSupplyStatus = async (requestId: number, status: string) => {
    setSupplyReviewError(null);
    setUpdatingSupplyRequestId(requestId);
    try {
      await axiosClient.put(`/shelters/supply-requests/${requestId}/status`, { status });
      await openSupplyReview();
    } catch (error: unknown) {
      console.error('Unable to update supply request:', error);
      setSupplyReviewError('Unable to update the supply request. Please try again.');
    } finally {
      setUpdatingSupplyRequestId(null);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitMessage(null);

    const token = localStorage.getItem('jwt');
    if (!token) {
      setSubmitMessage('You must be logged in to create a shelter.');
      return;
    }

    setIsSubmitting(true);

    try {
      await axiosClient.post(
        '/shelters',
        {
          name: formData.name.trim(),
          latitude: Number(formData.latitude),
          longitude: Number(formData.longitude),
          totalCapacity: Number(formData.totalCapacity),
          currentOccupancy: Number(formData.currentOccupancy),
          contactNumber: formData.contactNumber.trim(),
          managerEmail: formData.managerEmail.trim() || null,
          facilities: formData.facilities.trim() || null,
          isWheelchairAccessible: formData.isWheelchairAccessible,
          hasMedicalSupport: formData.hasMedicalSupport,
          isFamilyFriendly: formData.isFamilyFriendly,
          serviceAvailability: formData.serviceAvailability,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      setFormData(initialFormData);
      setRegistrationLocation(null);
      await fetchShelters();
    } catch (error: unknown) {
      console.error('Unable to create shelter:', error);
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        setSubmitMessage('Your session has expired. Please log in again to create a shelter.');
      } else {
        setSubmitMessage('Unable to create shelter. Please check the form and try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalShelters = shelters.length;
  const activeRouteRequest = routeRequests.find((request) => request.id === selectedRouteRequestId);
  const activeShelters = shelters.filter((shelter) => shelter.isActive);
  const availablePlaces = activeShelters.reduce((acc, s) => acc + Math.max(0, s.totalCapacity - s.currentOccupancy), 0);
  const nearCapacityCount = activeShelters.filter((s) => {
    const ratio = s.totalCapacity > 0 ? s.currentOccupancy / s.totalCapacity : 0;
    return ratio >= 0.85 && ratio < 1 && !s.isFull;
  }).length;
  const fullSheltersCount = activeShelters.filter((s) => s.isFull || s.currentOccupancy >= s.totalCapacity).length;

  const getAvailabilityStatus = (shelter: Shelter) => {
    if (shelter.isFull || shelter.currentOccupancy >= shelter.totalCapacity) {
      return { label: 'Full', badge: 'pill-red', dot: 'bg-red-400', bar: 'bg-red-400' };
    }
    const ratio = shelter.totalCapacity > 0 ? shelter.currentOccupancy / shelter.totalCapacity : 0;
    if (ratio >= 0.85) {
      return { label: 'Near Capacity', badge: 'pill-amber', dot: 'bg-amber-400', bar: 'bg-amber-400' };
    }
    return { label: 'Available', badge: 'pill-green', dot: 'bg-teal-400', bar: 'bg-teal-400' };
  };

  if (isShelterManager) {
    return (
      <ShelterManagerDashboard
        shelter={shelters[0] ?? null}
        isLoading={isLoading}
        errorMessage={errorMessage}
        onRefresh={fetchShelters}
      />
    );
  }

  const kpiCards = [
    {
      label: 'Registered shelters',
      value: totalShelters.toLocaleString(),
      sub: 'Active coordination',
      subClass: 'tx-muted',
      valueClass: 'tx-head',
      glow: 'bg-teal-400/15',
    },
    {
      label: 'Free bed capacity',
      value: availablePlaces.toLocaleString(),
      sub: 'Accepting arrivals',
      subClass: 'fg-teal',
      valueClass: 'tx-head',
      glow: 'bg-emerald-400/15',
    },
    {
      label: 'Near capacity (≥85%)',
      value: nearCapacityCount.toLocaleString(),
      sub: nearCapacityCount > 0 ? 'High utilization warning' : 'Capacity healthy',
      subClass: nearCapacityCount > 0 ? 'fg-amber' : 'tx-muted',
      valueClass: nearCapacityCount > 0 ? 'fg-amber' : 'tx-head',
      glow: 'bg-amber-400/15',
    },
    {
      label: 'Full shelters',
      value: fullSheltersCount.toLocaleString(),
      sub: fullSheltersCount > 0 ? 'Redirect incoming' : 'No shelters full',
      subClass: fullSheltersCount > 0 ? 'fg-red' : 'tx-muted',
      valueClass: fullSheltersCount > 0 ? 'fg-red' : 'tx-head',
      glow: 'bg-red-400/15',
    },
  ];

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <style>{shelterPluginStyles}</style>

      <Sidebar activeTab="shelters" criticalRequestsCount={criticalRequestsCount} />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top bar — unified with Overview & Requests */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Shelters</span>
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
            {/* Title & Actions */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Shelters</h1>
                <p className="tx-muted mt-1 text-sm">
                  Monitor real-time bed capacity, coordinate allocations, and register safe zones.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {fullSheltersCount > 0 && (
                  <span className="ha-pill pill-red inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium">
                    <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                    Shelters at capacity
                  </span>
                )}
                {userRole === 'Coordinator' && (
                  <button
                    type="button"
                    onClick={() => void openSupplyReview()}
                    className="btn-ghost rounded-full px-4 py-2 text-xs font-medium transition-all duration-200"
                  >
                    Review Supply Requests
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => document.getElementById('register-form')?.scrollIntoView({ behavior: 'smooth' })}
                  className="btn-teal inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-medium transition-all duration-200"
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M12 4v16m8-8H4" />
                  </svg>
                  Register Shelter
                </button>
              </div>
            </div>

            {isLoading && (
              <div role="status" className="ha-card flex items-center gap-3 rounded-2xl px-5 py-4 text-sm tx-body">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" aria-hidden="true" />
                Loading shelters...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-700 dark:text-red-400">
                {errorMessage}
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

            {/* Map + Register Shelter (balanced heights — no empty gap under map) */}
            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
                <section className="ha-card ops-map shelters-map flex min-h-[560px] flex-col overflow-hidden rounded-3xl lg:col-span-7">
                  <div className="ha-bb space-y-3 px-6 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="tx-head text-[15px] font-semibold">Shelter map</h2>
                        <p className="tx-muted mt-0.5 text-xs">Verified locations, coverage zones, and routing</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-2 text-xs tx-muted">
                          <span className="hidden sm:inline">Route from</span>
                          <select
                            aria-label="Route from request"
                            value={selectedRouteRequestId}
                            onChange={(event) => {
                              setSelectedRouteRequestId(event.target.value);
                              setCalculatedRoute(null);
                              setRouteError(null);
                            }}
                            className="btn-ghost max-w-48 rounded-full px-3 py-1.5 text-xs font-medium outline-none"
                          >
                            <option value="">Select open request</option>
                            {routeRequests.map((request) => (
                              <option key={request.id} value={request.id}>{request.title}</option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          aria-pressed={pickModeEnabled}
                          onClick={() => setPickModeEnabled((enabled) => !enabled)}
                          className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200 ${
                            pickModeEnabled ? 'btn-teal' : 'btn-ghost'
                          }`}
                        >
                          {pickModeEnabled ? 'Picking on map...' : 'Pick on Map'}
                        </button>
                      </div>
                    </div>

                    <MapLayerToggles layers={mapLayers} onToggle={toggleMapLayer} />
                  </div>

                  <div className="relative z-0 flex-1 min-h-[420px] w-full">
                    <MapContainer
                      ref={setRegistrationMap}
                      center={[6.8412, 80.0034]}
                      zoom={10}
                      className="absolute inset-0 h-full w-full"
                    >
                      <TileLayer
                        attribution="&copy; OpenStreetMap contributors"
                        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                        maxZoom={19}
                      />
                      <SelectedShelterMapController
                        shelter={selectedShelter}
                        markerRefs={shelterMarkerRefs}
                      />
                      <ShelterLocationSearch onLocationSelected={handleLocationSelected} />
                      <ShelterMapClickPicker
                        enabled={pickModeEnabled}
                        onLocationSelected={handleLocationSelected}
                      />
                      {mapLayers.shelters && shelters.map((shelter) => (
                        <Marker
                          key={shelter.id}
                          position={[shelter.latitude, shelter.longitude]}
                          icon={shelterMarkerIcon}
                          ref={(marker) => {
                            shelterMarkerRefs.current[shelter.id] = marker;
                          }}
                        >
                          <Popup>
                            <div className="min-w-[150px] text-xs tx-body">
                              <strong className="mb-1 block text-sm tx-head">{shelter.name}</strong>
                              <div className="mb-0.5 font-medium">
                                Occupancy: <span className="tx-strong">{shelter.currentOccupancy} / {shelter.totalCapacity}</span>
                              </div>
                              <div className="tx-muted">Tel: {shelter.contactNumber}</div>
                              <button
                                type="button"
                                disabled={!activeRouteRequest || isCalculatingRoute}
                                onClick={() => void calculateRouteToShelter(shelter)}
                                className="ha-pill pill-teal mt-2.5 rounded-full px-3 py-1 text-[11px] font-medium disabled:opacity-45"
                              >
                                {isCalculatingRoute ? 'Calculating...' : 'Calculate Route'}
                              </button>
                            </div>
                          </Popup>
                        </Marker>
                      ))}
                      {mapLayers.requests && routeRequests.map((request) => (
                        <Marker
                          key={`request-${request.id}`}
                          position={[request.latitude, request.longitude]}
                          icon={getRequestMarkerIcon(request.severity)}
                        >
                          <Popup>{request.title}</Popup>
                        </Marker>
                      ))}
                      <OperationalMapOverlays
                        layers={mapLayers}
                        shelters={[]}
                        serviceCentres={mapServiceCentres}
                        zones={operationalZones}
                      />
                      <RoutePolyline route={calculatedRoute} />
                      {registrationLocation && (
                        <Marker
                          position={registrationLocation}
                          icon={registrationMarkerIcon}
                          draggable
                          eventHandlers={{
                            dragend: (event) => {
                              const marker = event.target as L.Marker;
                              const position = marker.getLatLng();
                              handleLocationSelected(position.lat, position.lng);
                            },
                          }}
                        >
                          <Popup>Registration location · drag to fine-tune</Popup>
                        </Marker>
                      )}
                    </MapContainer>
                  </div>

                  {(calculatedRoute || routeError || mapDataError) && (
                    <div className="ha-bt flex flex-wrap items-center justify-between gap-2 px-6 py-3 text-xs">
                      {calculatedRoute && (
                        <p className="tx-body">
                          {activeRouteRequest ? `${activeRouteRequest.title} → shelter` : 'Shelter route'}:{' '}
                          <span className="tx-head font-medium">{calculatedRoute.distanceKm.toFixed(1)} km</span> · ETA{' '}
                          <span className="tx-head font-medium">{calculatedRoute.durationMinutes.toFixed(0)} mins</span>
                          {calculatedRoute.source === 'HaversineFallback' && ' · straight-line estimate'}
                        </p>
                      )}
                      {routeError && <p role="alert" className="fg-red">{routeError}</p>}
                      {mapDataError && <p role="status" className="tx-muted">{mapDataError}</p>}
                    </div>
                  )}
                </section>

                {/* Register Shelter Form */}
                <section id="register-form" className="ha-card flex flex-col justify-between rounded-3xl p-6 lg:col-span-5">
                  <div>
                    <div className="ha-bb mb-5 pb-4">
                      <h2 className="tx-head text-[15px] font-semibold">Register shelter</h2>
                      <p className="tx-muted mt-0.5 text-xs">Add a new safe location to the active response network</p>
                    </div>

                    {submitMessage && (
                      <div
                        className={`mb-4 rounded-2xl px-4 py-3 text-xs font-medium ${
                          submitMessage.includes('expired') || submitMessage.includes('Unable')
                            ? 'ha-pill pill-red'
                            : 'ha-pill pill-green'
                        }`}
                      >
                        {submitMessage}
                      </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-3.5">
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <div>
                          <label htmlFor="name" className="mb-1.5 block text-xs font-medium tx-muted">
                            Shelter Name <span className="fg-teal">*</span>
                          </label>
                          <input
                            id="name"
                            name="name"
                            type="text"
                            required
                            value={formData.name}
                            onChange={handleInputChange}
                            placeholder="e.g. Kelaniya Hub"
                            className={inputClass}
                          />
                        </div>

                        <div>
                          <label htmlFor="contactNumber" className="mb-1.5 block text-xs font-medium tx-muted">
                            Contact Number <span className="fg-teal">*</span>
                          </label>
                          <input
                            id="contactNumber"
                            name="contactNumber"
                            type="tel"
                            required
                            value={formData.contactNumber}
                            onChange={handleInputChange}
                            placeholder="e.g. 011 2 345 678"
                            className={inputClass}
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="managerEmail" className="mb-1.5 block text-xs font-medium tx-muted">
                          Shelter Manager Email <span className="tx-faint">(optional)</span>
                        </label>
                        <div className="relative">
                          <input
                            id="managerEmail"
                            name="managerEmail"
                            type="email"
                            role="combobox"
                            aria-autocomplete="list"
                            aria-expanded={showManagerSuggestions}
                            autoComplete="off"
                            value={formData.managerEmail}
                            onFocus={() => setShowManagerSuggestions(true)}
                            onBlur={() => window.setTimeout(() => setShowManagerSuggestions(false), 120)}
                            onChange={(event) => {
                              handleInputChange(event);
                              setShowManagerSuggestions(true);
                            }}
                            placeholder="Search name or email"
                            className={`${inputClass} pr-10`}
                          />
                          <svg className="pointer-events-none absolute right-3.5 top-3 h-4 w-4 tx-faint" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m21 21-4.35-4.35m1.35-5.15a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z" />
                          </svg>
                          {showManagerSuggestions && (
                            <div role="listbox" className="ha-card absolute z-30 mt-1.5 max-h-52 w-full overflow-y-auto rounded-2xl p-1.5 shadow-2xl">
                              {filteredManagerSuggestions.length > 0 ? filteredManagerSuggestions.slice(0, 8).map((suggestion) => (
                                <button
                                  key={`${suggestion.source}-${suggestion.email}`}
                                  type="button"
                                  role="option"
                                  onMouseDown={(event) => event.preventDefault()}
                                  onClick={() => {
                                    setFormData((previous) => ({ ...previous, managerEmail: suggestion.email }));
                                    setShowManagerSuggestions(false);
                                  }}
                                  className="ha-row flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors"
                                >
                                  <span className="min-w-0">
                                    <span className="block truncate text-xs font-medium tx-head">{suggestion.name}</span>
                                    <span className="block truncate text-[11px] tx-muted">{suggestion.email}</span>
                                  </span>
                                  <span className="ha-pill pill-slate shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium">
                                    {suggestion.source} · {suggestion.role}
                                  </span>
                                </button>
                              )) : (
                                <div className="px-3 py-2 text-xs tx-muted">Keep typing to use a custom email.</div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3.5">
                        <div>
                          <label htmlFor="totalCapacity" className="mb-1.5 block text-xs font-medium tx-muted">
                            Total Beds <span className="fg-teal">*</span>
                          </label>
                          <input
                            id="totalCapacity"
                            name="totalCapacity"
                            type="number"
                            min="0"
                            required
                            value={formData.totalCapacity}
                            onChange={handleInputChange}
                            placeholder="100"
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label htmlFor="currentOccupancy" className="mb-1.5 block text-xs font-medium tx-muted">
                            Occupancy <span className="fg-teal">*</span>
                          </label>
                          <input
                            id="currentOccupancy"
                            name="currentOccupancy"
                            type="number"
                            min="0"
                            required
                            value={formData.currentOccupancy}
                            onChange={handleInputChange}
                            placeholder="0"
                            className={inputClass}
                          />
                        </div>
                      </div>

                      {/* Coordinates recessed subcard */}
                      <div className="ha-subcard rounded-2xl p-3.5">
                        <div className="mb-2.5 flex items-center justify-between gap-2">
                          <span className="text-xs font-medium tx-strong">Selected coordinates</span>
                          <button
                            type="button"
                            onClick={handleUseCurrentLocation}
                            className="ha-pill pill-teal inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition hover:brightness-110"
                          >
                            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 2v3m0 14v3m10-10h-3M5 12H2" />
                              <circle cx="12" cy="12" r="3" strokeWidth="2" />
                            </svg>
                            Use My Location
                          </button>
                        </div>

                        {gpsStatus && (
                          <p
                            className={`mb-2.5 text-[11px] ${
                              gpsStatus.startsWith('Approximate location')
                                ? 'ha-pill pill-amber rounded-xl px-3 py-2'
                                : 'tx-muted'
                            }`}
                            role="status"
                          >
                            {gpsStatus}
                          </p>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="latitude" className="mb-1 block text-[11px] font-medium tx-muted">
                              Latitude <span className="fg-teal">*</span>
                            </label>
                            <input
                              id="latitude"
                              name="latitude"
                              type="number"
                              step="any"
                              required
                              value={formData.latitude}
                              onChange={handleInputChange}
                              placeholder="6.9271"
                              className={inputClass}
                            />
                          </div>
                          <div>
                            <label htmlFor="longitude" className="mb-1 block text-[11px] font-medium tx-muted">
                              Longitude <span className="fg-teal">*</span>
                            </label>
                            <input
                              id="longitude"
                              name="longitude"
                              type="number"
                              step="any"
                              required
                              value={formData.longitude}
                              onChange={handleInputChange}
                              placeholder="79.8612"
                              className={inputClass}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <div>
                          <label htmlFor="facilities" className="mb-1.5 block text-xs font-medium tx-muted">
                            Facilities
                          </label>
                          <input
                            id="facilities"
                            name="facilities"
                            type="text"
                            value={formData.facilities}
                            onChange={handleInputChange}
                            placeholder="Medical Bay, Clean Water"
                            className={inputClass}
                          />
                        </div>

                        <div>
                          <label htmlFor="serviceAvailability" className="mb-1.5 block text-xs font-medium tx-muted">
                            Service Availability
                          </label>
                          <select
                            id="serviceAvailability"
                            name="serviceAvailability"
                            value={formData.serviceAvailability}
                            onChange={(event) => setFormData((previous) => ({ ...previous, serviceAvailability: event.target.value }))}
                            className={inputClass}
                          >
                            <option>Open 24/7</option>
                            <option>Limited Services</option>
                            <option>Closed</option>
                          </select>
                        </div>
                      </div>

                      {/* Pill checkboxes */}
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        {[
                          { name: 'isWheelchairAccessible', label: 'Wheelchair Accessible', checked: formData.isWheelchairAccessible },
                          { name: 'hasMedicalSupport', label: 'Medical Support', checked: formData.hasMedicalSupport },
                          { name: 'isFamilyFriendly', label: 'Family Friendly', checked: formData.isFamilyFriendly },
                        ].map((option) => (
                          <label
                            key={option.name}
                            className={`flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all ${
                              option.checked
                                ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head'
                                : 'ha-subcard tx-muted'
                            }`}
                          >
                            <input
                              type="checkbox"
                              name={option.name}
                              checked={option.checked}
                              onChange={handleCheckboxChange}
                              className="sr-only"
                            />
                            <span className={`h-1.5 w-1.5 rounded-full ${option.checked ? 'bg-teal-400' : 'bg-[var(--tx-faint)]'}`} />
                            {option.label}
                          </label>
                        ))}
                      </div>

                      <div className="pt-2">
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="btn-teal flex w-full items-center justify-center rounded-full px-5 py-3 text-sm font-medium transition-all duration-200 disabled:opacity-50"
                        >
                          {isSubmitting ? (
                            <span className="flex items-center">
                              <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                              Registering...
                            </span>
                          ) : (
                            'Register Shelter'
                          )}
                        </button>
                      </div>
                    </form>
                  </div>
                </section>
              </div>
            )}

            {/* Shelter Directory Table */}
            {!isLoading && !errorMessage && (
              <section className="ha-card overflow-hidden rounded-3xl">
                <div className="ha-bb flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                  <div>
                    <h2 className="tx-head text-[15px] font-semibold">Shelter directory &amp; live capacity</h2>
                    <p className="tx-muted mt-0.5 text-xs">Active facilities, real-time occupancy, and contact details</p>
                  </div>
                  <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                    {shelters.length} {shelters.length === 1 ? 'shelter' : 'shelters'}
                  </span>
                </div>

                <div className="ops-scroll overflow-x-auto">
                  <table className="w-full min-w-[920px] text-left text-sm">
                    <thead className="ha-thead">
                      <tr>
                        <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Shelter</th>
                        <th className="tx-muted px-5 py-3 text-[11px] font-medium uppercase tracking-wider">Contact</th>
                        <th className="tx-muted px-5 py-3 text-[11px] font-medium uppercase tracking-wider">Capacity</th>
                        <th className="tx-muted w-56 px-5 py-3 text-[11px] font-medium uppercase tracking-wider">Occupancy</th>
                        <th className="tx-muted px-5 py-3 text-[11px] font-medium uppercase tracking-wider">Status</th>
                        <th className="tx-muted px-6 py-3 text-right text-[11px] font-medium uppercase tracking-wider">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="ha-divide">
                      {shelters.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="tx-muted px-6 py-10 text-center text-sm">
                            No shelters registered yet.
                          </td>
                        </tr>
                      ) : (
                        shelters.map((shelter) => {
                          const occupancyRatio =
                            shelter.totalCapacity > 0
                              ? Math.min(100, (shelter.currentOccupancy / shelter.totalCapacity) * 100)
                              : 0;
                          const status = getAvailabilityStatus(shelter);

                          return (
                            <tr key={shelter.id} className="ha-row group transition-colors duration-150">
                              <td className="px-6 py-4">
                                <div className="tx-head font-medium transition-colors group-hover:text-[var(--primary)]">
                                  {shelter.name}
                                </div>
                                <div className="mt-1 flex items-center gap-1.5 text-xs tx-muted">
                                  <svg className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                                  </svg>
                                  <span className="font-mono text-[11px]">{shelter.latitude.toFixed(4)}, {shelter.longitude.toFixed(4)}</span>
                                </div>
                              </td>

                              <td className="px-5 py-4 text-sm tx-body">
                                <a href={`tel:${shelter.contactNumber}`} className="ha-link text-xs font-medium">
                                  {shelter.contactNumber}
                                </a>
                              </td>

                              <td className="px-5 py-4 text-sm tx-body tabular-nums">
                                <span className="font-medium tx-head">{shelter.totalCapacity}</span> beds
                              </td>

                              <td className="px-5 py-4">
                                <div className="mb-1.5 flex items-center justify-between text-xs tx-muted">
                                  <span className="tx-strong tabular-nums">{shelter.currentOccupancy} occupied</span>
                                  <span className="font-medium tabular-nums">{Math.round(occupancyRatio)}%</span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-2)]">
                                  <div
                                    className={`${status.bar} h-1.5 rounded-full transition-all duration-500`}
                                    style={{ width: `${occupancyRatio}%` }}
                                  />
                                </div>
                              </td>

                              <td className="px-5 py-4">
                                <span className={`ha-pill ${status.badge} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium`}>
                                  <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                                  {status.label}
                                </span>
                              </td>

                              <td className="px-6 py-4 text-right">
                                <div className="flex flex-wrap justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void openAllocationModal(shelter)}
                                    className="ha-pill pill-teal rounded-full px-3 py-1 text-[11px] font-medium transition hover:brightness-110"
                                  >
                                    Allocate
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditShelter(shelter)}
                                    className="btn-ghost rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void toggleShelterActive(shelter)}
                                    className="btn-ghost rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200"
                                  >
                                    {shelter.isActive ? 'Deactivate' : 'Reactivate'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleInspectShelter(shelter)}
                                    className="btn-ghost rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200"
                                  >
                                    Inspect
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeleteShelterError(null);
                                      setDeleteShelterTarget(shelter);
                                    }}
                                    className="btn-red rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        </div>
      </main>

      {/* Delete feedback toast */}
      {deleteFeedback && (
        <div
          role="status"
          className={`ha-card fixed bottom-6 right-6 z-[120] flex max-w-sm items-center gap-3 rounded-2xl px-4 py-3 text-sm shadow-xl ${
            deleteFeedback.type === 'success' ? 'border-teal-500/35 tx-head' : 'border-red-500/35 tx-head'
          }`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full ${deleteFeedback.type === 'success' ? 'bg-teal-400' : 'bg-red-400'}`} />
          <span className="flex-1">{deleteFeedback.message}</span>
          <button type="button" onClick={() => setDeleteFeedback(null)} className="tx-muted hover:text-[var(--tx-head)] text-xs">
            Close
          </button>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteShelterTarget && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="delete-shelter-title">
          <div className="ha-card w-full max-w-md rounded-3xl p-6 shadow-2xl">
            <div className="flex items-start gap-3.5">
              <span className="tile-red flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                </svg>
              </span>
              <div>
                <h2 id="delete-shelter-title" className="tx-head text-lg font-semibold">Delete shelter?</h2>
                <p className="mt-1.5 text-sm tx-muted">
                  <span className="font-medium tx-head">{deleteShelterTarget.name}</span> will be permanently removed.
                  This action cannot be undone.
                </p>
              </div>
            </div>
            {deleteShelterError && (
              <div role="alert" className="ha-pill pill-red mt-4 rounded-2xl px-3.5 py-2.5 text-xs font-medium">
                {deleteShelterError}
              </div>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingShelter}
                onClick={() => {
                  setDeleteShelterTarget(null);
                  setDeleteShelterError(null);
                }}
                className="btn-ghost rounded-full px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingShelter}
                onClick={() => void confirmDeleteShelter()}
                className="btn-red rounded-full px-4 py-2 text-xs font-medium disabled:opacity-50"
              >
                {isDeletingShelter ? 'Deleting...' : 'Delete Shelter'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Shelter Modal */}
      {editShelter && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <form onSubmit={saveShelterEdit} className="ha-card ops-scroll max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl p-6 shadow-2xl">
            <div className="ha-bb flex items-center justify-between pb-4">
              <h2 className="tx-head text-lg font-semibold">Edit shelter</h2>
              <button type="button" onClick={() => setEditShelter(null)} className="btn-ghost rounded-full px-3 py-1 text-xs">
                Close
              </button>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="tx-muted text-xs font-medium sm:col-span-2">
                Name
                <input
                  className={`${inputClass} mt-1.5`}
                  value={editShelter.name}
                  onChange={(event) => setEditShelter({ ...editShelter, name: event.target.value })}
                  required
                />
              </label>
              <label className="tx-muted text-xs font-medium">
                Total capacity
                <input
                  type="number"
                  min="1"
                  className={`${inputClass} mt-1.5`}
                  value={editShelter.totalCapacity}
                  onChange={(event) => setEditShelter({ ...editShelter, totalCapacity: Number(event.target.value) })}
                />
              </label>
              <label className="tx-muted text-xs font-medium">
                Current occupancy
                <input
                  type="number"
                  min="0"
                  className={`${inputClass} mt-1.5`}
                  value={editShelter.currentOccupancy}
                  onChange={(event) => setEditShelter({ ...editShelter, currentOccupancy: Number(event.target.value) })}
                />
              </label>
              <label className="tx-muted text-xs font-medium sm:col-span-2">
                Facilities
                <input
                  className={`${inputClass} mt-1.5`}
                  value={editShelter.facilities ?? ''}
                  onChange={(event) => setEditShelter({ ...editShelter, facilities: event.target.value })}
                />
              </label>
              <label className="tx-muted text-xs font-medium sm:col-span-2">
                Service availability
                <select
                  className={`${inputClass} mt-1.5`}
                  value={editShelter.serviceAvailability}
                  onChange={(event) => setEditShelter({ ...editShelter, serviceAvailability: event.target.value })}
                >
                  <option>Open 24/7</option>
                  <option>Limited Services</option>
                  <option>Closed</option>
                </select>
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                {[
                  { label: 'Wheelchair Accessible', checked: editShelter.isWheelchairAccessible, toggle: (v: boolean) => setEditShelter({ ...editShelter, isWheelchairAccessible: v }) },
                  { label: 'Medical Support', checked: editShelter.hasMedicalSupport, toggle: (v: boolean) => setEditShelter({ ...editShelter, hasMedicalSupport: v }) },
                  { label: 'Family Friendly', checked: editShelter.isFamilyFriendly, toggle: (v: boolean) => setEditShelter({ ...editShelter, isFamilyFriendly: v }) },
                ].map((opt) => (
                  <label
                    key={opt.label}
                    className={`flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all ${
                      opt.checked ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head' : 'ha-subcard tx-muted'
                    }`}
                  >
                    <input type="checkbox" checked={opt.checked} onChange={(e) => opt.toggle(e.target.checked)} className="sr-only" />
                    <span className={`h-1.5 w-1.5 rounded-full ${opt.checked ? 'bg-teal-400' : 'bg-[var(--tx-faint)]'}`} />
                    {opt.label}
                  </label>
                ))}
              </div>
              <label className="tx-muted text-xs font-medium sm:col-span-2">
                Contact number
                <input
                  className={`${inputClass} mt-1.5`}
                  value={editShelter.contactNumber}
                  onChange={(event) => setEditShelter({ ...editShelter, contactNumber: event.target.value })}
                />
              </label>
            </div>
            <button type="submit" className="btn-teal mt-6 w-full rounded-full px-5 py-2.5 text-sm font-medium">
              Save Shelter
            </button>
          </form>
        </div>
      )}

      {/* Allocate Household Modal */}
      {allocationShelter && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="ha-card ops-scroll max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl p-6 shadow-2xl">
            <div className="ha-bb flex items-start justify-between gap-4 pb-4">
              <div>
                <h2 className="tx-head text-lg font-semibold">Allocate household</h2>
                <p className="tx-muted mt-0.5 text-xs">
                  {allocationShelter.name} · {Math.max(0, allocationShelter.totalCapacity - allocationShelter.currentOccupancy)} places remaining
                </p>
              </div>
              <button type="button" onClick={() => setAllocationShelter(null)} className="btn-ghost rounded-full px-3 py-1 text-xs">
                Close
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {allocationShelter.isWheelchairAccessible && <span className="ha-pill pill-teal rounded-full px-2.5 py-0.5 text-[11px] font-medium">Wheelchair accessible</span>}
              {allocationShelter.hasMedicalSupport && <span className="ha-pill pill-blue rounded-full px-2.5 py-0.5 text-[11px] font-medium">Medical support</span>}
              {allocationShelter.isFamilyFriendly && <span className="ha-pill pill-violet rounded-full px-2.5 py-0.5 text-[11px] font-medium">Family friendly</span>}
            </div>

            {allocationError && (
              <div role="alert" className="ha-pill pill-red mt-4 rounded-2xl px-4 py-3 text-xs font-medium">
                {allocationError}
              </div>
            )}

            <form onSubmit={allocateHousehold} className="mt-5 grid gap-3.5 sm:grid-cols-2">
              <label className="tx-muted text-xs font-medium">
                Household name
                <input
                  required
                  className={`${inputClass} mt-1.5`}
                  value={allocationForm.householdName}
                  onChange={(event) => setAllocationForm({ ...allocationForm, householdName: event.target.value })}
                />
              </label>
              <label className="tx-muted text-xs font-medium">
                People count
                <input
                  required
                  type="number"
                  min="1"
                  className={`${inputClass} mt-1.5`}
                  value={allocationForm.peopleCount}
                  onChange={(event) => setAllocationForm({ ...allocationForm, peopleCount: event.target.value })}
                />
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <label className={`flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium ${allocationForm.requiresWheelchair ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head' : 'ha-subcard tx-muted'}`}>
                  <input type="checkbox" className="sr-only" checked={allocationForm.requiresWheelchair} onChange={(event) => setAllocationForm({ ...allocationForm, requiresWheelchair: event.target.checked })} />
                  Requires wheelchair access
                </label>
                <label className={`flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium ${allocationForm.requiresMedical ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head' : 'ha-subcard tx-muted'}`}>
                  <input type="checkbox" className="sr-only" checked={allocationForm.requiresMedical} onChange={(event) => setAllocationForm({ ...allocationForm, requiresMedical: event.target.checked })} />
                  Requires medical support
                </label>
              </div>
              <button type="submit" className="btn-teal mt-1 rounded-full px-5 py-2.5 text-xs font-medium sm:col-span-2">
                Allocate Household
              </button>
            </form>

            <section className="ha-bt mt-6 pt-5">
              <h3 className="tx-head text-sm font-semibold">Active allocations</h3>
              <div className="mt-3 space-y-2">
                {allocations.filter((allocation) => !allocation.checkedOutAt).length === 0 ? (
                  <p className="ha-subcard tx-muted rounded-2xl px-4 py-3 text-xs">No active allocations.</p>
                ) : (
                  allocations.filter((allocation) => !allocation.checkedOutAt).map((allocation) => (
                    <div key={allocation.id} className="ha-subcard flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
                      <div>
                        <p className="tx-head text-sm font-medium">{allocation.householdName}</p>
                        <p className="tx-muted text-xs">
                          {allocation.peopleCount} people{allocation.specialNeeds ? ` · ${allocation.specialNeeds}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void checkoutAllocation(allocation.id)}
                        className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium"
                      >
                        Check Out
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Supply Request Review Modal */}
      {showSupplyReview && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="ha-card ops-scroll max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl p-6 shadow-2xl">
            <div className="ha-bb flex items-center justify-between pb-4">
              <h2 className="tx-head text-lg font-semibold">Supply request review</h2>
              <button type="button" onClick={() => setShowSupplyReview(false)} className="btn-ghost rounded-full px-3 py-1 text-xs">
                Close
              </button>
            </div>
            <div className="mt-4 space-y-2.5">
              {isLoadingSupplyRequests && (
                <p role="status" className="ha-subcard tx-muted rounded-2xl px-4 py-6 text-center text-sm">
                  Loading supply requests...
                </p>
              )}
              {supplyReviewError && (
                <p role="alert" className="fg-red rounded-2xl px-4 py-3 text-sm font-medium">
                  {supplyReviewError}
                </p>
              )}
              {supplyRequests.map((request) => (
                <div key={request.id} className="ha-subcard flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
                  <div>
                    <p className="tx-head text-sm font-medium">{request.resourceCategory} · {request.quantityNeeded}</p>
                    <p className="tx-muted mt-0.5 text-xs">{request.urgency} · {request.status} · Shelter #{request.shelterId}</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" disabled={updatingSupplyRequestId !== null} onClick={() => void updateSupplyStatus(request.id, 'Approved')} className="btn-teal rounded-full px-3.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50">
                      {updatingSupplyRequestId === request.id ? 'Updating...' : 'Approve'}
                    </button>
                    <button type="button" disabled={updatingSupplyRequestId !== null} onClick={() => void updateSupplyStatus(request.id, 'Fulfilled')} className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50">
                      Fulfill
                    </button>
                  </div>
                </div>
              ))}
              {!isLoadingSupplyRequests && !supplyReviewError && supplyRequests.length === 0 && (
                <p className="ha-subcard tx-muted rounded-2xl px-4 py-6 text-center text-sm">No supply requests.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ShelterManagerDashboard({
  shelter,
  isLoading,
  errorMessage,
  onRefresh,
}: {
  shelter: Shelter | null;
  isLoading: boolean;
  errorMessage: string | null;
  onRefresh: () => Promise<void>;
}) {
  const [occupancy, setOccupancy] = useState(String(shelter?.currentOccupancy ?? 0));
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [showAllocation, setShowAllocation] = useState(false);
  const [allocations, setAllocations] = useState<ShelterAllocation[]>([]);
  const [allocationError, setAllocationError] = useState<string | null>(null);
  const [householdName, setHouseholdName] = useState('');
  const [peopleCount, setPeopleCount] = useState('1');
  const [requiresWheelchair, setRequiresWheelchair] = useState(false);
  const [requiresMedical, setRequiresMedical] = useState(false);
  const [showSupplyModal, setShowSupplyModal] = useState(false);
  const [supplyRequests, setSupplyRequests] = useState<ShelterSupplyRequest[]>([]);
  const [supplyForm, setSupplyForm] = useState({ resourceCategory: '', quantityNeeded: '1', urgency: 'Normal', notes: '' });
  const [supplyError, setSupplyError] = useState<string | null>(null);

  useEffect(() => {
    setOccupancy(String(shelter?.currentOccupancy ?? 0));
  }, [shelter?.currentOccupancy]);

  useEffect(() => {
    if (!shelter) return;
    const controller = new AbortController();
    Promise.all([
      axiosClient.get<ShelterAllocation[]>(`/shelters/${shelter.id}/allocations`, { signal: controller.signal }),
      axiosClient.get<ShelterSupplyRequest[]>(`/shelters/${shelter.id}/supply-requests`, { signal: controller.signal }),
    ]).then(([allocationResponse, supplyResponse]) => {
      if (!controller.signal.aborted) {
        setAllocations(allocationResponse.data);
        setSupplyRequests(supplyResponse.data);
      }
    }).catch((error: unknown) => {
      if (!axios.isCancel(error)) console.error('Unable to load shelter details:', error);
    });
    return () => controller.abort();
  }, [shelter?.id]);

  const handleUpdateOccupancy = async () => {
    if (!shelter) {
      setUpdateMessage('No shelter record is available to update.');
      return;
    }

    const nextOccupancy = Number(occupancy);
    if (!Number.isInteger(nextOccupancy) || nextOccupancy < 0 || nextOccupancy > shelter.totalCapacity) {
      setUpdateMessage(`Enter a whole number between 0 and ${shelter.totalCapacity}.`);
      return;
    }

    setIsUpdating(true);
    setUpdateMessage(null);

    try {
      await axiosClient.put(`/shelters/${shelter.id}`, {
        ...shelter,
        currentOccupancy: nextOccupancy,
      });
      await onRefresh();
      setUpdateMessage('Occupancy updated successfully.');
    } catch (error: unknown) {
      console.error('Unable to update shelter occupancy:', error);
      setUpdateMessage('Unable to update occupancy. Please try again.');
    } finally {
      setIsUpdating(false);
    }
  };

  const allocateHousehold = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!shelter) return;
    setAllocationError(null);
    try {
      await axiosClient.post(`/shelters/${shelter.id}/allocate`, {
        householdName: householdName.trim(),
        peopleCount: Number(peopleCount),
        requiresWheelchair,
        requiresMedical,
      });
      await onRefresh();
      const response = await axiosClient.get<ShelterAllocation[]>(`/shelters/${shelter.id}/allocations`);
      setAllocations(response.data);
      setHouseholdName('');
      setPeopleCount('1');
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const data = error.response?.data;
        setAllocationError(typeof data === 'string'
          ? data
          : (data as { message?: string })?.message || 'Allocation could not be completed.');
      } else {
        setAllocationError('Allocation could not be completed.');
      }
    }
  };

  const checkoutAllocation = async (allocationId: number) => {
    if (!shelter) return;
    await axiosClient.post(`/shelters/${shelter.id}/checkout/${allocationId}`);
    await onRefresh();
    const response = await axiosClient.get<ShelterAllocation[]>(`/shelters/${shelter.id}/allocations`);
    setAllocations(response.data);
  };

  const submitSupplyRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!shelter) return;
    setSupplyError(null);
    try {
      await axiosClient.post(`/shelters/${shelter.id}/supply-requests`, {
        resourceCategory: supplyForm.resourceCategory,
        quantityNeeded: Number(supplyForm.quantityNeeded),
        urgency: supplyForm.urgency,
        notes: supplyForm.notes,
      });
      const response = await axiosClient.get<ShelterSupplyRequest[]>(`/shelters/${shelter.id}/supply-requests`);
      setSupplyRequests(response.data);
      setSupplyForm({ resourceCategory: '', quantityNeeded: '1', urgency: 'Normal', notes: '' });
    } catch (error: unknown) {
      setSupplyError(axios.isAxiosError(error) && typeof error.response?.data === 'string'
        ? error.response.data
        : 'Unable to submit the supply request.');
    }
  };

  const currentOccupancy = shelter?.currentOccupancy ?? 0;
  const maximumCapacity = shelter?.totalCapacity ?? 0;
  const occupancyPercent = maximumCapacity > 0
    ? Math.min(100, Math.round((currentOccupancy / maximumCapacity) * 100))
    : 0;

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="shelters" />
      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Shelter management</span>
          </div>
          <div className="flex items-center gap-3">
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto px-8 py-7">
          <div className="mx-auto max-w-[1400px] space-y-6">
            <div>
              <h1 className="tx-head text-[26px] font-semibold tracking-tight">My shelter overview</h1>
              <p className="tx-muted mt-1 text-sm">
                Monitor your shelter headcount and incoming response needs.
              </p>
            </div>

            {isLoading && (
              <div role="status" className="ha-card rounded-2xl px-5 py-4 text-sm tx-body">
                Loading shelter details...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-4 text-sm text-red-700 dark:text-red-400">
                {errorMessage}
              </div>
            )}

            {!isLoading && !errorMessage && (
              <>
                <section className="ha-card rounded-3xl p-7">
                  <div className="flex flex-wrap items-start justify-between gap-6">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wider tx-muted">Current Occupancy</p>
                      <p className="tx-head mt-2 text-[40px] font-semibold leading-none tracking-tight tabular-nums">
                        {currentOccupancy}
                        <span className="ml-2 text-2xl font-normal tx-muted">/ {maximumCapacity}</span>
                      </p>
                      <p className="mt-3 text-sm font-medium tx-body">{shelter?.name ?? 'Shelter record unavailable'}</p>
                    </div>
                    <div className="min-w-[240px] flex-1 sm:max-w-sm">
                      <div className="flex justify-between text-xs font-medium uppercase tracking-wider tx-muted">
                        <span>Capacity utilization</span>
                        <span className={occupancyPercent >= 85 ? 'fg-amber font-semibold' : 'fg-teal font-semibold'}>
                          {occupancyPercent}%
                        </span>
                      </div>
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${occupancyPercent >= 100 ? 'bg-red-400' : occupancyPercent >= 85 ? 'bg-amber-400' : 'bg-teal-400'}`}
                          style={{ width: `${occupancyPercent}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="ha-bt mt-7 flex flex-wrap items-end gap-3 pt-6">
                    <div>
                      <label htmlFor="occupancy" className="block text-xs font-medium uppercase tracking-wider tx-muted">
                        Update live headcount
                      </label>
                      <input
                        id="occupancy"
                        type="number"
                        min="0"
                        max={maximumCapacity}
                        value={occupancy}
                        onChange={(event) => setOccupancy(event.target.value)}
                        className={`${inputClass} mt-2 w-40`}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isUpdating || !shelter}
                      onClick={() => void handleUpdateOccupancy()}
                      className="btn-teal rounded-full px-5 py-2.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isUpdating ? 'Updating...' : 'Update Occupancy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAllocation(true)}
                      disabled={!shelter}
                      className="btn-ghost rounded-full px-4 py-2.5 text-xs font-medium"
                    >
                      Allocate Household
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSupplyModal(true)}
                      disabled={!shelter}
                      className="btn-ghost rounded-full px-4 py-2.5 text-xs font-medium"
                    >
                      Request Additional Supplies / Capacity
                    </button>
                    {updateMessage && <p role="status" className="ml-2 text-xs font-medium tx-body">{updateMessage}</p>}
                  </div>
                </section>

                <section className="ha-card overflow-hidden rounded-3xl">
                  <div className="ha-bb px-6 py-4">
                    <h2 className="tx-head text-[15px] font-semibold">Incoming dispatches</h2>
                    <p className="tx-muted mt-0.5 text-xs">Incoming shelter logistics and supply shipments</p>
                  </div>
                  <div className="ops-scroll overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="ha-thead">
                        <tr>
                          <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Dispatch</th>
                          <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Type</th>
                          <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td colSpan={3} className="tx-muted px-6 py-10 text-center text-sm">
                            No incoming dispatches recorded.
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      </main>

      {showAllocation && shelter && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="ha-card ops-scroll max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl p-6 shadow-2xl">
            <div className="ha-bb flex items-start justify-between pb-4">
              <div>
                <h2 className="tx-head text-lg font-semibold">Allocate household</h2>
                <p className="tx-muted text-xs">{Math.max(0, shelter.totalCapacity - shelter.currentOccupancy)} places remaining</p>
              </div>
              <button type="button" onClick={() => setShowAllocation(false)} className="btn-ghost rounded-full px-3 py-1 text-xs">Close</button>
            </div>
            {allocationError && <div role="alert" className="ha-pill pill-red mt-4 rounded-2xl px-4 py-3 text-xs font-medium">{allocationError}</div>}
            <form onSubmit={allocateHousehold} className="mt-5 grid gap-3.5 sm:grid-cols-2">
              <label className="tx-muted text-xs font-medium">Household name<input required className={`${inputClass} mt-1.5`} value={householdName} onChange={(event) => setHouseholdName(event.target.value)} /></label>
              <label className="tx-muted text-xs font-medium">People count<input required type="number" min="1" className={`${inputClass} mt-1.5`} value={peopleCount} onChange={(event) => setPeopleCount(event.target.value)} /></label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <label className={`flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium ${requiresWheelchair ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head' : 'ha-subcard tx-muted'}`}>
                  <input type="checkbox" className="sr-only" checked={requiresWheelchair} onChange={(event) => setRequiresWheelchair(event.target.checked)} />
                  Requires wheelchair access
                </label>
                <label className={`flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium ${requiresMedical ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head' : 'ha-subcard tx-muted'}`}>
                  <input type="checkbox" className="sr-only" checked={requiresMedical} onChange={(event) => setRequiresMedical(event.target.checked)} />
                  Requires medical support
                </label>
              </div>
              <button type="submit" className="btn-teal mt-1 rounded-full px-5 py-2.5 text-xs font-medium sm:col-span-2">Allocate Household</button>
            </form>
            <section className="ha-bt mt-6 pt-5">
              <h3 className="tx-head text-sm font-semibold">Active allocations</h3>
              <div className="mt-3 space-y-2">
                {allocations.filter((item) => !item.checkedOutAt).map((allocation) => (
                  <div key={allocation.id} className="ha-subcard flex items-center justify-between rounded-2xl px-4 py-3">
                    <div>
                      <p className="tx-head text-sm font-medium">{allocation.householdName}</p>
                      <p className="tx-muted text-xs">{allocation.peopleCount} people</p>
                    </div>
                    <button type="button" onClick={() => void checkoutAllocation(allocation.id)} className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium">Check Out</button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {showSupplyModal && shelter && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="ha-card ops-scroll max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl p-6 shadow-2xl">
            <div className="ha-bb flex items-center justify-between pb-4">
              <h2 className="tx-head text-lg font-semibold">Additional supply / capacity request</h2>
              <button type="button" onClick={() => setShowSupplyModal(false)} className="btn-ghost rounded-full px-3 py-1 text-xs">Close</button>
            </div>
            {supplyError && <div role="alert" className="fg-red mt-3 text-xs font-medium">{supplyError}</div>}
            <form onSubmit={submitSupplyRequest} className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <label className="tx-muted text-xs font-medium sm:col-span-2">Resource category<input required className={`${inputClass} mt-1.5`} value={supplyForm.resourceCategory} onChange={(event) => setSupplyForm({ ...supplyForm, resourceCategory: event.target.value })} /></label>
              <label className="tx-muted text-xs font-medium">Quantity<input required type="number" min="1" className={`${inputClass} mt-1.5`} value={supplyForm.quantityNeeded} onChange={(event) => setSupplyForm({ ...supplyForm, quantityNeeded: event.target.value })} /></label>
              <label className="tx-muted text-xs font-medium">Urgency<select className={`${inputClass} mt-1.5`} value={supplyForm.urgency} onChange={(event) => setSupplyForm({ ...supplyForm, urgency: event.target.value })}><option>Low</option><option>Normal</option><option>High</option><option>Critical</option></select></label>
              <label className="tx-muted text-xs font-medium sm:col-span-2">Notes<textarea className={`${textareaClass} mt-1.5`} value={supplyForm.notes} onChange={(event) => setSupplyForm({ ...supplyForm, notes: event.target.value })} /></label>
              <button type="submit" className="btn-teal mt-1 rounded-full px-5 py-2.5 text-xs font-medium sm:col-span-2">Submit Request</button>
            </form>
            <section className="ha-bt mt-6 pt-5">
              <h3 className="tx-head text-sm font-semibold">Submitted requests</h3>
              <div className="mt-3 space-y-2">
                {supplyRequests.map((request) => (
                  <div key={request.id} className="ha-subcard rounded-2xl px-4 py-3">
                    <p className="tx-head text-sm font-medium">{request.resourceCategory} · {request.quantityNeeded}</p>
                    <p className="tx-muted text-xs">{request.urgency} · {request.status}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function ShelterMapClickPicker({
  enabled,
  onLocationSelected,
}: {
  enabled: boolean;
  onLocationSelected: (latitude: number, longitude: number) => void;
}) {
  useMapEvents({
    click: (event) => {
      if (enabled) {
        onLocationSelected(event.latlng.lat, event.latlng.lng);
      }
    },
  });

  return null;
}

function SelectedShelterMapController({
  shelter,
  markerRefs,
}: {
  shelter: Shelter | null;
  markerRefs: MutableRefObject<Record<number, L.Marker | null>>;
}) {
  const map = useMap();

  useEffect(() => {
    if (!shelter) {
      return;
    }

    const position: [number, number] = [shelter.latitude, shelter.longitude];
    map.flyTo(position, Math.max(map.getZoom(), 14), { duration: 1.2 });

    const timeoutId = window.setTimeout(() => {
      markerRefs.current[shelter.id]?.openPopup();
    }, 1250);

    return () => window.clearTimeout(timeoutId);
  }, [map, markerRefs, shelter]);

  return null;
}

function ShelterLocationSearch({ onLocationSelected }: { onLocationSelected: (latitude: number, longitude: number) => void }) {
  const map = useMap();

  useEffect(() => {
    const searchControl = new GeoSearchControl({
      provider: new OpenStreetMapProvider(),
      style: 'bar',
      position: 'topright',
      showMarker: false,
      showPopup: false,
      autoClose: true,
      retainResult: true,
      searchLabel: 'Search for a shelter address',
      theme: 'dark',
      flyTo: { duration: 1.2 },
    });
    const handleSearchResult = (event: L.LeafletEvent & {
      location?: { y?: number; x?: number };
    }) => {
      const latitude = event.location?.y;
      const longitude = event.location?.x;

      if (typeof latitude !== 'number' || typeof longitude !== 'number') {
        return;
      }

      map.flyTo([latitude, longitude], Math.max(map.getZoom(), 14), { duration: 1.2 });
      onLocationSelected(latitude, longitude);
    };

    map.addControl(searchControl);
    map.on('geosearch/showlocation', handleSearchResult);

    return () => {
      map.off('geosearch/showlocation', handleSearchResult);
      map.removeControl(searchControl);
    };
  }, [map, onLocationSelected]);

  return null;
}