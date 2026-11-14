import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { HubConnectionBuilder } from '@microsoft/signalr';
import axios from 'axios';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { GeoSearchControl, OpenStreetMapProvider } from 'leaflet-geosearch';
import Sidebar from './Sidebar';
import 'leaflet/dist/leaflet.css';
import 'leaflet-geosearch/dist/geosearch.css';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';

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
  // --- EXISTING STATE (Preserved) ---
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [formData, setFormData] = useState<ShelterFormData>(initialFormData);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [criticalRequestsCount, setCriticalRequestsCount] = useState(0);
  const [registrationLocation, setRegistrationLocation] = useState<[number, number] | null>(null);

  // --- EXISTING LOGIC & API CALLS (Preserved) ---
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
    if (!token) {
      return;
    }

    const connection = new HubConnectionBuilder()
      .withUrl('http://localhost:5129/crisishub', {
        accessTokenFactory: () => token,
      })
      .build();

    connection.on('ReceiveEmergencyUpdate', () => {
      void fetchShelters();
    });

    connection.start().catch((error: unknown) => {
      console.error('Failed to start shelter updates connection:', error);
    });

    return () => {
      connection.off('ReceiveEmergencyUpdate');
      void connection.stop().catch((error: unknown) => {
        console.error('Failed to stop shelter updates connection:', error);
      });
    };
  }, [fetchShelters, token]);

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

  // --- DERIVED METRICS FOR DASHBOARD CARDS ---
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
        badge: 'bg-red-500/10 text-red-300 border-red-500/25',
        dot: 'bg-red-500',
        bar: 'bg-red-500',
      };
    }
    const ratio = shelter.totalCapacity > 0 ? shelter.currentOccupancy / shelter.totalCapacity : 0;
    if (ratio >= 0.85) {
      return {
        label: 'Near Capacity',
        badge: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
        dot: 'bg-amber-500',
        bar: 'bg-amber-500',
      };
    }
    return {
      label: 'Available',
      badge: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25',
      dot: 'bg-cyan-400',
      bar: 'bg-cyan-400',
    };
  };

  const getShelterIcon = (shelter: Shelter) => {
    const status = getAvailabilityStatus(shelter).label;
    const markerColor =
      status === 'Full' ? '#f43f5e' : status === 'Near Capacity' ? '#f59e0b' : '#22d3ee';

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
    <div className="flex h-screen overflow-hidden bg-[#050b17] font-sans text-slate-200">
      <style>{`
        .leaflet-tile-pane {
          filter: grayscale(0.8) brightness(0.5) sepia(0.4) hue-rotate(180deg) saturate(1.5);
        }
        .shelter-tactical-marker {
          background: transparent;
          border: 0;
        }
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
          box-shadow: 0 0 0 2px #08111f;
        }
        .registration-location-marker {
          background: transparent;
          border: 0;
        }
        .registration-location-marker span {
          display: block;
          width: 20px;
          height: 20px;
          border: 3px solid #f8fafc;
          border-radius: 9999px;
          background: #06b6d4;
          box-shadow: 0 0 0 3px rgb(6 182 212 / 35%), 0 4px 12px rgb(0 0 0 / 55%);
        }
        .leaflet-control-geosearch form {
          border-color: #1a3049 !important;
          background: #08111f !important;
        }
        .leaflet-control-geosearch input {
          color: #e2e8f0 !important;
        }
        .leaflet-control-geosearch .results {
          border-color: #1a3049 !important;
          background: #0b1729 !important;
          color: #cbd5e1 !important;
        }
      `}</style>
      {/* Sidebar Component */}
      <Sidebar activeTab="shelters" criticalRequestsCount={criticalRequestsCount} />

      {/* Main Command Center Layout */}
      <main className="relative flex flex-1 flex-col overflow-hidden bg-[#050b17]">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]" aria-hidden="true"></div>

        {/* Top Navbar */}
        <header className="flex h-16 flex-shrink-0 items-center justify-between border-b border-[#111f33] px-6">
          <div className="flex items-center space-x-3 font-mono text-[11px] uppercase tracking-[0.25em]">
            <span className="text-slate-500">Human Aid</span>
            <span className="text-slate-600">/</span>
            <span className="font-semibold text-cyan-400">Shelter Command Center</span>
          </div>

          <div className="flex items-center space-x-4">
            {/* System Online Badge */}
            <div className="flex items-center rounded-md border border-[#163046] bg-[#0a1628]/70 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.15em]">
              <span className="flex h-2 w-2 relative mr-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75"></span>
                <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-400"></span>
              </span>
              <span className="font-semibold text-cyan-300">System connected</span>
              <span className="ml-3 border-l border-[#1a3049] pl-3 text-slate-500">Prototype</span>
            </div>

            {/* Operator Identifier */}
            <div className="flex items-center space-x-3 border-l border-[#111f33] pl-4">
              <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#1a3049] bg-[#0c1b30] font-mono text-xs font-bold text-cyan-300">
                {userEmail.slice(0, 2).toUpperCase() || 'U'}
              </div>
              <div className="hidden md:block">
                <div className="text-sm font-semibold text-slate-100">{userEmail || 'User'}</div>
                <div className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500">{userRole || 'User'}</div>
              </div>
            </div>
          </div>
        </header>

        {/* Dashboard Content Stream */}
        <div className="flex-1 overflow-auto scroll-smooth p-6 lg:p-8">
          <div className="mx-auto max-w-7xl space-y-6">

            {/* Operations Sub-Header */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-500/80">
                  {'// Theater: Western Province'}
                </div>
                <h1 className="mt-2 text-2xl font-medium text-slate-50">Shelter Operations Overview</h1>
                <p className="mt-1 text-sm text-slate-400">
                  Tactical logistics and real-time safe zone occupancy across response grid.
                </p>
              </div>

              <div className="flex items-center space-x-3">
                {fullSheltersCount > 0 && (
                  <div className="flex items-center gap-2 rounded-md border border-red-500/25 bg-red-500/5 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.2em] text-red-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true"></span>
                    Shelters at capacity
                  </div>
                )}
                <button
                  onClick={() => document.getElementById('register-form')?.scrollIntoView({ behavior: 'smooth' })}
                  className="flex items-center rounded-md border border-[#1a3049] bg-[#0a1628] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300 transition-colors hover:bg-[#0f1f35] hover:text-cyan-200"
                >
                  <svg className="w-3.5 h-3.5 mr-2 stroke-[2.5]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                  </svg>
                  Register Safe Shelter
                </button>
              </div>
            </div>

            {/* Loading & Error Alerts */}
            {isLoading && (
              <div className="flex items-center gap-3 rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-4 font-mono text-xs text-slate-300">
                <span className="animate-spin mr-3 inline-block w-4 h-4 border-2 border-cyan-400 border-t-transparent rounded-full"></span>
                POLLING SHELTER TELEMETRY MATRIX...
              </div>
            )}
            {errorMessage && (
              <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-4 font-mono text-xs text-red-300">
                {errorMessage}
              </div>
            )}

            {/* Command Stat Cards Grid */}
            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">

                {/* Total Shelters Card */}
                <div className="rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-5">
                  <div className="flex justify-between items-center text-[10px] font-mono tracking-wider text-slate-400 uppercase">
                    <span>Registered Shelters</span>
                    <span className="font-semibold text-slate-500">LOC-ALL</span>
                  </div>
                  <div className="mt-2 font-mono text-4xl font-bold tracking-tight text-slate-50">
                    {String(totalShelters).padStart(2, '0')}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#13283d] pt-3 text-[11px] font-mono text-slate-400">
                    <span>STATUS</span>
                    <span className="text-slate-400">ACTIVE COORD</span>
                  </div>
                </div>

                {/* Available Places Card */}
                <div className="rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-5">
                  <div className="flex justify-between items-center text-[10px] font-mono tracking-wider text-slate-400 uppercase">
                    <span>Total Bed Capacity Free</span>
                    <span className="text-emerald-400 font-semibold">CAP-FREE</span>
                  </div>
                  <div className="mt-2 font-mono text-4xl font-bold tracking-tight text-slate-50">
                    {String(availablePlaces).padStart(2, '0')}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#13283d] pt-3 text-[11px] font-mono text-slate-400">
                    <span>AVAILABILITY</span>
                    <span className="text-slate-400">ACCEPTING ARRIVALS</span>
                  </div>
                </div>

                {/* Near Capacity Warning Card */}
                <div className="rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-5">
                  <div className="flex justify-between items-center text-[10px] font-mono tracking-wider text-amber-400/80 uppercase">
                    <span>Near Capacity (&ge;85%)</span>
                    <span className="text-amber-400 font-semibold">WARN-CAP</span>
                  </div>
                  <div className="mt-2 font-mono text-4xl font-bold tracking-tight text-slate-50">
                    {String(nearCapacityCount).padStart(2, '0')}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#13283d] pt-3 text-[11px] font-mono text-slate-400">
                    <span>THRESHOLD</span>
                    <span className="text-slate-400">&gt; 85% OCCUPIED</span>
                  </div>
                </div>

                {/* Full Shelters Red Alert Card */}
                <div className="rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-5">
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-red-300">
                    <span>Full Shelters</span>
                    <span className="font-semibold text-red-300">SEV-CRIT</span>
                  </div>
                  <div className="mt-2 font-mono text-4xl font-bold tracking-tight text-red-300">
                    {String(fullSheltersCount).padStart(2, '0')}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#13283d] pt-3 text-[11px] font-mono text-red-300">
                    <span>ACTION</span>
                    <span className="font-bold uppercase tracking-wider text-red-300">REDIRECT INCOMING</span>
                  </div>
                </div>

              </div>
            )}

            {/* Tactical Grid: Map & System Telemetry Bar */}
            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">

                {/* Map Section (2 Columns) */}
                <section className="flex h-[480px] flex-col overflow-hidden rounded-xl border border-[#13283d] bg-[#0a1628]/70 lg:col-span-2">
                  <div className="z-10 flex items-center justify-between border-b border-[#13283d] bg-[#08111f]/60 p-4">
                    <div>
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-100">
                        GEOSPATIAL DEPLOYMENT GRID
                      </h3>
                      <p className="mt-1 font-mono text-[11px] text-slate-500">Verified coordinate positions &amp; safe perimeter</p>
                    </div>
                    <div className="flex items-center space-x-2 rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-1 font-mono text-[10px] text-slate-400">
                      <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse"></span>
                      <span>6.9271°N, 79.8612°E</span>
                    </div>
                  </div>

                  <div className="flex-1 w-full relative z-0">
                    <MapContainer
                      center={[6.8412, 80.0034]}
                      zoom={10}
                      style={{ height: '100%', width: '100%', background: '#0a0a0a' }}
                    >
                      <TileLayer
                        attribution="&copy; OpenStreetMap contributors"
                        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                        maxZoom={19}
                      />
                      <ShelterLocationSearch onLocationSelected={handleLocationSelected} />
                      <ShelterMapClickPicker onLocationSelected={handleLocationSelected} />
                      {shelters.map((shelter) => (
                        <Marker
                          key={shelter.id}
                          position={[shelter.latitude, shelter.longitude]}
                          icon={getShelterIcon(shelter)}
                        >
                          <Popup>
                            <div className="bg-[#0b1729] p-1 font-mono text-xs text-slate-200">
                              <strong className="mb-1 block text-cyan-300">{shelter.name}</strong>
                              <div>Occupancy: {shelter.currentOccupancy} / {shelter.totalCapacity}</div>
                              <div className="mt-1 text-[10px] text-slate-500">Tel: {shelter.contactNumber}</div>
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

                {/* Registration Form (1 Column) */}
                <section id="register-form" className="flex flex-col justify-between rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-5">
                  <div>
                    <div className="mb-4 flex items-center justify-between border-b border-[#13283d] pb-3">
                      <div>
                        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-100">
                          REGISTER SHELTER
                        </h3>
                        <p className="mt-1 font-mono text-[11px] text-slate-500">Append safe coordinate to active theater</p>
                      </div>
                      <span className="rounded border border-[#1a3049] bg-[#08111f] px-2 py-0.5 font-mono text-[10px] text-slate-400">
                        REQ-INPUT
                      </span>
                    </div>

                    {submitMessage && (
                      <div
                        className={`p-3 mb-4 rounded-lg border font-mono text-xs ${
                          submitMessage.includes('expired') || submitMessage.includes('Unable')
                            ? 'border-red-500/25 bg-red-500/5 text-red-300'
                            : 'border-emerald-500/25 bg-emerald-500/5 text-emerald-300'
                        }`}
                      >
                        {submitMessage}
                      </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-3.5">
                      <div>
                        <label htmlFor="name" className="block text-[11px] font-mono text-slate-300 mb-1 uppercase tracking-wider">
                          Shelter Name <span className="text-cyan-400">*</span>
                        </label>
                        <input
                          id="name"
                          name="name"
                          type="text"
                          required
                          value={formData.name}
                          onChange={handleInputChange}
                          placeholder="e.g. Kelaniya Sector Hub"
                          className="w-full rounded-md border border-[#1a3049] bg-[#08111f] p-2.5 font-mono text-xs text-slate-200 placeholder-slate-600 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                        />
                      </div>

                      <div>
                        <label htmlFor="contactNumber" className="block text-[11px] font-mono text-slate-300 mb-1 uppercase tracking-wider">
                          Comm Contact <span className="text-cyan-400">*</span>
                        </label>
                        <input
                          id="contactNumber"
                          name="contactNumber"
                          type="tel"
                          required
                          value={formData.contactNumber}
                          onChange={handleInputChange}
                          placeholder="e.g. 011 2 345 678"
                          className="w-full rounded-md border border-[#1a3049] bg-[#08111f] p-2.5 font-mono text-xs text-slate-200 placeholder-slate-600 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                        />
                      </div>

                      <div>
                        <label htmlFor="managerEmail" className="block text-[11px] font-mono text-slate-300 mb-1 uppercase tracking-wider">
                          Manager Email <span className="text-slate-500">(optional)</span>
                        </label>
                        <input
                          id="managerEmail"
                          name="managerEmail"
                          type="email"
                          value={formData.managerEmail}
                          onChange={handleInputChange}
                          placeholder="manager@example.com"
                          className="w-full rounded-md border border-[#1a3049] bg-[#08111f] p-2.5 font-mono text-xs text-slate-200 placeholder-slate-600 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="totalCapacity" className="block text-[11px] font-mono text-slate-300 mb-1 uppercase tracking-wider">
                            Total Beds <span className="text-cyan-400">*</span>
                          </label>
                          <input
                            id="totalCapacity"
                            name="totalCapacity"
                            type="number"
                            min="0"
                            required
                            value={formData.totalCapacity}
                            onChange={handleInputChange}
                            className="w-full rounded-md border border-[#1a3049] bg-[#08111f] p-2.5 font-mono text-xs text-slate-200 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                          />
                        </div>
                        <div>
                          <label htmlFor="currentOccupancy" className="block text-[11px] font-mono text-slate-300 mb-1 uppercase tracking-wider">
                            Occupancy <span className="text-cyan-400">*</span>
                          </label>
                          <input
                            id="currentOccupancy"
                            name="currentOccupancy"
                            type="number"
                            min="0"
                            required
                            value={formData.currentOccupancy}
                            onChange={handleInputChange}
                            className="w-full rounded-md border border-[#1a3049] bg-[#08111f] p-2.5 font-mono text-xs text-slate-200 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="latitude" className="block text-[11px] font-mono text-slate-300 mb-1 uppercase tracking-wider">
                            Latitude <span className="text-cyan-400">*</span>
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
                            className="w-full rounded-md border border-[#1a3049] bg-[#08111f] p-2.5 font-mono text-xs text-slate-200 placeholder-slate-600 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                          />
                        </div>
                        <div>
                          <label htmlFor="longitude" className="block text-[11px] font-mono text-slate-300 mb-1 uppercase tracking-wider">
                            Longitude <span className="text-cyan-400">*</span>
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
                            className="w-full rounded-md border border-[#1a3049] bg-[#08111f] p-2.5 font-mono text-xs text-slate-200 placeholder-slate-600 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                          />
                        </div>
                      </div>

                      <div className="pt-2">
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="flex w-full items-center justify-center rounded-md border border-[#1a3049] bg-[#0a1628] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-widest text-cyan-300 transition-colors hover:bg-[#0f1f35] hover:text-cyan-200 disabled:opacity-50"
                        >
                          {isSubmitting ? (
                            <span className="flex items-center">
                              <span className="animate-spin mr-2 h-3.5 w-3.5 border-2 border-black border-t-transparent rounded-full"></span>
                              RECORDING ENTRY...
                            </span>
                          ) : (
                            'COMMIT SHELTER TO NETWORK'
                          )}
                        </button>
                      </div>
                    </form>
                  </div>
                </section>

              </div>
            )}

            {/* Tactical Directory Data Table */}
            {!isLoading && !errorMessage && (
              <section className="overflow-hidden rounded-xl border border-[#13283d] bg-[#0a1628]/70">
                <div className="flex flex-col justify-between gap-2 border-b border-[#13283d] bg-[#08111f]/60 p-4 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-100">
                      SHELTER DIRECTORY & LIVE CAPACITY METRICS
                    </h3>
                    <p className="mt-1 font-mono text-[11px] text-slate-500">Sector units, real-time occupancy and communication lines</p>
                  </div>
                  <div className="flex items-center space-x-2 font-mono text-[10px] uppercase tracking-[0.15em] text-slate-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse"></span>
                    <span>FEED: REALTIME STREAM</span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="border-b border-[#13283d] bg-[#08111f]/60 text-[10px] uppercase tracking-widest text-slate-500">
                      <tr>
                        <th className="px-5 py-3.5 font-semibold">Shelter Identifier</th>
                        <th className="px-5 py-3.5 font-semibold">Comms Line</th>
                        <th className="px-5 py-3.5 font-semibold">Total Capacity</th>
                        <th className="px-5 py-3.5 font-semibold w-56">Occupancy Ratio</th>
                        <th className="px-5 py-3.5 font-semibold">Availability Status</th>
                        <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#102236]">
                      {shelters.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-5 py-8 text-center text-slate-500 font-mono">
                            // NO SHELTERS LOGGED IN ACTIVE SECTOR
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
                            <tr
                              key={shelter.id}
                              className="group transition-colors hover:bg-white/[0.02]"
                            >
                              <td className="px-5 py-4">
                                <div className="font-sans font-semibold text-slate-100 transition-colors group-hover:text-cyan-300">
                                  {shelter.name}
                                </div>
                                <div className="mt-0.5 flex items-center font-mono text-[10px] text-slate-500">
                                  <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                                  </svg>
                                  {shelter.latitude.toFixed(4)}, {shelter.longitude.toFixed(4)}
                                </div>
                              </td>

                              <td className="px-5 py-4 text-slate-300 font-mono">
                                {shelter.contactNumber}
                              </td>

                              <td className="px-5 py-4 text-slate-300 font-mono">
                                <span className="font-bold text-slate-100">{shelter.totalCapacity}</span> beds
                              </td>

                              <td className="px-5 py-4">
                                <div className="flex justify-between items-center text-[10px] text-slate-400 mb-1.5 font-mono">
                                  <span className="text-slate-200">{shelter.currentOccupancy} occupied</span>
                                  <span className="text-slate-400">{Math.round(occupancyRatio)}%</span>
                                </div>
                                <div className="w-full bg-slate-800/80 rounded-full h-1.5 overflow-hidden">
                                  <div
                                    className={`${status.bar} h-1.5 rounded-full transition-all duration-500`}
                                    style={{ width: `${occupancyRatio}%` }}
                                  ></div>
                                </div>
                              </td>

                              <td className="px-5 py-4">
                                <span
                                  className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-mono border ${status.badge}`}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full mr-2 ${status.dot}`}></span>
                                  {status.label}
                                </span>
                              </td>

                              <td className="px-5 py-4 text-right">
                                <button className="inline-flex items-center font-mono text-xs uppercase tracking-wider text-cyan-400 hover:text-cyan-300 hover:underline">
                                  Inspect
                                  <svg className="w-3 h-3 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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

            {/* System Status Footer Banner */}
            <div className="flex items-center justify-between rounded-xl border border-[#13283d] bg-[#0a1628]/60 p-3 font-mono text-[11px] text-slate-400">
              <div className="flex items-center space-x-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400"></span>
                <span>SIGNAL FEED: STABLE</span>
                <span className="text-white/20">|</span>
                <span>CH: ReceiveEmergencyUpdate</span>
              </div>
              <div className="hidden sm:block text-slate-500">
                PROTOTYPE ENVIRONMENT • WESTERN PROVINCE RESPONSE
              </div>
            </div>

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
            <div className="flex h-screen overflow-hidden bg-[#050b17] font-sans text-slate-200">
              <Sidebar activeTab="shelters" />
              <main className="relative flex flex-1 flex-col overflow-hidden bg-[#050b17]">
                <div
                  className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]"
                  aria-hidden="true"
                ></div>
                <header className="flex h-16 flex-shrink-0 items-center justify-between border-b border-[#111f33] px-6">
                  <div className="font-mono text-[11px] uppercase tracking-[0.25em]">
                    <span className="text-slate-500">Human Aid</span>
                    <span className="mx-3 text-slate-600">/</span>
                    <span className="font-semibold text-cyan-400">Shelter Management</span>
                  </div>
                  <div className="flex items-center gap-3 border-l border-[#111f33] pl-4">
                    <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#1a3049] bg-[#0c1b30] font-mono text-xs font-bold text-cyan-300">
                      {userEmail.slice(0, 2).toUpperCase() || 'U'}
                    </div>
                    <div className="hidden md:block">
                      <div className="text-sm font-semibold text-slate-100">{userEmail || 'User'}</div>
                      <div className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500">Shelter Manager</div>
                    </div>
                  </div>
                </header>

                <div className="flex-1 overflow-auto p-6 lg:p-8">
                  <div className="mx-auto max-w-7xl space-y-6">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-500/80">{'// Shelter Operations'}</p>
                      <h1 className="mt-2 text-2xl font-medium text-slate-50">My Shelter Overview</h1>
                      <p className="mt-1 text-sm text-slate-400">
                        Monitor your shelter headcount and incoming response needs.
                      </p>
                    </div>

                    {isLoading && (
                      <div role="status" className="rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-4 text-sm text-slate-300">
                        Loading shelter telemetry...
                      </div>
                    )}
                    {errorMessage && (
                      <div role="alert" className="rounded-xl border border-red-500/25 bg-red-500/5 p-4 text-sm text-red-300">
                        {errorMessage}
                      </div>
                    )}

                    {!isLoading && !errorMessage && (
                      <>
                        <section className="rounded-xl border border-cyan-500/25 bg-[#0a1628]/80 p-6 shadow-lg shadow-cyan-950/10">
                          <div className="flex flex-wrap items-start justify-between gap-6">
                            <div>
                              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-400">Current Occupancy</p>
                              <p className="mt-3 font-mono text-5xl font-bold tracking-tight text-slate-50">
                                {currentOccupancy}
                                <span className="ml-2 text-2xl font-normal text-slate-500">/ {maximumCapacity}</span>
                              </p>
                              <p className="mt-2 text-sm text-slate-400">{shelter?.name ?? 'Shelter record unavailable'}</p>
                            </div>
                            <div className="min-w-[240px] flex-1 sm:max-w-sm">
                              <div className="flex justify-between font-mono text-[10px] uppercase tracking-[0.15em] text-slate-500">
                                <span>Capacity utilization</span>
                                <span className={occupancyPercent >= 85 ? 'text-amber-300' : 'text-cyan-300'}>{occupancyPercent}%</span>
                              </div>
                              <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#13283d]">
                                <div
                                  className={`h-full rounded-full ${occupancyPercent >= 100 ? 'bg-red-400' : occupancyPercent >= 85 ? 'bg-amber-400' : 'bg-cyan-400'}`}
                                  style={{ width: `${occupancyPercent}%` }}
                                ></div>
                              </div>
                            </div>
                          </div>
                          <div className="mt-6 flex flex-wrap items-end gap-3 border-t border-[#13283d] pt-5">
                            <div>
                              <label htmlFor="occupancy" className="font-mono text-[10px] uppercase tracking-[0.15em] text-slate-500">
                                Update live headcount
                              </label>
                              <input
                                id="occupancy"
                                type="number"
                                min="0"
                                max={maximumCapacity}
                                value={occupancy}
                                onChange={(event) => setOccupancy(event.target.value)}
                                className="mt-2 block w-40 rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 text-sm text-slate-100 focus:border-cyan-500/50 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={isUpdating || !shelter}
                              onClick={() => void handleUpdateOccupancy()}
                              className="rounded-md border border-cyan-500/40 bg-cyan-400/10 px-4 py-2 text-xs font-semibold uppercase tracking-[0.15em] text-cyan-300 transition-colors hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {isUpdating ? 'Updating...' : 'Update Occupancy'}
                            </button>
                            {updateMessage && <p role="status" className="text-xs text-slate-400">{updateMessage}</p>}
                          </div>
                        </section>

                        <section className="overflow-hidden rounded-xl border border-[#13283d] bg-[#0a1628]/70">
                          <div className="border-b border-[#13283d] px-5 py-4">
                            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-100">Incoming Dispatches</h2>
                            <p className="mt-1 font-mono text-[11px] text-slate-500">Placeholder for incoming shelter logistics</p>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                              <thead className="border-b border-[#13283d] bg-[#08111f]/60">
                                <tr>
                                  <th className="px-5 py-3 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-500">Dispatch</th>
                                  <th className="px-5 py-3 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-500">Type</th>
                                  <th className="px-5 py-3 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-500">Status</th>
                                </tr>
                              </thead>
                              <tbody>
                                <tr>
                                  <td colSpan={3} className="px-5 py-8 text-center text-sm text-slate-500">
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
