import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import axios from 'axios';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import Sidebar from './Sidebar';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';

interface Volunteer {
  id: number;
  fullName: string;
  contactNumber: string;
  skills: string;
  isAvailable: boolean;
  latitude: number;
  longitude: number;
}

interface VolunteerFormData {
  FullName: string;
  ContactNumber: string;
  Skills: string;
  IsAvailable: boolean;
  Latitude: string;
  Longitude: string;
}

interface CriticalRequest {
  severity: number;
}

const initialFormData: VolunteerFormData = {
  FullName: '',
  ContactNumber: '',
  Skills: '',
  IsAvailable: true,
  Latitude: '',
  Longitude: '',
};

const volunteersEndpoint = '/volunteers';

export default function VolunteerDashboard() {
  const { userEmail, userRole } = useAuth();
  // --- EXISTING STATE (Preserved) ---
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [formData, setFormData] = useState<VolunteerFormData>(initialFormData);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [criticalRequestsCount, setCriticalRequestsCount] = useState(0);

  // --- EXISTING LOGIC & API CALLS (Preserved) ---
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
        setCriticalRequestsCount(response.data.filter((request) => request.severity === 3).length);
      } catch (error: unknown) {
        console.error('Unable to load critical request count:', error);
      }
    };

    void fetchCriticalRequests();
  }, []);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, type, value, checked } = event.target;
    setFormData((previous) => ({
      ...previous,
      [name]: type === 'checkbox' ? checked : value,
    }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitMessage(null);

    const token = localStorage.getItem('jwt');
    if (!token) {
      setSubmitMessage('You must be logged in to register a volunteer.');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await axiosClient.post<Volunteer>(
        volunteersEndpoint,
        {
          FullName: formData.FullName.trim(),
          ContactNumber: formData.ContactNumber.trim(),
          Skills: formData.Skills.trim(),
          IsAvailable: formData.IsAvailable,
          Latitude: Number(formData.Latitude),
          Longitude: Number(formData.Longitude),
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      setVolunteers((previous) => [...previous, response.data]);
      setFormData(initialFormData);
      setSubmitMessage('Volunteer registered successfully.');
    } catch (error: unknown) {
      console.error('Unable to register volunteer:', error);
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        setSubmitMessage('Your session has expired. Please log in again to register a volunteer.');
      } else {
        setSubmitMessage('Unable to register volunteer. Please check the form and try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // --- DERIVED METRICS FOR STAT CARDS ---
  const totalVolunteers = volunteers.length;
  const availableNow = volunteers.filter((v) => v.isAvailable).length;
  const currentlyAssigned = totalVolunteers - availableNow;
  const specialistCount = volunteers.filter(
    (v) =>
      v.skills.toLowerCase().includes('medical') ||
      v.skills.toLowerCase().includes('rescue') ||
      v.skills.toLowerCase().includes('technical'),
  ).length;

  const getVolunteerIcon = (volunteer: Volunteer) => {
      const markerColor = volunteer.isAvailable ? '#10b981' : '#22d3ee';

      return L.divIcon({
        className: 'volunteer-tactical-marker',
        html: `<span class="volunteer-marker-ring" style="--marker-color: ${markerColor}"><span class="volunteer-marker-dot"></span></span>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
        popupAnchor: [0, -16],
      });
  };

  return (
      <div className="flex h-screen overflow-hidden bg-[#050b17] font-sans text-slate-200">
      {/* Global Leaflet Dark Popups Override */}
      <style>{`
        .leaflet-tile-pane {
          filter: grayscale(0.8) brightness(0.5) sepia(0.4) hue-rotate(180deg) saturate(1.5);
        }
        .leaflet-popup-content-wrapper, .leaflet-popup-tip {
          background-color: #0b1325 !important;
          color: #e2e8f0 !important;
          border: 1px solid #1a2a47 !important;
          border-radius: 6px !important;
          box-shadow: 0 10px 25px rgba(0, 0, 0, 0.5) !important;
        }
        .leaflet-popup-close-button {
          color: #94a3b8 !important;
        }
        .volunteer-tactical-marker {
          background: transparent;
          border: 0;
        }
        .volunteer-marker-ring {
          position: relative;
          display: grid;
          width: 30px;
          height: 30px;
          place-items: center;
          border: 1px solid color-mix(in srgb, var(--marker-color) 55%, transparent);
          border-radius: 9999px;
          background: color-mix(in srgb, var(--marker-color) 14%, transparent);
          box-shadow: 0 0 12px color-mix(in srgb, var(--marker-color) 45%, transparent);
        }
        .volunteer-marker-ring::before {
          position: absolute;
          inset: -5px;
          border: 1px solid color-mix(in srgb, var(--marker-color) 30%, transparent);
          border-radius: 9999px;
          content: "";
        }
        .volunteer-marker-dot {
          position: relative;
          z-index: 1;
          width: 10px;
          height: 10px;
          border-radius: 9999px;
          background: var(--marker-color);
          box-shadow: 0 0 0 2px #08111f;
        }
      `}</style>

      {/* Sidebar Navigation */}
      <Sidebar activeTab="volunteers" criticalRequestsCount={criticalRequestsCount} />

      {/* Main Content Area */}
      <main className="relative flex flex-1 flex-col overflow-hidden bg-[#050b17]">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]" aria-hidden="true"></div>
        {/* Top Navbar */}
        <header className="flex h-16 flex-shrink-0 items-center justify-between border-b border-[#111f33] px-6">
          <div className="flex items-center space-x-3 font-mono text-[11px] uppercase tracking-[0.25em]">
            <span className="text-slate-500">Human Aid</span>
            <span className="text-slate-600">/</span>
            <span className="font-semibold text-cyan-400">Volunteer Operations</span>
          </div>

          <div className="flex items-center space-x-4">
            {/* Live System Pill */}
            <div className="flex items-center rounded-md border border-[#163046] bg-[#0a1628]/70 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.15em]">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 mr-2 animate-pulse" />
              <span className="font-semibold text-cyan-300">System connected</span>
              <span className="ml-3 border-l border-[#1a3049] pl-3 text-slate-500">Prototype</span>
            </div>

            {/* User Profile */}
            <div className="flex items-center gap-3 border-l border-[#111f33] pl-4">
              <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#1a3049] bg-[#0c1b30] font-mono text-xs font-bold text-cyan-300">
                {userEmail.slice(0, 2).toUpperCase() || 'U'}
              </div>
              <div className="hidden md:block">
                <div className="text-sm font-semibold text-slate-100">{userEmail || 'User'}</div>
                <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500">
                  {userRole || 'User'}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Scrollable Dashboard Body */}
        <div className="flex-1 overflow-auto scroll-smooth p-6 lg:p-8">
          <div className="mx-auto max-w-7xl space-y-6">
            
            {/* Page Header */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-500/80">
                  {'// Theater: Western Province'}
                </p>
                <h1 className="mt-2 text-2xl font-medium text-slate-50">Volunteer Tracking</h1>
                <p className="mt-1 text-sm text-slate-400">
                  Coordinate volunteer availability, skills, and indicative deployment locations.
                </p>
              </div>

              <div className="flex items-center space-x-3">
                <span className="flex items-center gap-2 rounded-md border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.2em] text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {availableNow} field ready
                </span>
                <button
                  onClick={() => document.getElementById('register-volunteer-form')?.scrollIntoView({ behavior: 'smooth' })}
                  className="flex items-center rounded-md border border-[#1a3049] bg-[#0a1628] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300 transition-colors hover:bg-[#0f1f35] hover:text-cyan-200"
                >
                  <svg className="w-3.5 h-3.5 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                  </svg>
                  Register Volunteer
                </button>
              </div>
            </div>

            {/* Notifications & System States */}
            {isLoading && (
              <div className="flex items-center gap-3 rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-4 font-mono text-xs text-slate-300">
                <span className="h-2 w-2 rounded-full bg-cyan-400 animate-ping mr-2" />
                Querying database records...
              </div>
            )}
            {errorMessage && (
              <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-4 font-mono text-xs text-red-300">
                {errorMessage}
              </div>
            )}

            {/* Stat Cards Grid */}
            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                {/* Total Volunteers */}
                <div className="flex flex-col justify-between rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-5">
                  <div className="flex justify-between items-center text-[11px] font-mono text-slate-400 tracking-wider uppercase">
                    <span>Total Volunteers</span>
                    <span className="text-slate-600 font-bold">REQ-ALL</span>
                  </div>
                  <div className="mt-3">
                    <div className="text-3xl font-mono font-bold text-white tracking-tight">
                      {String(totalVolunteers).padStart(2, '0')}
                    </div>
                    <div className="mt-3 flex h-1 w-full overflow-hidden rounded-full bg-[#13283d]">
                      <div className="bg-cyan-500 h-full" style={{ width: `${totalVolunteers ? (availableNow / totalVolunteers) * 100 : 0}%` }} />
                      <div className="bg-amber-500 h-full" style={{ width: `${totalVolunteers ? (currentlyAssigned / totalVolunteers) * 100 : 0}%` }} />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-2">
                      <span>Roster size</span>
                      <span className="text-slate-400">Verified</span>
                    </div>
                  </div>
                </div>

                {/* Available Now */}
                <div className="flex flex-col justify-between rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-5">
                  <div className="flex justify-between items-center text-[11px] font-mono text-slate-400 tracking-wider uppercase">
                    <span>Available / Standby</span>
                    <span className="text-emerald-500 font-bold">STB-01</span>
                  </div>
                  <div className="mt-3">
                    <div className="text-3xl font-mono font-bold text-emerald-400 tracking-tight">
                      {String(availableNow).padStart(2, '0')}
                    </div>
                    <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#13283d]">
                      <div
                        className="bg-emerald-500 h-full"
                        style={{ width: `${totalVolunteers ? (availableNow / totalVolunteers) * 100 : 0}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-2">
                      <span>Instant deployment</span>
                      <span className="text-emerald-400">Ready</span>
                    </div>
                  </div>
                </div>

                {/* Currently Assigned */}
                <div className="flex flex-col justify-between rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-5">
                  <div className="flex justify-between items-center text-[11px] font-mono text-slate-400 tracking-wider uppercase">
                    <span>Active Deployments</span>
                    <span className="text-amber-500 font-bold">DEP-02</span>
                  </div>
                  <div className="mt-3">
                    <div className="text-3xl font-mono font-bold text-amber-300 tracking-tight">
                      {String(currentlyAssigned).padStart(2, '0')}
                    </div>
                    <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#13283d]">
                      <div
                        className="bg-amber-500 h-full"
                        style={{ width: `${totalVolunteers ? (currentlyAssigned / totalVolunteers) * 100 : 0}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-2">
                      <span>Field operations</span>
                      <span className="text-amber-400">Assigned</span>
                    </div>
                  </div>
                </div>

                {/* Specialist Volunteers */}
                <div className="flex flex-col justify-between rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-5">
                  <div className="flex justify-between items-center text-[11px] font-mono text-slate-400 tracking-wider uppercase">
                    <span>Specialist Personnel</span>
                    <span className="text-cyan-500 font-bold">SPC-TRK</span>
                  </div>
                  <div className="mt-3">
                    <div className="text-3xl font-mono font-bold text-cyan-300 tracking-tight">
                      {String(specialistCount).padStart(2, '0')}
                    </div>
                    <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#13283d]">
                      <div
                        className="bg-cyan-500 h-full"
                        style={{ width: `${totalVolunteers ? (specialistCount / totalVolunteers) * 100 : 0}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-2">
                      <span>Medical / Rescue</span>
                      <span className="text-cyan-400">Specialized</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Split Section: Map & Side Queue View */}
            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Geographic Map Section (2 Columns) */}
                <div className="flex h-[460px] flex-col overflow-hidden rounded-xl border border-[#13283d] bg-[#0a1628]/70 lg:col-span-2">
                  <div className="flex items-center justify-between border-b border-[#13283d] bg-[#08111f]/60 px-5 py-4">
                    <div>
                      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-100">
                        Indicative Deployment Map
                      </h2>
                      <p className="mt-1 font-mono text-[11px] text-slate-500">Geographic coordinates from verified registry</p>
                    </div>
                    <div className="flex items-center space-x-2 font-mono text-[10px] uppercase tracking-[0.15em] text-slate-400">
                      <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
                      <span className="text-cyan-400 tracking-wider">LIVE MAPPING</span>
                    </div>
                  </div>

                  <div className="flex-1 w-full bg-[#050b17] relative z-0">
                    <MapContainer
                      center={[6.8412, 80.0034]}
                      zoom={10}
                      style={{ height: '100%', width: '100%', background: '#050b17' }}
                    >
                      {/* Dark Matter tiles for authentic tactical command styling */}
                      <TileLayer
                        attribution="Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors"
                        url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                        maxZoom={16}
                      />
                      <TileLayer
                        url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
                        maxZoom={16}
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
                            icon={getVolunteerIcon(volunteer)}
                          >
                            <Popup>
                              <div className="p-1 space-y-1 text-xs">
                                <div className="font-bold text-cyan-300 font-mono">{volunteer.fullName}</div>
                                <div className="text-[11px] text-slate-300">
                                  <span className="text-slate-500 font-mono">TEL: </span>
                                  {volunteer.contactNumber}
                                </div>
                                <div className="text-[11px] text-slate-300">
                                  <span className="text-slate-500 font-mono">SKILLS: </span>
                                  {volunteer.skills}
                                </div>
                                <div className="mt-1">
                                  <span
                                    className={`inline-block px-2 py-0.5 text-[10px] rounded font-mono ${
                                      volunteer.isAvailable
                                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                        : 'bg-amber-950 text-amber-300 border border-amber-800'
                                    }`}
                                  >
                                    {volunteer.isAvailable ? 'AVAILABLE' : 'DEPLOYED'}
                                  </span>
                                </div>
                              </div>
                            </Popup>
                          </Marker>
                        ))}
                    </MapContainer>
                  </div>
                </div>

                {/* Tactical Priority / Readiness Queue (1 Column) */}
                <div className="flex h-[460px] flex-col overflow-hidden rounded-xl border border-[#13283d] bg-[#0a1628]/70">
                  <div className="flex items-center justify-between border-b border-[#13283d] bg-[#08111f]/60 px-5 py-4">
                    <div>
                      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-100">
                        Readiness Queue
                      </h2>
                      <p className="text-[11px] text-slate-500 font-mono">Fast dispatch prioritization</p>
                    </div>
                    <span className="rounded border border-[#1a3049] bg-[#08111f] px-2 py-0.5 font-mono text-[10px] text-slate-400">
                      {availableNow} READY
                    </span>
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5 custom-scrollbar">
                    {volunteers.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs font-mono text-slate-500">
                        No volunteer records active.
                      </div>
                    ) : (
                      volunteers.map((v) => (
                        <div
                          key={v.id}
                          className="flex items-center justify-between rounded-md border border-[#1a3049] bg-[#08111f] p-3 transition-colors hover:bg-white/[0.02]"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="flex items-center space-x-2">
                              <span className="font-semibold text-xs text-slate-200 truncate">{v.fullName}</span>
                              <span className="text-[10px] font-mono text-slate-500">#{v.id.toString().padStart(4, '0')}</span>
                            </div>
                            <div className="text-[11px] text-slate-400 truncate mt-0.5">{v.skills}</div>
                          </div>
                          <div>
                            {v.isAvailable ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-950/60 text-emerald-400 border border-emerald-800/50 whitespace-nowrap">
                                <span className="h-1 w-1 rounded-full bg-emerald-400 mr-1.5" />
                                Standby
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono bg-amber-950/60 text-amber-300 border border-amber-800/50 whitespace-nowrap">
                                <span className="h-1 w-1 rounded-full bg-amber-400 mr-1.5" />
                                Deployed
                              </span>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Clean Data Table: Volunteer Personnel Directory */}
            {!isLoading && !errorMessage && (
              <div className="overflow-hidden rounded-xl border border-[#13283d] bg-[#0a1628]/70">
                <div className="flex flex-col items-start justify-between gap-2 border-b border-[#13283d] bg-[#08111f]/60 px-5 py-4 sm:flex-row sm:items-center">
                  <div>
                    <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-100">
                      Volunteer Registry & Roster
                    </h2>
                    <p className="text-[11px] text-slate-500 font-mono">
                      Showing {totalVolunteers} authorized operational field personnel
                    </p>
                  </div>
                  <span className="rounded border border-[#1a3049] bg-[#08111f] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    Coordinator Managed
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#13283d] bg-[#08111f]/60 font-mono text-[10px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th scope="col" className="px-5 py-3 font-semibold">Volunteer Name & Contact</th>
                        <th scope="col" className="px-5 py-3 font-semibold">Specialized Skills</th>
                        <th scope="col" className="px-5 py-3 font-semibold">Deployment Status</th>
                        <th scope="col" className="px-5 py-3 font-semibold">Indicative Coordinates</th>
                        <th scope="col" className="px-5 py-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#102236]">
                      {volunteers.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-5 py-8 text-center text-slate-500 font-mono">
                            No volunteers currently registered.
                          </td>
                        </tr>
                      ) : (
                        volunteers.map((volunteer) => (
                          <tr key={volunteer.id} className="transition-colors hover:bg-white/[0.02]">
                            {/* Volunteer info */}
                            <td className="px-5 py-3.5">
                              <p className="font-semibold text-slate-200 text-sm">{volunteer.fullName}</p>
                              <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                                {volunteer.contactNumber}
                              </p>
                            </td>

                            {/* Skills as subtle tags */}
                            <td className="px-5 py-3.5">
                              <div className="flex flex-wrap gap-1.5 max-w-sm">
                                {volunteer.skills.split(',').map((skill, index) => (
                                  <span
                                    key={index}
                                    className="inline-flex items-center rounded-full border border-[#1a3049] bg-[#08111f] px-2.5 py-0.5 font-mono text-[11px] text-slate-300"
                                  >
                                    {skill.trim()}
                                  </span>
                                ))}
                              </div>
                            </td>

                            {/* Deployment status pill badges */}
                            <td className="px-5 py-3.5">
                              {volunteer.isAvailable ? (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-mono font-medium bg-emerald-950/60 text-emerald-400 border border-emerald-800/40">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mr-2" />
                                  Standby (Available)
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-mono font-medium bg-amber-950/60 text-amber-300 border border-amber-800/40">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 mr-2" />
                                  Active (Deployed)
                                </span>
                              )}
                            </td>

                            {/* Assignment / Location */}
                            <td className="px-5 py-3.5">
                              <div className="text-slate-300 font-medium">
                                {volunteer.isAvailable ? 'Unassigned' : 'Theater En Route'}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                {volunteer.latitude.toFixed(4)}, {volunteer.longitude.toFixed(4)}
                              </div>
                            </td>

                            {/* Actions */}
                            <td className="px-5 py-3.5 text-right font-mono">
                              <button className="text-cyan-400 hover:text-cyan-300 font-medium text-xs transition-colors inline-flex items-center gap-1">
                                <span>Details</span>
                                <span aria-hidden="true">&rarr;</span>
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Registration Form Section */}
            <div id="register-volunteer-form" className="rounded-xl border border-[#13283d] bg-[#0a1628]/70 p-6">
              <div className="mb-5 flex items-center justify-between border-b border-[#13283d] pb-3">
                <div>
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-100">
                    Register Personnel Profile
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Submit verified emergency response personnel into the central operations database.
                  </p>
                </div>
                <span className="text-[10px] font-mono uppercase text-slate-400">AUTH REQUIRED</span>
              </div>

              {submitMessage && (
                <div
                  className={`p-3 mb-5 rounded text-xs font-mono border ${
                    submitMessage.includes('expired') || submitMessage.includes('Unable')
                      ? 'border-red-500/25 bg-red-500/5 text-red-300'
                      : 'border-emerald-500/25 bg-emerald-500/5 text-emerald-300'
                  }`}
                >
                  {submitMessage}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <label htmlFor="FullName" className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                      Full Name <span className="text-red-400">*</span>
                    </label>
                    <input
                      id="FullName"
                      name="FullName"
                      type="text"
                      required
                      className="w-full rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 font-mono text-xs text-slate-200 placeholder-slate-600 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                      placeholder="e.g. Dinuka Perera"
                      value={formData.FullName}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div>
                    <label htmlFor="ContactNumber" className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                      Contact Number <span className="text-red-400">*</span>
                    </label>
                    <input
                      id="ContactNumber"
                      name="ContactNumber"
                      type="tel"
                      required
                      className="w-full rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 font-mono text-xs text-slate-200 placeholder-slate-600 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                      placeholder="e.g. 07X XXX XXXX"
                      value={formData.ContactNumber}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label htmlFor="Skills" className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                      Specialized Skills (Comma separated) <span className="text-red-400">*</span>
                    </label>
                    <input
                      id="Skills"
                      name="Skills"
                      type="text"
                      required
                      className="w-full rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 font-mono text-xs text-slate-200 placeholder-slate-600 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                      placeholder="e.g. Medical, Rescue, Logistics, Water Safety"
                      value={formData.Skills}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div>
                    <label htmlFor="Latitude" className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                      Operational Latitude <span className="text-red-400">*</span>
                    </label>
                    <input
                      id="Latitude"
                      name="Latitude"
                      type="number"
                      step="any"
                      required
                      className="w-full rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 font-mono text-xs text-slate-200 placeholder-slate-600 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                      placeholder="6.9271"
                      value={formData.Latitude}
                      onChange={handleInputChange}
                    />
                  </div>

                  <div>
                    <label htmlFor="Longitude" className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                      Operational Longitude <span className="text-red-400">*</span>
                    </label>
                    <input
                      id="Longitude"
                      name="Longitude"
                      type="number"
                      step="any"
                      required
                      className="w-full rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 font-mono text-xs text-slate-200 placeholder-slate-600 outline-none transition-colors focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/20"
                      placeholder="79.8612"
                      value={formData.Longitude}
                      onChange={handleInputChange}
                    />
                  </div>

                  {/* Operational Availability Toggle */}
                  <div className="flex items-center rounded-md border border-[#13283d] bg-[#08111f] p-3.5 md:col-span-2">
                    <label className="flex items-center cursor-pointer select-none">
                      <div className="relative">
                        <input
                          name="IsAvailable"
                          type="checkbox"
                          className="sr-only"
                          checked={formData.IsAvailable}
                          onChange={handleInputChange}
                        />
                        <div
                          className={`w-9 h-5 rounded-full transition-colors ${
                            formData.IsAvailable ? 'bg-emerald-500' : 'bg-slate-700'
                          }`}
                        />
                        <div
                          className={`dot absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition-transform ${
                            formData.IsAvailable ? 'transform translate-x-4' : ''
                          }`}
                        />
                      </div>
                      <div className="ml-3">
                        <span className="text-xs font-mono uppercase tracking-wide text-slate-200">
                          Immediate Deployment Availability
                        </span>
                        <p className="text-[11px] text-slate-500">
                          Sets operational status to standby for field assignments.
                        </p>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Form Action Buttons */}
                <div className="flex items-center justify-end space-x-3 border-t border-[#13283d] pt-3">
                  <button
                    type="button"
                    onClick={() => setFormData(initialFormData)}
                    className="px-4 py-2 text-xs font-mono uppercase tracking-wider text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    Clear Fields
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex items-center rounded-md border border-[#1a3049] bg-[#0a1628] px-5 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300 transition-colors hover:bg-[#0f1f35] hover:text-cyan-200 disabled:opacity-50"
                  >
                    <svg className="w-3.5 h-3.5 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                    </svg>
                    {isSubmitting ? 'Registering...' : 'Register Personnel'}
                  </button>
                </div>
              </form>
            </div>

          </div>
        </div>
      </main>
    </div>
  );
}