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

const registrationMarkerIcon = L.divIcon({
  className: 'registration-location-marker',
  html: '<span></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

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
    } catch (error) {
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
    try {
      const response = await axiosClient.get<ShelterSupplyRequest[]>('/shelters/supply-requests');
      setSupplyRequests(response.data);
    } catch (error) {
      console.error('Unable to load supply requests:', error);
    }
  };

  const updateSupplyStatus = async (requestId: number, status: string) => {
    try {
      await axiosClient.put(`/shelters/supply-requests/${requestId}/status`, { status });
      await openSupplyReview();
    } catch (error) {
      console.error('Unable to update supply request:', error);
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
  const availablePlaces = shelters.reduce((acc, s) => acc + Math.max(0, s.totalCapacity - s.currentOccupancy), 0);
  const nearCapacityCount = shelters.filter((s) => {
    const ratio = s.totalCapacity > 0 ? s.currentOccupancy / s.totalCapacity : 0;
    return ratio >= 0.85 && ratio < 1 && !s.isFull;
  }).length;
  const fullSheltersCount = shelters.filter((s) => s.isFull || s.currentOccupancy >= s.totalCapacity).length;

  const getAvailabilityStatus = (shelter: Shelter) => {
    if (shelter.isFull || shelter.currentOccupancy >= shelter.totalCapacity) {
      return {
        label: 'Full',
        badge: 'pill-red',
        dot: 'bg-red-500',
        bar: 'bg-red-500',
      };
    }
    const ratio = shelter.totalCapacity > 0 ? shelter.currentOccupancy / shelter.totalCapacity : 0;
    if (ratio >= 0.85) {
      return {
        label: 'Near Capacity',
        badge: 'pill-amber',
        dot: 'bg-amber-500',
        bar: 'bg-amber-500',
      };
    }
    return {
      label: 'Available',
      badge: 'pill-green',
      dot: 'bg-emerald-500',
      bar: 'bg-emerald-500',
    };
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

  return (
    <div className="ha-page shelter-command-center flex h-screen overflow-hidden font-sans antialiased">
      <style>{`
        .shelter-command-center {
          --primary: #10b981;
          --primary-hover: #059669;
          --primary-soft: rgba(16, 185, 129, 0.12);
          --shelter-teal: #14b8a6;
        }
        :root[data-theme="light"] .shelter-command-center {
          --page: linear-gradient(135deg, #f8fafc 0%, #eefbf8 58%, #f1f5f9 100%);
          --surface: rgba(255, 255, 255, 0.94);
          --surface-2: #f1f7f6;
          --line: rgba(13, 148, 136, 0.16);
          --line-soft: rgba(148, 163, 184, 0.18);
          --line-btn: rgba(148, 163, 184, 0.38);
          --shadow: 0 16px 40px rgba(15, 23, 42, 0.08);
        }
        :root[data-theme="dark"] .shelter-command-center {
          --page: #0b1120;
          --header-bg: rgba(11, 17, 32, 0.88);
          --surface: #0f172a;
          --surface-2: #111d2d;
          --line: rgba(45, 212, 191, 0.12);
          --line-soft: rgba(148, 163, 184, 0.09);
          --line-btn: rgba(45, 212, 191, 0.16);
          --shadow: 0 18px 44px rgba(2, 44, 44, 0.24), 0 0 0 1px rgba(45, 212, 191, 0.025);
        }
        .shelter-command-center {
          background:
            radial-gradient(circle at 92% 8%, rgba(16, 185, 129, 0.08), transparent 26rem),
            radial-gradient(circle at 8% 82%, rgba(20, 184, 166, 0.055), transparent 22rem),
            var(--page);
        }
        .shelter-command-center .ha-header {
          border-bottom-color: var(--line);
          backdrop-filter: blur(18px);
        }
        .shelter-command-center .ha-card {
          background: var(--surface);
          border-color: var(--line);
          box-shadow: var(--shadow);
        }
        .shelter-command-center .ha-card.rounded-2xl {
          backdrop-filter: blur(10px);
        }
        .shelter-command-center input:not([type="checkbox"]),
        .shelter-command-center select {
          border-radius: 0.75rem;
          transition: border-color 180ms ease, box-shadow 180ms ease, background-color 180ms ease;
        }
        .shelter-command-center input:not([type="checkbox"]):focus,
        .shelter-command-center select:focus {
          border-color: rgba(20, 184, 166, 0.78) !important;
          box-shadow: 0 0 0 3px rgba(20, 184, 166, 0.14);
          outline: none;
        }
        .shelter-command-center button.bg-\[var\(--primary\)\] {
          border-radius: 9999px;
          background: linear-gradient(90deg, #059669, #10b981);
          box-shadow: 0 10px 24px rgba(16, 185, 129, 0.18);
        }
        .shelter-command-center button.bg-\[var\(--primary\)\]:hover {
          background: linear-gradient(90deg, #10b981, #14b8a6);
          box-shadow: 0 12px 28px rgba(20, 184, 166, 0.28);
        }
        .shelter-command-center .shelter-kpi-grid > .ha-card {
          position: relative;
          min-height: 128px;
          overflow: hidden;
          border-radius: 1.25rem;
        }
        .shelter-command-center .shelter-kpi-grid > .ha-card::before {
          position: absolute;
          inset: 0 auto 0 0;
          width: 3px;
          content: "";
          background: linear-gradient(180deg, #14b8a6, #10b981);
        }
        .shelter-command-center .shelter-kpi-grid > .ha-card:nth-child(3)::before {
          background: linear-gradient(180deg, #f59e0b, #fbbf24);
        }
        .shelter-command-center .shelter-kpi-grid > .ha-card:nth-child(4)::before {
          background: linear-gradient(180deg, #ef4444, #f87171);
        }
        .shelter-command-center .ha-thead {
          background: var(--surface-2);
        }
        .shelter-command-center .ha-row {
          border-bottom: 1px solid var(--line-soft);
        }
        .shelter-command-center .ha-row:last-child {
          border-bottom: 0;
        }
        .shelter-command-center .ha-row:hover {
          background: rgba(16, 185, 129, 0.035);
        }
        .shelter-command-center h1 {
          letter-spacing: -0.035em;
        }
        .shelter-command-center .leaflet-control-geosearch form {
          border-radius: 9999px !important;
          border-color: rgba(20, 184, 166, 0.24) !important;
          box-shadow: 0 12px 30px rgba(2, 44, 44, 0.18) !important;
        }
        .shelter-command-center .leaflet-control-geosearch form input {
          height: 38px;
        }
        .shelter-command-center .btn-ghost {
          border-radius: 9999px;
          border: 1px solid var(--line-btn);
        }
        :root[data-theme="dark"] .shelter-command-center .shelters-map,
        :root[data-theme="dark"] .shelter-command-center #register-form,
        :root[data-theme="dark"] .shelter-command-center .shelter-directory {
          background: rgba(15, 23, 42, 0.96);
          border-color: rgba(45, 212, 191, 0.13);
          box-shadow: 0 22px 50px rgba(2, 44, 44, 0.18);
        }
        .shelters-map .leaflet-container { background: var(--map-bg); font-family: inherit; }
        .shelters-map .leaflet-tile-pane { filter: grayscale(0.2) saturate(0.8); }
        :root[data-theme="dark"] .shelters-map .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(0.9) contrast(0.88) saturate(0.6); }
        
        .shelters-map .leaflet-control-attribution { display: none; }
        .shelters-map .leaflet-popup-content-wrapper { background: var(--surface); color: var(--tx-head); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--popup-shadow); }
        .shelters-map .leaflet-popup-tip { background: var(--surface); }
        .shelters-map .leaflet-popup-content { margin: 10px 14px; font-size: 12px; line-height: 1.5; }
        .shelters-map .leaflet-popup-close-button { color: var(--tx-muted) !important; }
        
        .shelter-tactical-marker { background: transparent; border: 0; }
        .shelter-marker-ring {
          position: relative;
          display: grid;
          width: 30px;
          height: 30px;
          place-items: center;
          border: 1px solid color-mix(in srgb, var(--marker-color) 55%, transparent);
          border-radius: 9999px;
          background: color-mix(in srgb, var(--marker-color) 14%, transparent);
        }
        .shelter-marker-ring::before {
          position: absolute;
          inset: -5px;
          border: 1px solid color-mix(in srgb, var(--marker-color) 30%, transparent);
          border-radius: 9999px;
          content: "";
        }
        .shelter-marker-dot {
          position: relative;
          z-index: 1;
          width: 10px;
          height: 10px;
          border-radius: 9999px;
          background: var(--marker-color);
          box-shadow: 0 0 0 2px var(--map-bg);
        }
        
        .registration-location-marker { background: transparent; border: 0; }
        .registration-location-marker span {
          display: block;
          width: 20px;
          height: 20px;
          border: 3px solid var(--surface);
          border-radius: 9999px;
          background: var(--primary);
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 35%, transparent), var(--popup-shadow);
        }
        
        /* Leaflet GeoSearch Overrides */
        .leaflet-control-geosearch form { border-color: var(--line) !important; background: var(--surface) !important; border-radius: 8px !important; overflow: hidden; }
        .leaflet-control-geosearch form input { color: var(--tx-head) !important; background: transparent !important; }
        .leaflet-control-geosearch .results { border-color: var(--line) !important; background: var(--surface) !important; color: var(--tx-body) !important; }
        .leaflet-control-geosearch .results > * { border-bottom: 1px solid var(--line-soft) !important; }
        .leaflet-control-geosearch .results > *:hover { background: var(--hover) !important; border-color: var(--line-soft) !important; }
        .leaflet-control-geosearch a.reset { color: var(--tx-muted) !important; background: var(--surface-2) !important; }
      `}</style>
      
      <Sidebar activeTab="shelters" criticalRequestsCount={criticalRequestsCount} />

      <main className="relative flex flex-1 flex-col overflow-hidden">
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8 backdrop-blur">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Shelter Command Center</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="ha-card tx-body flex items-center gap-2 rounded-full px-3 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              System connected
            </span>
            {userRole === 'Coordinator' && (
              <button type="button" onClick={() => void openSupplyReview()} className="ha-card rounded-full border-teal-500/20 px-4 py-2 text-xs font-medium tx-head transition-all hover:border-teal-400/40 hover:text-teal-500">
                Review Supply Requests
              </button>
            )}
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto p-8">
          <div className="mx-auto max-w-[1400px] space-y-6">

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Shelter Operations Overview</h1>
                <p className="tx-muted mt-1 text-sm">
                  Tactical logistics and real-time safe zone occupancy across response grid.
                </p>
              </div>

              <div className="flex items-center gap-3">
                {fullSheltersCount > 0 && (
                  <div className="ha-card flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm text-red-500">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true"></span>
                    Shelters at capacity
                  </div>
                )}
                <button
                  onClick={() => document.getElementById('register-form')?.scrollIntoView({ behavior: 'smooth' })}
                  className="flex items-center rounded-full bg-[var(--primary)] px-5 py-2.5 text-xs font-medium text-white shadow-lg shadow-emerald-500/20 transition-all hover:-translate-y-0.5 hover:bg-[var(--primary-hover)] hover:shadow-emerald-400/30"
                >
                  <svg className="w-4 h-4 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                  </svg>
                  Register Safe Shelter
                </button>
              </div>
            </div>

            {isLoading && (
              <div className="ha-card flex items-center gap-3 rounded-2xl p-5 text-sm tx-body">
                <span className="animate-spin inline-block w-4 h-4 border-2 border-[var(--primary)] border-t-transparent rounded-full"></span>
                Polling shelter telemetry...
              </div>
            )}
            {errorMessage && (
              <div className="ha-card rounded-2xl border-l-4 border-l-red-500 bg-[var(--tile-red-bg)] p-5 text-sm tx-head">
                {errorMessage}
              </div>
            )}

            {!isLoading && !errorMessage && (
              <div className="shelter-kpi-grid grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide tx-muted">
                    <span>Registered Shelters</span>
                  </div>
                  <div className="tx-head mt-1 text-[22px] font-semibold tracking-tight">
                    {String(totalShelters).padStart(2, '0')}
                  </div>
                  <div className="mt-2 text-xs font-medium tx-muted">
                    Active coordination
                  </div>
                </div>

                <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide tx-muted">
                    <span>Total Bed Capacity Free</span>
                  </div>
                  <div className="tx-head mt-1 text-[22px] font-semibold tracking-tight">
                    {String(availablePlaces).padStart(2, '0')}
                  </div>
                  <div className="mt-2 text-xs font-medium text-emerald-500">
                    Accepting arrivals
                  </div>
                </div>

                <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide tx-muted">
                    <span>Near Capacity (&ge;85%)</span>
                  </div>
                  <div className="tx-head mt-1 text-[22px] font-semibold tracking-tight">
                    {String(nearCapacityCount).padStart(2, '0')}
                  </div>
                  <div className="mt-2 text-xs font-medium text-amber-500">
                    High utilization warning
                  </div>
                </div>

                <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide tx-muted">
                    <span>Full Shelters</span>
                  </div>
                  <div className="mt-1 text-[22px] font-semibold tracking-tight text-red-500">
                    {String(fullSheltersCount).padStart(2, '0')}
                  </div>
                  <div className="mt-2 text-xs font-medium text-red-500">
                    Redirect incoming
                  </div>
                </div>
              </div>
            )}

            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <section className="ha-card shelters-map flex h-[500px] flex-col overflow-hidden rounded-2xl lg:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-3 ha-bb px-6 py-4">
                    <div>
                      <h2 className="tx-head text-[15px] font-semibold">Geospatial Deployment Grid</h2>
                      <p className="tx-muted mt-0.5 text-xs">Verified coordinate positions &amp; safe perimeter</p>
                    </div>
                    <label className="flex items-center gap-2 text-xs tx-muted">
                      Route from request
                      <select
                        value={selectedRouteRequestId}
                        onChange={(event) => {
                          setSelectedRouteRequestId(event.target.value);
                          setCalculatedRoute(null);
                          setRouteError(null);
                        }}
                        className="max-w-56 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs tx-head"
                      >
                        <option value="">Select an open request</option>
                        {routeRequests.map((request) => (
                          <option key={request.id} value={request.id}>{request.title}</option>
                        ))}
                      </select>
                    </label>
                    <MapLayerToggles layers={mapLayers} onToggle={toggleMapLayer} />
                    <button
                      type="button"
                      aria-pressed={pickModeEnabled}
                      onClick={() => setPickModeEnabled((enabled) => !enabled)}
                      className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                        pickModeEnabled
                          ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head'
                          : 'border-[var(--line)] bg-[var(--surface)] tx-muted'
                      }`}
                    >
                      {pickModeEnabled ? 'Picking from map' : 'Pick on Map'}
                    </button>
                  </div>

                  <div className="flex-1 w-full relative z-0">
                    <MapContainer
                      ref={setRegistrationMap}
                      center={[6.8412, 80.0034]}
                      zoom={10}
                      style={{ height: '100%', width: '100%' }}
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
                            <div className="text-xs tx-body min-w-[140px]">
                              <strong className="mb-1.5 block text-sm tx-head">{shelter.name}</strong>
                              <div className="mb-1 font-medium">Occupancy: <span className="tx-strong">{shelter.currentOccupancy} / {shelter.totalCapacity}</span></div>
                              <div className="tx-muted">Tel: {shelter.contactNumber}</div>
                              <button
                                type="button"
                                disabled={!activeRouteRequest || isCalculatingRoute}
                                onClick={() => void calculateRouteToShelter(shelter)}
                                className="mt-2 rounded-md border border-[var(--primary)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--primary)] disabled:opacity-50"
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
                    <div className="ha-bt flex flex-wrap items-center justify-between gap-2 px-6 py-2 text-xs">
                      {calculatedRoute && (
                        <p className="tx-body">
                          {activeRouteRequest ? `${activeRouteRequest.title} → shelter` : 'Shelter route'}:
                          {' '}{calculatedRoute.distanceKm.toFixed(1)} km · ETA {calculatedRoute.durationMinutes.toFixed(0)} mins
                          {calculatedRoute.source === 'HaversineFallback' && ' · straight-line estimate'}
                        </p>
                      )}
                      {routeError && <p role="alert" className="text-red-500">{routeError}</p>}
                      {mapDataError && <p role="status" className="tx-muted">{mapDataError}</p>}
                    </div>
                  )}
                </section>

                <section id="register-form" className="ha-card flex flex-col justify-between rounded-2xl p-6">
                  <div>
                    <div className="mb-5 flex items-start justify-between ha-bb pb-4">
                      <div>
                        <h3 className="tx-head text-[15px] font-semibold">Register Shelter</h3>
                        <p className="tx-muted mt-0.5 text-xs">Append safe coordinate to active theater</p>
                      </div>
                    </div>

                    {submitMessage && (
                      <div
                        className={`p-4 mb-5 rounded-xl border-l-4 text-sm font-medium tx-head ${
                          submitMessage.includes('expired') || submitMessage.includes('Unable')
                            ? 'border-l-red-500 bg-[var(--tile-red-bg)]'
                            : 'border-l-emerald-500 bg-[var(--tile-green-bg)]'
                        }`}
                      >
                        {submitMessage}
                      </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-4">
                      <div>
                        <label htmlFor="name" className="block text-xs font-medium tx-strong mb-1.5">
                          Shelter Name <span className="text-[var(--primary)]">*</span>
                        </label>
                        <input
                          id="name"
                          name="name"
                          type="text"
                          required
                          value={formData.name}
                          onChange={handleInputChange}
                          placeholder="e.g. Kelaniya Sector Hub"
                          className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head placeholder:tx-faint outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                        />
                      </div>

                      <div>
                        <label htmlFor="contactNumber" className="block text-xs font-medium tx-strong mb-1.5">
                          Comm Contact <span className="text-[var(--primary)]">*</span>
                        </label>
                        <input
                          id="contactNumber"
                          name="contactNumber"
                          type="tel"
                          required
                          value={formData.contactNumber}
                          onChange={handleInputChange}
                          placeholder="e.g. 011 2 345 678"
                          className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head placeholder:tx-faint outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                        />
                      </div>

                      <div>
                        <label htmlFor="managerEmail" className="block text-xs font-medium tx-strong mb-1.5">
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
                            className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 pr-9 text-sm tx-head placeholder:tx-faint outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                          />
                          <svg className="pointer-events-none absolute right-3 top-3 h-4 w-4 tx-faint" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m21 21-4.35-4.35m1.35-5.15a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z"/>
                          </svg>
                          {showManagerSuggestions && (
                            <div role="listbox" className="absolute z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] p-1.5 shadow-xl">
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
                                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--surface-2)]"
                                >
                                  <span className="min-w-0">
                                    <span className="block truncate text-xs font-semibold tx-head">{suggestion.name}</span>
                                    <span className="block truncate text-[11px] tx-muted">{suggestion.email}</span>
                                  </span>
                                  <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--surface-2)] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide tx-muted">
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

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="totalCapacity" className="block text-xs font-medium tx-strong mb-1.5">
                            Total Beds <span className="text-[var(--primary)]">*</span>
                          </label>
                          <input
                            id="totalCapacity"
                            name="totalCapacity"
                            type="number"
                            min="0"
                            required
                            value={formData.totalCapacity}
                            onChange={handleInputChange}
                            className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                          />
                        </div>
                        <div>
                          <label htmlFor="currentOccupancy" className="block text-xs font-medium tx-strong mb-1.5">
                            Occupancy <span className="text-[var(--primary)]">*</span>
                          </label>
                          <input
                            id="currentOccupancy"
                            name="currentOccupancy"
                            type="number"
                            min="0"
                            required
                            value={formData.currentOccupancy}
                            onChange={handleInputChange}
                            className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                          />
                        </div>
                      </div>

                      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold tx-strong">Selected Coordinates</span>
                          <button
                            type="button"
                            onClick={handleUseCurrentLocation}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] font-semibold tx-head transition-colors hover:border-[var(--primary)]"
                          >
                            <svg className="h-3.5 w-3.5 text-[var(--primary)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 2v3m0 14v3m10-10h-3M5 12H2m15.36-5.36-2.12 2.12M8.76 15.24l-2.12 2.12m12.72 0-2.12-2.12M8.76 8.76 6.64 6.64"/>
                              <circle cx="12" cy="12" r="3" strokeWidth="2"/>
                            </svg>
                            Use My Location
                          </button>
                        </div>
                        {gpsStatus && (
                          <p
                            className={`mb-2 text-[10px] ${
                              gpsStatus.startsWith('Approximate location')
                                ? 'rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-amber-700 dark:text-amber-300'
                                : 'tx-muted'
                            }`}
                            role="status"
                          >
                            {gpsStatus}
                          </p>
                        )}
                        <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="latitude" className="block text-xs font-medium tx-strong mb-1.5">
                            Latitude <span className="text-[var(--primary)]">*</span>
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
                            className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head placeholder:tx-faint outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                          />
                        </div>
                        <div>
                          <label htmlFor="longitude" className="block text-xs font-medium tx-strong mb-1.5">
                            Longitude <span className="text-[var(--primary)]">*</span>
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
                            className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head placeholder:tx-faint outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                          />
                        </div>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="facilities" className="block text-xs font-medium tx-strong mb-1.5">
                          Facilities
                        </label>
                        <input
                          id="facilities"
                          name="facilities"
                          type="text"
                          value={formData.facilities}
                          onChange={handleInputChange}
                          placeholder="Medical Bay, Clean Water, Power Backup"
                          className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head outline-none"
                        />
                      </div>

                      <div>
                        <label htmlFor="serviceAvailability" className="block text-xs font-medium tx-strong mb-1.5">
                          Service Availability
                        </label>
                        <select
                          id="serviceAvailability"
                          name="serviceAvailability"
                          value={formData.serviceAvailability}
                          onChange={(event) => setFormData((previous) => ({ ...previous, serviceAvailability: event.target.value }))}
                          className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] p-2.5 text-sm tx-head outline-none"
                        >
                          <option>Open 24/7</option>
                          <option>Limited Services</option>
                          <option>Closed</option>
                        </select>
                      </div>

                      <div className="grid grid-cols-1 gap-2 text-sm tx-body">
                        <label className="flex items-center gap-2">
                          <input type="checkbox" name="isWheelchairAccessible" checked={formData.isWheelchairAccessible} onChange={handleCheckboxChange} />
                          Wheelchair Accessible
                        </label>
                        <label className="flex items-center gap-2">
                          <input type="checkbox" name="hasMedicalSupport" checked={formData.hasMedicalSupport} onChange={handleCheckboxChange} />
                          Medical Support
                        </label>
                        <label className="flex items-center gap-2">
                          <input type="checkbox" name="isFamilyFriendly" checked={formData.isFamilyFriendly} onChange={handleCheckboxChange} />
                          Family Friendly
                        </label>
                      </div>

                      <div className="pt-2">
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="flex w-full items-center justify-center rounded-full bg-gradient-to-r from-emerald-600 to-teal-500 px-5 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/20 transition-all hover:from-emerald-500 hover:to-teal-400 hover:shadow-emerald-400/30 disabled:opacity-50"
                        >
                          {isSubmitting ? (
                            <span className="flex items-center">
                              <span className="animate-spin mr-2 h-4 w-4 border-2 border-white border-t-transparent rounded-full"></span>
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

            {!isLoading && !errorMessage && (
              <section className="shelter-directory ha-card overflow-hidden rounded-2xl">
                <div className="flex flex-col justify-between gap-3 ha-bb px-6 py-5 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="tx-head text-[15px] font-semibold">Shelter Directory & Live Capacity</h3>
                    <p className="tx-muted mt-0.5 text-xs">Sector units, real-time occupancy and communication lines</p>
                  </div>
                </div>

                <div className="ops-scroll overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="ha-bb ha-thead">
                      <tr>
                        <th className="px-6 py-3.5 text-xs font-medium tx-muted">Shelter Identifier</th>
                        <th className="px-6 py-3.5 text-xs font-medium tx-muted">Comms Line</th>
                        <th className="px-6 py-3.5 text-xs font-medium tx-muted">Total Capacity</th>
                        <th className="px-6 py-3.5 text-xs font-medium tx-muted w-56">Occupancy Ratio</th>
                        <th className="px-6 py-3.5 text-xs font-medium tx-muted">Availability Status</th>
                        <th className="px-6 py-3.5 text-xs font-medium tx-muted text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="ha-divide">
                      {shelters.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-6 py-10 text-center tx-faint text-sm">
                            No shelters logged in active sector.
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
                            <tr key={shelter.id} className="ha-row transition-colors group">
                              <td className="px-6 py-4">
                                <div className="font-medium tx-head transition-colors group-hover:text-[var(--primary)]">
                                  {shelter.name}
                                </div>
                                <div className="mt-1 flex items-center text-xs tx-muted">
                                  <svg className="w-3.5 h-3.5 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                                  </svg>
                                  {shelter.latitude.toFixed(4)}, {shelter.longitude.toFixed(4)}
                                </div>
                              </td>

                              <td className="px-6 py-4 tx-body text-sm">
                                {shelter.contactNumber}
                              </td>

                              <td className="px-6 py-4 tx-body text-sm">
                                <span className="font-medium tx-head">{shelter.totalCapacity}</span> beds
                              </td>

                              <td className="px-6 py-4">
                                <div className="flex justify-between items-center text-xs tx-muted mb-2">
                                  <span className="tx-strong">{shelter.currentOccupancy} occupied</span>
                                  <span className="font-medium">{Math.round(occupancyRatio)}%</span>
                                </div>
                                <div className="w-full bg-[var(--line-btn)] rounded-full h-1.5 overflow-hidden">
                                  <div
                                    className={`${status.bar} h-1.5 rounded-full transition-all duration-500`}
                                    style={{ width: `${occupancyRatio}%` }}
                                  ></div>
                                </div>
                              </td>

                              <td className="px-6 py-4">
                                <span className={`ha-pill ${status.badge} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium`}>
                                  <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                                  {status.label}
                                </span>
                              </td>

                              <td className="px-6 py-4 text-right">
                                <div className="flex justify-end gap-2">
                                  <button type="button" onClick={() => void openAllocationModal(shelter)} className="btn-ghost rounded-lg px-2 py-1.5 text-xs font-medium">
                                    Allocate
                                  </button>
                                  <button type="button" onClick={() => setEditShelter(shelter)} className="btn-ghost rounded-lg px-2 py-1.5 text-xs font-medium">
                                    Edit
                                  </button>
                                  <button type="button" onClick={() => void toggleShelterActive(shelter)} className="btn-ghost rounded-lg px-2 py-1.5 text-xs font-medium">
                                    {shelter.isActive ? 'Deactivate' : 'Reactivate'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleInspectShelter(shelter)}
                                    className="btn-ghost inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
                                  >
                                    Inspect
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeleteShelterError(null);
                                      setDeleteShelterTarget(shelter);
                                    }}
                                    className="inline-flex items-center rounded-full border border-red-500/25 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-600 transition-colors hover:border-red-500/45 hover:bg-red-500/15 dark:text-red-300"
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

      {deleteFeedback && (
        <div
          role="status"
          className={`fixed bottom-6 right-6 z-[120] flex max-w-sm items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-xl backdrop-blur ${
            deleteFeedback.type === 'success'
              ? 'border-emerald-500/25 bg-emerald-950/95 text-emerald-100'
              : 'border-red-500/30 bg-red-950/95 text-red-100'
          }`}
        >
          <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${deleteFeedback.type === 'success' ? 'bg-emerald-400' : 'bg-red-400'}`} />
          <span className="flex-1">{deleteFeedback.message}</span>
          <button type="button" onClick={() => setDeleteFeedback(null)} className="ml-2 text-xs opacity-70 hover:opacity-100">Close</button>
        </div>
      )}

      {deleteShelterTarget && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="delete-shelter-title">
          <div className="ha-card w-full max-w-md rounded-2xl p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-red-500/30 bg-red-500/10 text-red-500">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/>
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
              <div role="alert" className="mt-4 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-3 text-sm text-red-600 dark:text-red-300">
                {deleteShelterError}
              </div>
            )}
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={isDeletingShelter}
                onClick={() => {
                  setDeleteShelterTarget(null);
                  setDeleteShelterError(null);
                }}
                className="btn-ghost rounded-full px-4 py-2 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingShelter}
                onClick={() => void confirmDeleteShelter()}
                className="rounded-full border border-red-500/35 bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg shadow-red-500/15 transition-colors hover:bg-red-500 disabled:opacity-50"
              >
                {isDeletingShelter ? 'Deleting...' : 'Delete Shelter'}
              </button>
            </div>
          </div>
        </div>
      )}

      {editShelter && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={saveShelterEdit} className="ha-card max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h2 className="tx-head text-lg font-semibold">Edit Shelter</h2>
              <button type="button" onClick={() => setEditShelter(null)} className="tx-muted">Close</button>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="tx-body text-sm sm:col-span-2">Name
                <input className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={editShelter.name} onChange={(event) => setEditShelter({ ...editShelter, name: event.target.value })} required />
              </label>
              <label className="tx-body text-sm">Total capacity
                <input type="number" min="1" className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={editShelter.totalCapacity} onChange={(event) => setEditShelter({ ...editShelter, totalCapacity: Number(event.target.value) })} />
              </label>
              <label className="tx-body text-sm">Current occupancy
                <input type="number" min="0" className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={editShelter.currentOccupancy} onChange={(event) => setEditShelter({ ...editShelter, currentOccupancy: Number(event.target.value) })} />
              </label>
              <label className="tx-body text-sm sm:col-span-2">Facilities
                <input className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={editShelter.facilities ?? ''} onChange={(event) => setEditShelter({ ...editShelter, facilities: event.target.value })} />
              </label>
              <label className="tx-body text-sm sm:col-span-2">Service availability
                <select className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={editShelter.serviceAvailability} onChange={(event) => setEditShelter({ ...editShelter, serviceAvailability: event.target.value })}>
                  <option>Open 24/7</option>
                  <option>Limited Services</option>
                  <option>Closed</option>
                </select>
              </label>
              <label className="flex items-center gap-2 tx-body text-sm"><input type="checkbox" checked={editShelter.isWheelchairAccessible} onChange={(event) => setEditShelter({ ...editShelter, isWheelchairAccessible: event.target.checked })} />Wheelchair Accessible</label>
              <label className="flex items-center gap-2 tx-body text-sm"><input type="checkbox" checked={editShelter.hasMedicalSupport} onChange={(event) => setEditShelter({ ...editShelter, hasMedicalSupport: event.target.checked })} />Medical Support</label>
              <label className="flex items-center gap-2 tx-body text-sm"><input type="checkbox" checked={editShelter.isFamilyFriendly} onChange={(event) => setEditShelter({ ...editShelter, isFamilyFriendly: event.target.checked })} />Family Friendly</label>
              <label className="tx-body text-sm sm:col-span-2">Contact number
                <input className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={editShelter.contactNumber} onChange={(event) => setEditShelter({ ...editShelter, contactNumber: event.target.value })} />
              </label>
            </div>
            <button type="submit" className="mt-5 w-full rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-white">Save Shelter</button>
          </form>
        </div>
      )}

      {allocationShelter && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="ha-card max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="tx-head text-lg font-semibold">Allocate Household</h2>
                <p className="tx-muted text-xs">{allocationShelter.name} - {Math.max(0, allocationShelter.totalCapacity - allocationShelter.currentOccupancy)} places remaining</p>
              </div>
              <button type="button" onClick={() => setAllocationShelter(null)} className="tx-muted">Close</button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {allocationShelter.isWheelchairAccessible && <span className="ha-pill pill-green rounded-full px-2 py-1 text-xs">Wheelchair accessible</span>}
              {allocationShelter.hasMedicalSupport && <span className="ha-pill pill-blue rounded-full px-2 py-1 text-xs">Medical support</span>}
              {allocationShelter.isFamilyFriendly && <span className="ha-pill pill-violet rounded-full px-2 py-1 text-xs">Family friendly</span>}
            </div>
            {allocationError && <div role="alert" className="mt-4 rounded-lg border-l-4 border-l-red-500 bg-[var(--tile-red-bg)] p-3 text-sm fg-red">{allocationError}</div>}
            <form onSubmit={allocateHousehold} className="mt-5 grid gap-3 sm:grid-cols-2">
              <label className="tx-body text-sm">Household name
                <input required className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={allocationForm.householdName} onChange={(event) => setAllocationForm({ ...allocationForm, householdName: event.target.value })} />
              </label>
              <label className="tx-body text-sm">People count
                <input required type="number" min="1" className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={allocationForm.peopleCount} onChange={(event) => setAllocationForm({ ...allocationForm, peopleCount: event.target.value })} />
              </label>
              <label className="flex items-center gap-2 text-sm tx-body"><input type="checkbox" checked={allocationForm.requiresWheelchair} onChange={(event) => setAllocationForm({ ...allocationForm, requiresWheelchair: event.target.checked })} />Requires wheelchair access</label>
              <label className="flex items-center gap-2 text-sm tx-body"><input type="checkbox" checked={allocationForm.requiresMedical} onChange={(event) => setAllocationForm({ ...allocationForm, requiresMedical: event.target.checked })} />Requires medical support</label>
              <button type="submit" className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white sm:col-span-2">Allocate Household</button>
            </form>
            <section className="mt-6">
              <h3 className="tx-head text-sm font-semibold">Active allocations</h3>
              <div className="ha-divide mt-2">
                {allocations.filter((allocation) => !allocation.checkedOutAt).length === 0 ? (
                  <p className="tx-muted py-3 text-xs">No active allocations.</p>
                ) : allocations.filter((allocation) => !allocation.checkedOutAt).map((allocation) => (
                  <div key={allocation.id} className="flex items-center justify-between py-3">
                    <div><p className="tx-strong text-sm font-medium">{allocation.householdName}</p><p className="tx-muted text-xs">{allocation.peopleCount} people{allocation.specialNeeds ? ` - ${allocation.specialNeeds}` : ''}</p></div>
                    <button type="button" onClick={() => void checkoutAllocation(allocation.id)} className="rounded-lg border border-[var(--line-btn)] px-3 py-1.5 text-xs tx-strong">Check Out</button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {showSupplyReview && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="ha-card max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h2 className="tx-head text-lg font-semibold">Supply Request Review</h2>
              <button type="button" onClick={() => setShowSupplyReview(false)} className="tx-muted">Close</button>
            </div>
            <div className="ha-divide mt-4">
              {supplyRequests.map((request) => (
                <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div><p className="tx-strong text-sm font-medium">{request.resourceCategory} - {request.quantityNeeded}</p><p className="tx-muted text-xs">{request.urgency} - {request.status} - Shelter #{request.shelterId}</p></div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void updateSupplyStatus(request.id, 'Approved')} className="rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs text-white">Approve</button>
                    <button type="button" onClick={() => void updateSupplyStatus(request.id, 'Fulfilled')} className="rounded-lg border border-[var(--line-btn)] px-3 py-1.5 text-xs tx-strong">Fulfill</button>
                  </div>
                </div>
              ))}
              {supplyRequests.length === 0 && <p className="tx-muted py-4 text-sm">No supply requests.</p>}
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
    <div className="flex h-screen overflow-hidden ha-page font-sans antialiased">
      <Sidebar activeTab="shelters" />
      <main className="relative flex flex-1 flex-col overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]"
          aria-hidden="true"
        ></div>
        
        <header className="ha-header flex h-16 flex-shrink-0 items-center justify-between px-8 sticky top-0 z-10 backdrop-blur">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="mx-1.5 tx-faint">/</span>
            <span className="tx-head font-medium">Shelter Management</span>
          </div>
          <div className="flex items-center gap-3">
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto p-8">
          <div className="mx-auto max-w-[1400px] space-y-6">
            <div>
              <h1 className="tx-head text-[26px] font-semibold tracking-tight">My Shelter Overview</h1>
              <p className="tx-muted mt-1 text-sm">
                Monitor your shelter headcount and incoming response needs.
              </p>
            </div>

            {isLoading && (
              <div role="status" className="ha-card rounded-2xl p-5 text-sm tx-body">
                Loading shelter telemetry...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="ha-card rounded-2xl border-l-4 border-l-red-500 bg-[var(--tile-red-bg)] p-5 text-sm tx-head">
                {errorMessage}
              </div>
            )}

            {!isLoading && !errorMessage && (
              <>
                <section className="ha-card rounded-2xl p-8 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-6">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide tx-muted">Current Occupancy</p>
                      <p className="tx-head mt-2 text-[40px] font-bold tracking-tight tabular-nums">
                        {currentOccupancy}
                        <span className="ml-2 text-2xl font-medium tx-muted">/ {maximumCapacity}</span>
                      </p>
                      <p className="mt-3 text-sm font-medium tx-body">{shelter?.name ?? 'Shelter record unavailable'}</p>
                    </div>
                    <div className="min-w-[240px] flex-1 sm:max-w-sm">
                      <div className="flex justify-between text-xs font-medium uppercase tracking-wide tx-muted">
                        <span>Capacity utilization</span>
                        <span className={occupancyPercent >= 85 ? 'text-amber-500 font-bold' : 'text-[var(--primary)] font-bold'}>{occupancyPercent}%</span>
                      </div>
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--line-btn)]">
                        <div
                          className={`h-full rounded-full ${occupancyPercent >= 100 ? 'bg-red-500' : occupancyPercent >= 85 ? 'bg-amber-500' : 'bg-[var(--primary)]'}`}
                          style={{ width: `${occupancyPercent}%` }}
                        ></div>
                      </div>
                    </div>
                  </div>
                  <div className="mt-8 flex flex-wrap items-end gap-3 ha-bt pt-6">
                    <div>
                      <label htmlFor="occupancy" className="text-xs font-medium uppercase tracking-wide tx-muted">
                        Update live headcount
                      </label>
                      <input
                        id="occupancy"
                        type="number"
                        min="0"
                        max={maximumCapacity}
                        value={occupancy}
                        onChange={(event) => setOccupancy(event.target.value)}
                        className="mt-2 block w-40 rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 text-sm tx-head outline-none transition-colors focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isUpdating || !shelter}
                      onClick={() => void handleUpdateOccupancy()}
                      className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isUpdating ? 'Updating...' : 'Update Occupancy'}
                    </button>
                    <button type="button" onClick={() => setShowAllocation(true)} disabled={!shelter} className="rounded-lg border border-[var(--line-btn)] px-4 py-2 text-sm font-medium tx-strong">
                      Allocate Household
                    </button>
                    <button type="button" onClick={() => setShowSupplyModal(true)} disabled={!shelter} className="rounded-lg border border-[var(--line-btn)] px-4 py-2 text-sm font-medium tx-strong">
                      Request Additional Supplies / Capacity
                    </button>
                    {updateMessage && <p role="status" className="ml-2 text-xs font-medium tx-body">{updateMessage}</p>}
                  </div>
                </section>

                <section className="ha-card overflow-hidden rounded-2xl">
                  <div className="ha-bb px-6 py-5">
                    <h2 className="text-[15px] font-semibold tx-head">Incoming Dispatches</h2>
                    <p className="tx-muted mt-0.5 text-xs">Placeholder for incoming shelter logistics</p>
                  </div>
                  <div className="ops-scroll overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="ha-bb ha-thead">
                        <tr>
                          <th className="px-6 py-3.5 text-xs font-medium tx-muted">Dispatch</th>
                          <th className="px-6 py-3.5 text-xs font-medium tx-muted">Type</th>
                          <th className="px-6 py-3.5 text-xs font-medium tx-muted">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td colSpan={3} className="px-6 py-10 text-center text-sm tx-faint">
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
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="ha-card max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <div><h2 className="tx-head text-lg font-semibold">Allocate Household</h2><p className="tx-muted text-xs">{Math.max(0, shelter.totalCapacity - shelter.currentOccupancy)} places remaining</p></div>
              <button type="button" onClick={() => setShowAllocation(false)} className="tx-muted">Close</button>
            </div>
            {allocationError && <div role="alert" className="mt-4 rounded-lg border-l-4 border-l-red-500 bg-[var(--tile-red-bg)] p-3 text-sm fg-red">{allocationError}</div>}
            <form onSubmit={allocateHousehold} className="mt-5 grid gap-3 sm:grid-cols-2">
              <label className="tx-body text-sm">Household name<input required className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={householdName} onChange={(event) => setHouseholdName(event.target.value)} /></label>
              <label className="tx-body text-sm">People count<input required type="number" min="1" className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={peopleCount} onChange={(event) => setPeopleCount(event.target.value)} /></label>
              <label className="flex items-center gap-2 text-sm tx-body"><input type="checkbox" checked={requiresWheelchair} onChange={(event) => setRequiresWheelchair(event.target.checked)} />Requires wheelchair access</label>
              <label className="flex items-center gap-2 text-sm tx-body"><input type="checkbox" checked={requiresMedical} onChange={(event) => setRequiresMedical(event.target.checked)} />Requires medical support</label>
              <button type="submit" className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white sm:col-span-2">Allocate Household</button>
            </form>
            <section className="mt-6"><h3 className="tx-head text-sm font-semibold">Active allocations</h3>
              {allocations.filter((item) => !item.checkedOutAt).map((allocation) => (
                <div key={allocation.id} className="flex items-center justify-between ha-bb py-3">
                  <div><p className="tx-strong text-sm font-medium">{allocation.householdName}</p><p className="tx-muted text-xs">{allocation.peopleCount} people</p></div>
                  <button type="button" onClick={() => void checkoutAllocation(allocation.id)} className="rounded-lg border border-[var(--line-btn)] px-3 py-1.5 text-xs tx-strong">Check Out</button>
                </div>
              ))}
            </section>
          </div>
        </div>
      )}

      {showSupplyModal && shelter && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="ha-card max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl p-6">
            <div className="flex items-center justify-between"><h2 className="tx-head text-lg font-semibold">Additional Supply / Capacity Request</h2><button type="button" onClick={() => setShowSupplyModal(false)} className="tx-muted">Close</button></div>
            {supplyError && <div role="alert" className="mt-3 fg-red text-sm">{supplyError}</div>}
            <form onSubmit={submitSupplyRequest} className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="tx-body text-sm sm:col-span-2">Resource category<input required className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={supplyForm.resourceCategory} onChange={(event) => setSupplyForm({ ...supplyForm, resourceCategory: event.target.value })} /></label>
              <label className="tx-body text-sm">Quantity<input required type="number" min="1" className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={supplyForm.quantityNeeded} onChange={(event) => setSupplyForm({ ...supplyForm, quantityNeeded: event.target.value })} /></label>
              <label className="tx-body text-sm">Urgency<select className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={supplyForm.urgency} onChange={(event) => setSupplyForm({ ...supplyForm, urgency: event.target.value })}><option>Low</option><option>Normal</option><option>High</option><option>Critical</option></select></label>
              <label className="tx-body text-sm sm:col-span-2">Notes<textarea className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 tx-head" value={supplyForm.notes} onChange={(event) => setSupplyForm({ ...supplyForm, notes: event.target.value })} /></label>
              <button type="submit" className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white sm:col-span-2">Submit Request</button>
            </form>
            <section className="mt-6"><h3 className="tx-head text-sm font-semibold">Submitted requests</h3>
              {supplyRequests.map((request) => <div key={request.id} className="ha-bb py-3"><p className="tx-strong text-sm">{request.resourceCategory} - {request.quantityNeeded}</p><p className="tx-muted text-xs">{request.urgency} - {request.status}</p></div>)}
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