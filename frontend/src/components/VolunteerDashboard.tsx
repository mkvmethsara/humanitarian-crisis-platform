import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import axios from 'axios';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import Sidebar from './Sidebar';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../api/axiosClient';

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
  // --- EXISTING STATE (Untouched) ---
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [formData, setFormData] = useState<VolunteerFormData>(initialFormData);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);

  // --- EXISTING LOGIC & API CALLS (Untouched) ---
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
      await axiosClient.post(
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

      setFormData(initialFormData);
      await fetchVolunteers();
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

  // --- DERIVED METRICS FOR DASHBOARD CARDS ---
  const totalVolunteers = volunteers.length;
  const availableNow = volunteers.filter(v => v.isAvailable).length;
  const currentlyAssigned = totalVolunteers - availableNow;
  const specialistCount = volunteers.filter(v => 
    v.skills.toLowerCase().includes('medical') || 
    v.skills.toLowerCase().includes('rescue') || 
    v.skills.toLowerCase().includes('technical')
  ).length;

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 font-sans overflow-hidden">
      {/* Sidebar - Dark Theme */}
      <Sidebar activeTab='volunteers' />

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Top Navbar */}
        <header className="bg-white border-b border-slate-200 h-16 flex items-center justify-between px-6 flex-shrink-0 z-10">
          <div className="text-sm text-slate-500 font-medium">
            Human Aid <span className="mx-2">&gt;</span> <span className="text-slate-900 font-bold">Volunteer Operations</span>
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
                <h2 className="text-2xl font-bold text-slate-900">Volunteer Tracking</h2>
                <p className="text-slate-500 mt-1">Coordinate volunteer availability, skills and indicative deployment locations.</p>
              </div>
              <button 
                onClick={() => document.getElementById('register-volunteer-form')?.scrollIntoView({ behavior: 'smooth' })}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-4 rounded-lg flex items-center transition-colors text-sm shadow-sm"
              >
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path></svg>
                Register volunteer
              </button>
            </div>

            {/* Core States */}
            {isLoading && <div className="p-4 bg-blue-50 text-blue-700 rounded-lg">Loading volunteers...</div>}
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
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"></path></svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-500">Total Volunteers</p>
                      <h3 className="text-3xl font-bold text-slate-900 mt-1">{totalVolunteers}</h3>
                      <p className="text-xs text-slate-400 mt-1">Verified sample profiles</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <div className="flex items-start">
                    <div className="p-2.5 bg-green-50 text-green-600 rounded-lg mr-4">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"></path></svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-500">Available Now</p>
                      <h3 className="text-3xl font-bold text-slate-900 mt-1">{availableNow}</h3>
                      <p className="text-xs text-slate-400 mt-1">Status set by coordinator</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <div className="flex items-start">
                    <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-lg mr-4">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-500">Currently Assigned</p>
                      <h3 className="text-3xl font-bold text-slate-900 mt-1">{currentlyAssigned}</h3>
                      <p className="text-xs text-slate-400 mt-1">Across active response teams</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                  <div className="flex items-start">
                    <div className="p-2.5 bg-orange-50 text-orange-600 rounded-lg mr-4">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"></path></svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-500">Specialist Volunteers</p>
                      <h3 className="text-3xl font-bold text-slate-900 mt-1">{specialistCount}</h3>
                      <p className="text-xs text-slate-400 mt-1">Medical, rescue or technical</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Volunteer Directory Table Section */}
            {!isLoading && !errorMessage && (
              <div className="grid grid-cols-1 gap-6">
                <section className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden flex flex-col">
                  <div className="p-5 border-b border-slate-200 flex justify-between items-center bg-white">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">Volunteer Roster</h3>
                      <p className="text-sm text-slate-500">{totalVolunteers} sample profiles shown</p>
                    </div>
                    <span className="px-2.5 py-1 bg-slate-100 text-slate-600 text-xs font-semibold rounded border border-slate-200 flex items-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500 mr-1.5"></span> Coordinator managed
                    </span>
                  </div>
                  
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider">Volunteer</th>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider">Specialised Skills</th>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider">Availability</th>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider">Assignment / Location</th>
                          <th scope="col" className="px-5 py-4 font-bold text-xs uppercase tracking-wider text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {volunteers.length === 0 ? (
                          <tr><td colSpan={5} className="px-5 py-8 text-center text-slate-500">No volunteers currently registered.</td></tr>
                        ) : (
                          volunteers.map((volunteer) => (
                            <tr key={volunteer.id} className="hover:bg-slate-50 transition-colors">
                              <td className="px-5 py-4">
                                <p className="font-bold text-slate-900">{volunteer.fullName}</p>
                                <div className="flex items-center text-xs text-slate-500 mt-1">
                                  <svg className="w-3.5 h-3.5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"></path></svg>
                                  {volunteer.contactNumber}
                                </div>
                              </td>
                              <td className="px-5 py-4">
                                <div className="flex flex-wrap gap-2">
                                  {volunteer.skills.split(',').map((skill, index) => (
                                    <span key={index} className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200">
                                      {skill.trim()}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="px-5 py-4">
                                {/* Semantic Toggle UI */}
                                <div className="flex items-center">
                                  <div className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${volunteer.isAvailable ? 'bg-green-500' : 'bg-slate-300'}`}>
                                    <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${volunteer.isAvailable ? 'translate-x-5' : 'translate-x-1'}`} />
                                  </div>
                                  <span className={`ml-2 text-xs font-bold ${volunteer.isAvailable ? 'text-green-700' : 'text-slate-500'}`}>
                                    {volunteer.isAvailable ? 'Available' : 'Unavailable'}
                                  </span>
                                </div>
                              </td>
                              <td className="px-5 py-4">
                                <p className="font-semibold text-slate-900">{volunteer.isAvailable ? 'Awaiting assignment' : 'Assigned'}</p>
                                <div className="flex items-center text-xs text-slate-500 mt-1">
                                  <svg className="w-3.5 h-3.5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
                                  {volunteer.latitude.toFixed(4)}, {volunteer.longitude.toFixed(4)}
                                </div>
                              </td>
                              <td className="px-5 py-4 text-right">
                                <button className="text-blue-600 hover:text-blue-800 font-bold text-xs inline-flex items-center">
                                  <svg className="w-3.5 h-3.5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>
                                  Edit
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Map Section */}
                <section className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden flex flex-col h-[400px]">
                  <div className="p-4 border-b border-slate-200 flex justify-between items-center bg-white z-10">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">Volunteer Locations</h3>
                      <p className="text-sm text-slate-500">Indicative, not live GPS positions</p>
                    </div>
                    <span className="px-2.5 py-1 bg-slate-100 text-slate-600 text-xs font-semibold rounded border border-slate-200 flex items-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500 mr-1.5"></span> Static map
                    </span>
                  </div>
                  <div className="flex-1 w-full bg-slate-100 relative z-0">
                    <MapContainer center={[6.8412, 80.0034]} zoom={10} style={{ height: '100%', width: '100%' }}>
                      <TileLayer
                        attribution='&copy; OpenStreetMap contributors'
                        url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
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
                          <Marker key={volunteer.id} position={[volunteer.latitude, volunteer.longitude]}>
                            <Popup>
                              <strong>{volunteer.fullName}</strong>
                              <br />
                              Skills: {volunteer.skills}
                              <br />
                              Contact: {volunteer.contactNumber}
                            </Popup>
                          </Marker>
                        ))}
                    </MapContainer>
                  </div>
                </section>

                {/* Registration Form Section */}
                <section id="register-volunteer-form" className="bg-white border border-slate-200 rounded-xl shadow-sm p-6">
                  <div className="mb-6">
                    <h3 className="text-lg font-bold text-slate-900">Register Volunteer</h3>
                    <p className="text-sm text-slate-500">Create a coordinator-managed volunteer profile.</p>
                  </div>
                  
                  {submitMessage && (
                    <div className={`p-4 mb-6 rounded-md border text-sm ${submitMessage.includes('expired') || submitMessage.includes('Unable') ? 'bg-red-50 text-red-800 border-red-200' : 'bg-green-50 text-green-800 border-green-200'}`}>
                      {submitMessage}
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <label htmlFor="FullName" className="block text-sm font-bold text-slate-700 mb-1">Full name <span className="text-red-500">*</span></label>
                        <input
                          id="FullName" name="FullName" type="text" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                          placeholder="e.g. Dinuka Perera"
                          value={formData.FullName} onChange={handleInputChange}
                        />
                      </div>
                      <div>
                        <label htmlFor="ContactNumber" className="block text-sm font-bold text-slate-700 mb-1">Contact number <span className="text-red-500">*</span></label>
                        <input
                          id="ContactNumber" name="ContactNumber" type="tel" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                          placeholder="07X XXX XXXX"
                          value={formData.ContactNumber} onChange={handleInputChange}
                        />
                      </div>
                      
                      <div className="md:col-span-2">
                        {/* Note: Kept as Text Input to perfectly preserve original formData schema without refactoring handleInputChange */}
                        <label htmlFor="Skills" className="block text-sm font-bold text-slate-700 mb-1">Specialised skills (comma separated) <span className="text-red-500">*</span></label>
                        <input
                          id="Skills" name="Skills" type="text" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm"
                          placeholder="e.g. Medical, First Aid, Logistics"
                          value={formData.Skills} onChange={handleInputChange}
                        />
                      </div>

                      <div>
                        <label htmlFor="Latitude" className="block text-sm font-bold text-slate-700 mb-1">Current latitude <span className="text-red-500">*</span></label>
                        <input
                          id="Latitude" name="Latitude" type="number" step="any" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm bg-slate-50"
                          placeholder="e.g. 6.9271"
                          value={formData.Latitude} onChange={handleInputChange}
                        />
                      </div>
                      <div>
                        <label htmlFor="Longitude" className="block text-sm font-bold text-slate-700 mb-1">Current longitude <span className="text-red-500">*</span></label>
                        <input
                          id="Longitude" name="Longitude" type="number" step="any" required
                          className="w-full rounded-md border-slate-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 border p-2 text-sm bg-slate-50"
                          placeholder="e.g. 79.8612"
                          value={formData.Longitude} onChange={handleInputChange}
                        />
                      </div>

                      <div className="md:col-span-2 flex items-center mt-2 border border-slate-200 rounded-md p-4 bg-slate-50 shadow-sm">
                        <label className="flex items-center cursor-pointer">
                          <div className="relative">
                            <input
                              name="IsAvailable" type="checkbox" className="sr-only"
                              checked={formData.IsAvailable} onChange={handleInputChange}
                            />
                            <div className={`block w-10 h-6 rounded-full transition-colors ${formData.IsAvailable ? 'bg-green-500' : 'bg-slate-300'}`}></div>
                            <div className={`dot absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform ${formData.IsAvailable ? 'transform translate-x-4' : ''}`}></div>
                          </div>
                          <div className="ml-3 font-bold text-sm text-slate-700">
                            Set as Available for immediate assignment
                          </div>
                        </label>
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
                        {isSubmitting ? 'Registering...' : 'Register Volunteer'}
                      </button>
                    </div>
                  </form>
                </section>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}