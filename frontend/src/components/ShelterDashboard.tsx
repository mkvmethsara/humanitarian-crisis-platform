import { useCallback, useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import Sidebar from './Sidebar';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';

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
}

const initialFormData: ShelterFormData = {
  name: '',
  latitude: '',
  longitude: '',
  totalCapacity: '',
  currentOccupancy: '',
  contactNumber: '',
};

export default function ShelterDashboard() {
  // --- EXISTING STATE (Untouched) ---
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [formData, setFormData] = useState<ShelterFormData>(initialFormData);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);

  // --- EXISTING LOGIC & API CALLS (Untouched) ---
  const fetchShelters = useCallback(async () => {
    try {
      const response = await axiosClient.get<Shelter[]>('/shelters');
      setShelters(response.data);
      setErrorMessage(null);
    } catch (error: unknown) {
      console.error('Unable to load shelters:', error);
      setErrorMessage('Unable to load shelters. Please try again later.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchShelters();
  }, [fetchShelters]);

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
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
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      setFormData(initialFormData);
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
  const nearCapacityCount = shelters.filter(s => {
    const ratio = s.totalCapacity > 0 ? s.currentOccupancy / s.totalCapacity : 0;
    return ratio >= 0.85 && ratio < 1 && !s.isFull;
  }).length;
  const fullSheltersCount = shelters.filter(s => s.isFull || s.currentOccupancy >= s.totalCapacity).length;

  const getAvailabilityStatus = (shelter: Shelter) => {
    if (shelter.isFull || shelter.currentOccupancy >= shelter.totalCapacity) {
      return { label: 'Full', color: 'bg-red-100 text-red-700 border-red-200', dot: 'bg-red-500' };
    }
    const ratio = shelter.totalCapacity > 0 ? shelter.currentOccupancy / shelter.totalCapacity : 0;
    if (ratio >= 0.85) {
      return { label: 'Near capacity', color: 'bg-orange-100 text-orange-700 border-orange-200', dot: 'bg-orange-500' };
    }
    return { label: 'Available', color: 'bg-green-100 text-green-700 border-green-200', dot: 'bg-green-500' };
  };

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 font-sans overflow-hidden">
      {/* Sidebar - Dark Theme */}
      <Sidebar activeTab='shelters' />

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Top Navbar */}
        <header className="bg-white border-b border-slate-200 h-16 flex items-center justify-between px-6 flex-shrink-0 z-10">
          <div className="text-sm text-slate-500 font-medium">
            Human Aid <span className="mx-2">&gt;</span> <span className="text-slate-900 font-bold">Shelter Operations</span>
          </div>
          <div className="flex items-center space-x-4">
            <div className="flex items-center border border-slate-200 rounded-md px-3 py-1.5 text-xs font-medium">
              <span className="flex h-2 w-2 relative mr-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              System connected
              <span className="ml-3 pl-3 border-l border-slate-200 text-slate-500">Prototype</span>
            </div>
            <div className="flex items-center space-x-3 pl-4 border-l border-slate-200">
              <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-sm">
                AN
              </div>
              <div className="hidden md:block">
                <div className="text-sm font-bold text-slate-900">Anjali Nirmala</div>
                <div className="text-xs text-slate-500">Emergency Coordinator</div>
              </div>
            </div>
          </div>
        </header>

        {/* Scrollable Dashboard Area */}
        <div className="flex-1 overflow-auto p-6 lg:p-8">
          <div className="max-w-7xl mx-auto space-y-6">
            
            {/* Page Header */}
            <div className="flex justify-between items-end">
              <div>
                <h2 className="text-2xl font-bold text-slate-900">Shelter Management</h2>
                <p className="text-slate-500 mt-1">Register safe locations and monitor capacity across the active response area.</p>
              </div>
              <button 
                onClick={() => document.getElementById('register-form')?.scrollIntoView({ behavior: 'smooth' })}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-4 rounded-lg flex items-center transition-colors text-sm"
              >
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path></svg>
                Register shelter
              </button>
            </div>

            {/* Core States */}
            {isLoading && <div className="p-4 bg-blue-50 text-blue-700 rounded-lg">Loading shelters...</div>}
            {errorMessage && <div className="p-4 bg-red-50 text-red-700 rounded-lg border border-red-200">{errorMessage}</div>}

            {/* Info Banner */}
            {!isLoading && !errorMessage && (
              <div className="bg-blue-50/50 border border-blue-100 text-blue-800 rounded-lg p-3 text-sm flex items-center">
                <svg className="w-5 h-5 mr-2 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                <strong>Demonstration workspace:</strong>&nbsp;All figures, people, locations and events shown are fictional sample data. No live systems are connected.
              </div>
            )}

            {/* Stat Cards Grid */}
            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <div className="flex items-start">
                    <div className="p-2.5 bg-blue-50 text-blue-600 rounded-lg mr-4">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"></path></svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-500">Registered Shelters</p>
                      <h3 className="text-3xl font-bold text-slate-900 mt-1">{totalShelters}</h3>
                      <p className="text-xs text-slate-400 mt-1">Accepting arrivals</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <div className="flex items-start">
                    <div className="p-2.5 bg-green-50 text-green-600 rounded-lg mr-4">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"></path></svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-500">Available Places</p>
                      <h3 className="text-3xl font-bold text-slate-900 mt-1">{availablePlaces}</h3>
                      <p className="text-xs text-slate-400 mt-1">Across active shelters</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <div className="flex items-start">
                    <div className="p-2.5 bg-orange-50 text-orange-600 rounded-lg mr-4">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-500">Near Capacity</p>
                      <h3 className="text-3xl font-bold text-slate-900 mt-1">{nearCapacityCount}</h3>
                      <p className="text-xs text-slate-400 mt-1">Above 85% occupancy</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <div className="flex items-start">
                    <div className="p-2.5 bg-red-50 text-red-600 rounded-lg mr-4">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-500">Full Shelters</p>
                      <h3 className="text-3xl font-bold text-slate-900 mt-1">{fullSheltersCount}</h3>
                      <p className="text-xs text-slate-400 mt-1">Redirect new arrivals</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Layout Grid: Map & Data */}
            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-6">
                
                {/* Map Section */}
                <section className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden flex flex-col h-[400px]">
                  <div className="p-4 border-b border-slate-200 flex justify-between items-center bg-white z-10">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">Shelter Locations</h3>
                      <p className="text-sm text-slate-500">Indicative marker positions</p>
                    </div>
                    <span className="px-2.5 py-1 bg-slate-100 text-slate-600 text-xs font-semibold rounded border border-slate-200 flex items-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500 mr-1.5"></span> {totalShelters} registered shelter locations
                    </span>
                  </div>
                  <div className="flex-1 w-full bg-slate-100 relative z-0">
                    <MapContainer center={[6.8412, 80.0034]} zoom={10} style={{ height: '100%', width: '100%' }}>
                      <TileLayer
                        attribution='&copy; OpenStreetMap contributors'
                        url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
                      />
                      {shelters.map((shelter) => (
                        <Marker key={shelter.id} position={[shelter.latitude, shelter.longitude]}>
                          <Popup>
                            <strong>{shelter.name}</strong><br />
                            Capacity: {shelter.currentOccupancy} / {shelter.totalCapacity}
                          </Popup>
                        </Marker>
                      ))}
                    </MapContainer>
                  </div>
                </section>

                {/* Registration Form Section */}
                <section id="register-form" className="bg-white border border-slate-200 rounded-xl shadow-sm p-6">
                  <div className="mb-6">
                    <h3 className="text-lg font-bold text-slate-900">Register New Shelter</h3>
                    <p className="text-sm text-slate-500">Add a verified shelter to the prototype directory.</p>
                  </div>
                  
                  {submitMessage && (
                    <div className={`p-4 mb-6 rounded-md border text-sm ${submitMessage.includes('expired') || submitMessage.includes('Unable') ? 'bg-red-50 text-red-800 border-red-200' : 'bg-green-50 text-green-800 border-green-200'}`}>
                      {submitMessage}
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <label htmlFor="name" className="block text-sm font-bold text-slate-700 mb-1">Shelter name <span className="text-red-500">*</span></label>
                        <input
                          id="name" name="name" type="text" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                          placeholder="e.g. Kelaniya Community Hall"
                          value={formData.name} onChange={handleInputChange}
                        />
                      </div>
                      <div>
                        <label htmlFor="contactNumber" className="block text-sm font-bold text-slate-700 mb-1">Contact number <span className="text-red-500">*</span></label>
                        <input
                          id="contactNumber" name="contactNumber" type="tel" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                          placeholder="e.g. 011 2 345 678"
                          value={formData.contactNumber} onChange={handleInputChange}
                        />
                      </div>
                      <div>
                        <label htmlFor="totalCapacity" className="block text-sm font-bold text-slate-700 mb-1">Total capacity <span className="text-red-500">*</span></label>
                        <input
                          id="totalCapacity" name="totalCapacity" type="number" min="0" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                          value={formData.totalCapacity} onChange={handleInputChange}
                        />
                      </div>
                      <div>
                        <label htmlFor="currentOccupancy" className="block text-sm font-bold text-slate-700 mb-1">Current occupancy <span className="text-red-500">*</span></label>
                        <input
                          id="currentOccupancy" name="currentOccupancy" type="number" min="0" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                          value={formData.currentOccupancy} onChange={handleInputChange}
                        />
                      </div>
                      <div>
                        <label htmlFor="latitude" className="block text-sm font-bold text-slate-700 mb-1">Latitude <span className="text-red-500">*</span></label>
                        <input
                          id="latitude" name="latitude" type="number" step="any" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                          placeholder="e.g. 6.9271"
                          value={formData.latitude} onChange={handleInputChange}
                        />
                      </div>
                      <div>
                        <label htmlFor="longitude" className="block text-sm font-bold text-slate-700 mb-1">Longitude <span className="text-red-500">*</span></label>
                        <input
                          id="longitude" name="longitude" type="number" step="any" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                          placeholder="e.g. 79.8612"
                          value={formData.longitude} onChange={handleInputChange}
                        />
                      </div>
                    </div>
                    
                    <div className="pt-4 flex justify-end space-x-3 border-t border-slate-100">
                      <button type="button" className="px-4 py-2 text-sm font-bold text-blue-600 hover:text-blue-800 transition-colors">
                        Cancel
                      </button>
                      <button 
                        type="submit" disabled={isSubmitting}
                        className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-6 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 transition-colors flex items-center text-sm"
                      >
                        <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path></svg>
                        {isSubmitting ? 'Creating...' : 'Register Shelter'}
                      </button>
                    </div>
                  </form>
                </section>

                {/* Shelter Directory Table Section */}
                <section className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden flex flex-col">
                  <div className="p-5 border-b border-slate-200 flex justify-between items-center bg-white">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">Shelter Directory</h3>
                      <p className="text-sm text-slate-500">Capacity figures and operating status</p>
                    </div>
                  </div>
                  
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider">Shelter</th>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider">Contact</th>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider">Capacity</th>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider w-48">Occupancy</th>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider">Availability</th>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {shelters.length === 0 ? (
                          <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-500">No shelters currently registered.</td></tr>
                        ) : (
                          shelters.map((shelter) => {
                            const occupancyRatio = shelter.totalCapacity > 0 ? (shelter.currentOccupancy / shelter.totalCapacity) * 100 : 0;
                            const status = getAvailabilityStatus(shelter);
                            const progressBarColor = status.label === 'Full' ? 'bg-red-500' : status.label === 'Near capacity' ? 'bg-orange-500' : 'bg-green-500';

                            return (
                              <tr key={shelter.id} className="hover:bg-slate-50 transition-colors">
                                <td className="px-5 py-4">
                                  <p className="font-bold text-slate-900">{shelter.name}</p>
                                  <div className="flex items-center text-xs text-slate-500 mt-1">
                                    <svg className="w-3.5 h-3.5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
                                    {shelter.latitude.toFixed(4)}, {shelter.longitude.toFixed(4)}
                                  </div>
                                </td>
                                <td className="px-5 py-4 text-slate-600 font-medium">{shelter.contactNumber}</td>
                                <td className="px-5 py-4 text-slate-600 font-medium">{shelter.totalCapacity}</td>
                                <td className="px-5 py-4">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="font-bold text-slate-900">{shelter.currentOccupancy}</span>
                                    <span className="text-xs text-slate-500">{Math.round(occupancyRatio)}%</span>
                                  </div>
                                  <div className="w-full bg-slate-200 rounded-full h-1.5">
                                    <div className={`${progressBarColor} h-1.5 rounded-full`} style={{ width: `${Math.min(100, occupancyRatio)}%` }}></div>
                                  </div>
                                </td>
                                <td className="px-5 py-4">
                                  <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${status.color}`}>
                                    <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${status.dot}`}></span>
                                    {status.label}
                                  </span>
                                </td>
                                <td className="px-5 py-4 text-right">
                                  <button className="text-blue-600 hover:text-blue-800 font-bold text-xs inline-flex items-center">
                                    <svg className="w-3.5 h-3.5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>
                                    Edit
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
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}