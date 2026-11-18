import { useCallback, useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import { HubConnectionBuilder } from '@microsoft/signalr';
import axios from 'axios';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { GeoSearchControl, OpenStreetMapProvider } from 'leaflet-geosearch';
import Sidebar from './Sidebar';
import ThemeToggle from './ThemeToggle';
import 'leaflet/dist/leaflet.css';
import 'leaflet-geosearch/dist/geosearch.css';
import axiosClient from '../api/axiosClient';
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
}

interface CriticalRequest {
  severity: number;
}

const initialFormData: ShelterFormData = {
  name: '',
  latitude: '',
  longitude: '',
  totalCapacity: '',
  currentOccupancy: '',
  contactNumber: '',
  managerEmail: '',
};

const registrationMarkerIcon = L.divIcon({
  className: 'registration-location-marker',
  html: '<span></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

export default function ShelterDashboard() {
  const { token, userEmail, userRole } = useAuth();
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
  const shelterMarkerRefs = useRef<Record<number, L.Marker | null>>({});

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
        setCriticalRequestsCount(response.data.filter((request) => request.severity === 3).length);
      } catch (error: unknown) {
        console.error('Unable to load critical request count:', error);
      }
    };

    void fetchCriticalRequests();
  }, []);

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleLocationSelected = useCallback((latitude: number, longitude: number) => {
    setRegistrationLocation([latitude, longitude]);
    setFormData((previous) => ({
      ...previous,
      latitude: latitude.toFixed(6),
      longitude: longitude.toFixed(6),
    }));
  }, []);

  const handleInspectShelter = useCallback((shelter: Shelter) => {
    setSelectedShelter(shelter);

    document
      .querySelector('.shelters-map')
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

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

  const getShelterIcon = (shelter: Shelter) => {
    const status = getAvailabilityStatus(shelter).label;
    const markerColor =
      status === 'Full' ? '#ef4444' : status === 'Near Capacity' ? '#f59e0b' : '#10b981';

    return L.divIcon({
      className: 'shelter-tactical-marker',
      html: `<span class="shelter-marker-ring" style="--marker-color: ${markerColor}"><span class="shelter-marker-dot"></span></span>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -16],
    });
  };

  if (isShelterManager) {
    return (
      <ShelterManagerDashboard
        userEmail={userEmail}
        shelter={shelters[0] ?? null}
        isLoading={isLoading}
        errorMessage={errorMessage}
        onRefresh={fetchShelters}
      />
    );
  }

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <style>{`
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
            <ThemeToggle />
            <span className="ha-avatar flex h-9 w-9 items-center justify-center rounded-full text-xs font-medium">
              {userEmail.slice(0, 2).toUpperCase() || 'U'}
            </span>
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
                  className="flex items-center rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-[var(--primary-hover)]"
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
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
                  <div className="flex items-center justify-between ha-bb px-6 py-4">
                    <div>
                      <h2 className="tx-head text-[15px] font-semibold">Geospatial Deployment Grid</h2>
                      <p className="tx-muted mt-0.5 text-xs">Verified coordinate positions &amp; safe perimeter</p>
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
                      <SelectedShelterMapController
                        shelter={selectedShelter}
                        markerRefs={shelterMarkerRefs}
                      />
                      <ShelterLocationSearch onLocationSelected={handleLocationSelected} />
                      <ShelterMapClickPicker onLocationSelected={handleLocationSelected} />
                      {shelters.map((shelter) => (
                        <Marker
                          key={shelter.id}
                          position={[shelter.latitude, shelter.longitude]}
                          icon={getShelterIcon(shelter)}
                          ref={(marker) => {
                            shelterMarkerRefs.current[shelter.id] = marker;
                          }}
                        >
                          <Popup>
                            <div className="text-xs tx-body min-w-[140px]">
                              <strong className="mb-1.5 block text-sm tx-head">{shelter.name}</strong>
                              <div className="mb-1 font-medium">Occupancy: <span className="tx-strong">{shelter.currentOccupancy} / {shelter.totalCapacity}</span></div>
                              <div className="tx-muted">Tel: {shelter.contactNumber}</div>
                            </div>
                          </Popup>
                        </Marker>
                      ))}
                      {registrationLocation && (
                        <Marker position={registrationLocation} icon={registrationMarkerIcon}>
                          <Popup>Registration location</Popup>
                        </Marker>
                      )}
                    </MapContainer>
                  </div>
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

                      <div className="grid grid-cols-2 gap-4">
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

                      <div className="pt-2">
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="flex w-full items-center justify-center rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50"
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
              <section className="ha-card overflow-hidden rounded-2xl">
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
                                <button
                                  type="button"
                                  onClick={() => handleInspectShelter(shelter)}
                                  className="btn-ghost inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
                                >
                                  Inspect
                                  <svg className="w-3.5 h-3.5 ml-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
                                  </svg>
                                </button>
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
    </div>
  );
}

function ShelterManagerDashboard({
  userEmail,
  shelter,
  isLoading,
  errorMessage,
  onRefresh,
}: {
  userEmail: string;
  shelter: Shelter | null;
  isLoading: boolean;
  errorMessage: string | null;
  onRefresh: () => Promise<void>;
}) {
  const [occupancy, setOccupancy] = useState(String(shelter?.currentOccupancy ?? 0));
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);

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
            <ThemeToggle />
            <div className="ha-avatar flex h-9 w-9 items-center justify-center rounded-full text-xs font-medium">
              {userEmail.slice(0, 2).toUpperCase() || 'U'}
            </div>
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
    </div>
  );
}

function ShelterMapClickPicker({ onLocationSelected }: { onLocationSelected: (latitude: number, longitude: number) => void }) {
  useMapEvents({
    click: (event) => {
      onLocationSelected(event.latlng.lat, event.latlng.lng);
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