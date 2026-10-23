import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface AssistanceRequestForm {
  title: string;
  description: string;
  crisisType: string;
  severity: string;
  contactNumber: string;
}

interface Shelter {
  id: number;
  name: string;
  location?: string;
  gps?: string;
  totalCapacity: number;
  currentOccupancy: number;
}

const defaultCenter: [number, number] = [6.9271, 79.8612];

// Fix default Leaflet marker icons in Vite
const iconDefault = L.Icon.Default.prototype as L.Icon.Default & { _getIconUrl?: () => string };
delete iconDefault._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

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

  return position ? <Marker position={position} /> : null;
};

export default function CrisisReportingDashboard() {
  // --- Form & Map State ---
  const [position, setPosition] = useState<L.LatLng | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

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

  // --- Fetch Shelters (Unauthenticated GET) ---
  useEffect(() => {
    const fetchShelters = async () => {
      try {
        const response = await axios.get<Shelter[]>('http://localhost:5129/api/shelters');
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
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  // --- Form Submit (Unauthenticated POST) ---
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);

    if (!position) {
      setFeedback({
        message: 'Please select a precise location on the map before submitting.',
        type: 'error',
      });
      return;
    }

    setIsSubmitting(true);

    const payload = {
      Title: formData.title,
      Description: formData.description,
      CrisisType: formData.crisisType,
      Severity: Number(formData.severity),
      Latitude: position.lat,
      Longitude: position.lng,
      contactNumber: formData.contactNumber,
      Status: 'Pending',
    };

    try {
      // CRITICAL PIVOT: Unauthenticated request, NO JWT Bearer token included
      await axios.post('http://localhost:5129/api/assistancerequests', payload);

      setFeedback({
        message: 'Assistance request submitted successfully. Help is on the way.',
        type: 'success',
      });
      setFormData({ title: '', description: '', crisisType: 'Flood', severity: '0', contactNumber: '' });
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

  // --- Helper: Semantic Shelter Badges ---
  const getOccupancyBadge = (current: number, total: number) => {
    if (total === 0 || current >= total) {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 border border-red-200">
          <span className="w-1.5 h-1.5 rounded-full bg-red-500 mr-1.5"></span>
          Full
        </span>
      );
    }
    const ratio = current / total;
    if (ratio >= 0.8) {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-orange-50 text-orange-700 border border-orange-200">
          <span className="w-1.5 h-1.5 rounded-full bg-orange-500 mr-1.5"></span>
          Near capacity
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-green-50 text-green-700 border border-green-200">
        <span className="w-1.5 h-1.5 rounded-full bg-green-500 mr-1.5"></span>
        Available
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      
      {/* Top Navigation */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-8">
            <div className="flex items-center font-bold text-xl tracking-tight text-slate-900">
              <div className="w-8 h-8 bg-slate-900 rounded-md mr-2 flex items-center justify-center text-white">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"></path></svg>
              </div>
              Human Aid
            </div>
            <nav className="hidden md:flex space-x-6 text-sm font-semibold text-slate-600">
              <a href="#shelters" className="hover:text-slate-900">Find a Shelter</a>
              <a href="#" className="hover:text-slate-900">Safety Alerts</a>
              <a href="#" className="hover:text-slate-900">Track My Request</a>
            </nav>
          </div>
          <div className="flex items-center space-x-4 text-sm font-semibold text-slate-600">
            <span className="hidden sm:inline hover:text-slate-900 cursor-pointer">Aa Larger text</span>
            <span className="hidden sm:inline hover:text-slate-900 cursor-pointer">English ▾</span>
            <a href="/login" className="px-4 py-2 text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors flex items-center">
              Staff Sign In <span className="ml-2">→</span>
            </a>
          </div>
        </div>
      </header>

      {/* Safety Alert Banner */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6">
        <div className="bg-orange-50 border border-orange-200 rounded-xl p-5 flex flex-col md:flex-row items-start md:items-center justify-between shadow-sm">
          <div className="flex items-start">
            <div className="p-2 bg-orange-100 text-orange-600 rounded-lg mr-4 mt-1 md:mt-0">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>
            </div>
            <div>
              <p className="text-xs font-bold text-orange-600 tracking-wider uppercase mb-1">Verified Sample Alert • High</p>
              <h3 className="text-lg font-bold text-slate-900">Flood warning for low-lying areas near Kelani River</h3>
              <p className="text-slate-700 text-sm mt-1">Avoid flooded roads and move essential items to a higher level. Follow instructions from local authorities.</p>
            </div>
          </div>
          <button className="mt-4 md:mt-0 whitespace-nowrap px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-700 hover:bg-slate-50">
            View safety guidance
          </button>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-16">
        
        {/* Hero Section */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div>
            <p className="text-xs font-bold text-[#026aa2] tracking-widest uppercase mb-4">Humanitarian Assistance</p>
            <h1 className="text-4xl md:text-5xl lg:text-6xl font-extrabold text-slate-900 leading-tight mb-6">
              Help is available.<br/>Tell us what you need.
            </h1>
            <p className="text-lg text-slate-600 mb-8 max-w-lg">
              Send a request for medical support, food, water, shelter, transport or rescue. You do not need an account to ask for help.
            </p>
            <div className="bg-[#0f4a66] rounded-xl p-5 text-white max-w-sm flex items-center justify-between cursor-pointer hover:bg-[#0c3d55] transition-colors shadow-md"
                 onClick={() => document.getElementById('report-form')?.scrollIntoView({ behavior: 'smooth' })}>
              <div className="flex items-center">
                <div className="w-10 h-10 border-2 border-white/30 rounded-lg flex items-center justify-center mr-4">
                  <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>
                </div>
                <div>
                  <h3 className="font-bold text-lg leading-none">Get Help</h3>
                  <p className="text-sm text-blue-100 mt-1">Start an assistance request</p>
                </div>
              </div>
              <svg className="w-5 h-5 text-white/70" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path></svg>
            </div>
            <p className="flex items-start text-xs text-slate-500 mt-4 max-w-sm">
              <svg className="w-4 h-4 mr-1.5 text-orange-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>
              If someone is in immediate danger, contact your local emergency services. Human Aid does not replace emergency services.
            </p>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-2 divide-y divide-slate-100">
            <a href="#shelters" className="flex items-center p-5 hover:bg-slate-50 rounded-xl transition-colors group">
              <div className="w-12 h-12 bg-green-50 text-green-600 rounded-xl flex items-center justify-center mr-4">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"></path></svg>
              </div>
              <div className="flex-1">
                <h3 className="font-bold text-slate-900 group-hover:text-[#026aa2] transition-colors">Find a Shelter</h3>
                <p className="text-sm text-slate-500">View sample capacity and access details</p>
              </div>
              <svg className="w-5 h-5 text-slate-400 group-hover:text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"></path></svg>
            </a>
            <a href="#" className="flex items-center p-5 hover:bg-slate-50 rounded-xl transition-colors group">
              <div className="w-12 h-12 bg-orange-50 text-orange-600 rounded-xl flex items-center justify-center mr-4">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"></path></svg>
              </div>
              <div className="flex-1">
                <h3 className="font-bold text-slate-900 group-hover:text-[#026aa2] transition-colors">View Safety Alerts</h3>
                <p className="text-sm text-slate-500">Read verified guidance for affected areas</p>
              </div>
              <svg className="w-5 h-5 text-slate-400 group-hover:text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"></path></svg>
            </a>
            <a href="#" className="flex items-center p-5 hover:bg-slate-50 rounded-xl transition-colors group">
              <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center mr-4">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
              </div>
              <div className="flex-1">
                <h3 className="font-bold text-slate-900 group-hover:text-[#026aa2] transition-colors">Track My Request</h3>
                <p className="text-sm text-slate-500">Use your reference and verification details</p>
              </div>
              <svg className="w-5 h-5 text-slate-400 group-hover:text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"></path></svg>
            </a>
          </div>
        </section>

        {/* Process Indicators */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center py-10 border-t border-slate-200">
          <div>
            <p className="text-xs font-bold text-[#026aa2] tracking-widest uppercase mb-4">What happens next</p>
            <h2 className="text-3xl font-extrabold text-slate-900 mb-4">A clear path from request to response</h2>
            <p className="text-slate-600">Submitting a request shares your information with authorised coordinators for review. It does not guarantee that resources are immediately available.</p>
          </div>
          <div className="space-y-8">
            <div className="flex">
              <div className="w-10 h-10 bg-[#e0f2fe] text-[#0284c7] font-extrabold rounded-full flex items-center justify-center flex-shrink-0 mt-1">1</div>
              <div className="ml-5">
                <h3 className="font-bold text-slate-900 text-lg">Tell us what happened</h3>
                <p className="text-slate-600 text-sm mt-1">Share the help needed and select your location on the map.</p>
              </div>
            </div>
            <div className="flex">
              <div className="w-10 h-10 bg-[#e0f2fe] text-[#0284c7] font-extrabold rounded-full flex items-center justify-center flex-shrink-0 mt-1">2</div>
              <div className="ml-5">
                <h3 className="font-bold text-slate-900 text-lg">A coordinator reviews it</h3>
                <p className="text-slate-600 text-sm mt-1">A person checks urgency and available options.</p>
              </div>
            </div>
            <div className="flex">
              <div className="w-10 h-10 bg-[#e0f2fe] text-[#0284c7] font-extrabold rounded-full flex items-center justify-center flex-shrink-0 mt-1">3</div>
              <div className="ml-5">
                <h3 className="font-bold text-slate-900 text-lg">Track any updates</h3>
                <p className="text-slate-600 text-sm mt-1">Use your private reference to see the demo status.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Request Form & Map */}
        <section id="report-form" className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-6 md:p-8 border-b border-slate-200 bg-slate-50">
            <h2 className="text-2xl font-bold text-slate-900">Submit an Assistance Request</h2>
            <p className="text-slate-600 mt-2 text-sm">Select the incident location and provide the emergency details below.</p>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-2">
            {/* Map Section */}
            <div className="h-[400px] lg:h-auto w-full bg-slate-100 z-0">
              <MapContainer center={defaultCenter} zoom={7} className="h-full w-full">
                <TileLayer
                  attribution='&copy; OpenStreetMap contributors'
                  url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
                />
                <LocationMarker position={position} setPosition={setPosition} />
              </MapContainer>
            </div>

            {/* Form Section */}
            <form onSubmit={handleSubmit} className="p-6 md:p-8 space-y-6">
              
              {feedback && (
                <div className={`p-4 rounded-lg text-sm font-semibold border ${feedback.type === 'success' ? 'bg-green-50 text-green-800 border-green-200' : 'bg-red-50 text-red-800 border-red-200'}`}>
                  {feedback.message}
                </div>
              )}

              <div>
                <label htmlFor="title" className="block text-sm font-bold text-slate-700 mb-1">Incident Title</label>
                <input
                  id="title" name="title" type="text" required
                  className="w-full rounded-lg border-slate-300 shadow-sm focus:border-[#026aa2] focus:ring-[#026aa2] border p-2.5 text-sm"
                  placeholder="Example: Flooding near the school"
                  value={formData.title} onChange={handleInputChange}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label htmlFor="crisisType" className="block text-sm font-bold text-slate-700 mb-1">Crisis Type</label>
                  <select
                    id="crisisType" name="crisisType"
                    className="w-full rounded-lg border-slate-300 shadow-sm focus:border-[#026aa2] focus:ring-[#026aa2] border p-2.5 text-sm"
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
                  <label htmlFor="severity" className="block text-sm font-bold text-slate-700 mb-1">Estimated Severity</label>
                  <select
                    id="severity" name="severity"
                    className="w-full rounded-lg border-slate-300 shadow-sm focus:border-[#026aa2] focus:ring-[#026aa2] border p-2.5 text-sm"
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
                <label htmlFor="description" className="block text-sm font-bold text-slate-700 mb-1">Description</label>
                <textarea
                  id="description" name="description" rows={4} required
                  className="w-full rounded-lg border-slate-300 shadow-sm focus:border-[#026aa2] focus:ring-[#026aa2] border p-2.5 text-sm"
                  placeholder="Describe the emergency situation, number of people affected, and specific needs."
                  value={formData.description} onChange={handleInputChange}
                />
              </div>

              <div>
                <label htmlFor="contactNumber" className="block text-sm font-bold text-slate-700 mb-1">Emergency Contact Number <span className="text-slate-400 font-normal">(Optional)</span></label>
                <input
                  id="contactNumber" name="contactNumber" type="tel"
                  className="w-full rounded-lg border-slate-300 shadow-sm focus:border-[#026aa2] focus:ring-[#026aa2] border p-2.5 text-sm"
                  placeholder="Example: +94 77 123 4567"
                  value={formData.contactNumber} onChange={handleInputChange}
                />
                <p className="text-xs text-slate-500 mt-1">Provided to response coordinators only.</p>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                <div className="text-sm">
                  <span className="font-bold text-slate-700">Location: </span>
                  {position ? (
                    <span className="text-[#026aa2] font-semibold">{position.lat.toFixed(4)}, {position.lng.toFixed(4)}</span>
                  ) : (
                    <span className="text-red-500 font-semibold italic">Click map to set</span>
                  )}
                </div>
                <button 
                  type="submit" disabled={isSubmitting}
                  className="bg-[#0f4a66] hover:bg-[#0c3d55] text-white font-bold py-2.5 px-6 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-[#026aa2] focus:ring-offset-2 disabled:opacity-50 transition-colors"
                >
                  {isSubmitting ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </section>

        {/* Public Shelter Feed */}
        <section id="shelters" className="py-6 border-t border-slate-200">
          <div className="flex justify-between items-end mb-8">
            <div>
              <p className="text-xs font-bold text-[#026aa2] tracking-widest uppercase mb-2">Sample Information</p>
              <h2 className="text-3xl font-extrabold text-slate-900">Nearby shelters and service points</h2>
            </div>
            <a href="#" className="hidden md:flex items-center text-sm font-bold text-[#026aa2] hover:text-[#0c3d55]">
              View all shelters <span className="ml-1">→</span>
            </a>
          </div>

          {isLoadingShelters ? (
            <div className="text-slate-500 font-medium">Loading safe shelter locations...</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {shelters.length === 0 ? (
                <div className="col-span-full text-slate-500">No active shelters found in the region.</div>
              ) : (
                shelters.slice(0, 3).map(shelter => {
                  const availableBeds = Math.max(0, shelter.totalCapacity - shelter.currentOccupancy);
                  return (
                    <div key={shelter.id} className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col justify-between hover:shadow-md transition-shadow">
                      <div>
                        <div className="flex justify-between items-start mb-6">
                          {getOccupancyBadge(shelter.currentOccupancy, shelter.totalCapacity)}
                          <span className="text-xs text-slate-400 font-medium">Updated just now</span>
                        </div>
                        <h3 className="font-bold text-xl text-slate-900">{shelter.name}</h3>
                        <p className="text-slate-500 text-sm mt-2 flex items-start">
                          <svg className="w-4 h-4 mr-1.5 mt-0.5 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
                          {shelter.location || shelter.gps || 'Location coordinates on map'}
                        </p>
                      </div>
                      <div className="mt-8 pt-4 border-t border-slate-100">
                        <p className="text-sm text-slate-600">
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

      {/* Footer */}
      <footer className="bg-[#0f2c3b] text-slate-300 py-12 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row justify-between items-center">
          <div className="mb-6 md:mb-0">
            <div className="flex items-center font-bold text-xl text-white mb-2">
              <div className="w-6 h-6 bg-white rounded flex items-center justify-center text-[#0f2c3b] mr-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"></path></svg>
              </div>
              Human Aid
            </div>
            <p className="text-xs text-slate-400">Humanitarian assistance coordination prototype</p>
          </div>
          <div className="flex flex-wrap justify-center gap-6 text-sm font-semibold">
            <a href="#" className="hover:text-white transition-colors">Privacy</a>
            <a href="#" className="hover:text-white transition-colors">Accessibility</a>
            <a href="#" className="hover:text-white transition-colors">Help</a>
            <span className="text-slate-500">University project • No live services connected</span>
          </div>
        </div>
      </footer>
    </div>
  );
}