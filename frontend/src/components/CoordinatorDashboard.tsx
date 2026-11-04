import { useEffect, useState } from 'react';
import axios from 'axios';
import Sidebar from './Sidebar';

interface AssistanceRequest {
  id: number;
  title: string;
  description: string;
  severity: number;
  crisisType: string;
  latitude: number;
  longitude: number;
  contactNumber?: string;
  status: number | string;
  volunteerId?: string | null;
}

interface Volunteer {
  id: string;
  fullName: string;
  contactNumber: string;
  isAvailable: boolean;
}

export default function CoordinatorDashboard() {
  const token = localStorage.getItem('jwt');
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [isLoading, setIsLoading] = useState(token !== null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : 'Your session has expired. Please log in to view requests.',
  );

  const [selectedRequest, setSelectedRequest] = useState<AssistanceRequest | null>(null);
  const [selectedVolunteerId, setSelectedVolunteerId] = useState<string>('');
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatchSuccess, setDispatchSuccess] = useState<string | null>(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    if (!token) {
      return () => controller.abort();
    }

    const fetchData = async () => {
      try {
        const [requestsRes, volunteersRes] = await Promise.all([
          axios.get<AssistanceRequest[]>('http://localhost:5129/api/assistancerequests', {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }),
          axios.get<Volunteer[]>('http://localhost:5129/api/volunteers', {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }).catch(() => ({ data: [] })),
        ]);

        setRequests(requestsRes.data);
        setVolunteers(volunteersRes.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }

        setErrorMessage('Unable to load assistance requests. Please try again.');
      } finally {
        setIsLoading(false);
      }
    };

    void fetchData();
    return () => controller.abort();
  }, [token]);

  const handleOpenDispatchModal = (request: AssistanceRequest) => {
    setSelectedRequest(request);
    setSelectedVolunteerId(request.volunteerId || '');
    setDispatchError(null);
    setDispatchSuccess(null);
  };

  const handleCloseDispatchModal = () => {
    setSelectedRequest(null);
    setSelectedVolunteerId('');
    setDispatchError(null);
    setDispatchSuccess(null);
  };

  const handleDispatch = async () => {
    if (!selectedRequest || !selectedVolunteerId) {
      setDispatchError('Please select or enter a volunteer ID.');
      return;
    }

    setIsDispatching(true);
    setDispatchError(null);
    setDispatchSuccess(null);

    try {
      await axios.put(
        `http://localhost:5129/api/assistancerequests/${selectedRequest.id}/dispatch`,
        { volunteerId: selectedVolunteerId },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      setRequests((prev) =>
        prev.map((req) =>
          req.id === selectedRequest.id
            ? { ...req, volunteerId: selectedVolunteerId }
            : req
        )
      );

      setDispatchSuccess('Volunteer dispatched successfully!');
      setTimeout(() => {
        handleCloseDispatchModal();
      }, 1500);
    } catch (error: unknown) {
      setDispatchError('Failed to dispatch volunteer. Please try again.');
    } finally {
      setIsDispatching(false);
    }
  };

  const criticalRequestsCount = requests.filter((request) => request.severity === 3).length;

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 font-sans overflow-hidden">
      <Sidebar activeTab="dashboard" criticalRequestsCount={criticalRequestsCount} />

      <main className="flex-1 flex flex-col overflow-hidden">
        <header className="bg-white border-b border-slate-200 h-16 flex items-center justify-between px-6 flex-shrink-0">
          <div className="text-sm text-slate-500 font-medium">
            Human Aid <span className="mx-2">&gt;</span> <span className="text-slate-900 font-bold">Response Command</span>
          </div>
          <div className="flex items-center space-x-4">
            <div className="flex items-center border border-slate-200 rounded-md px-3 py-1.5 text-xs font-medium">
              <span className="h-2 w-2 rounded-full bg-emerald-500 mr-2" />
              System connected
              <span className="ml-3 pl-3 border-l border-slate-200 text-slate-500">Prototype</span>
            </div>
            <div className="flex items-center space-x-3 pl-4 border-l border-slate-200">
              <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-sm">AN</div>
              <div className="hidden md:block">
                <div className="text-sm font-bold text-slate-900">Anjali Nirmala</div>
                <div className="text-xs text-slate-500">Emergency Coordinator</div>
              </div>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-auto p-6 lg:p-8">
          <div className="max-w-7xl mx-auto space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">Operations Overview</h2>
              <p className="text-slate-500 mt-1">A concise view of current response activity across the Western Province.</p>
            </div>

            {isLoading && <div className="p-4 bg-blue-50 text-blue-700 rounded-lg">Loading assistance requests...</div>}
            {errorMessage && <div className="p-4 bg-red-50 text-red-700 rounded-lg border border-red-200">{errorMessage}</div>}

            {!isLoading && !errorMessage && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-sm text-slate-500">Total requests</p>
                    <p className="mt-2 text-3xl font-bold text-slate-900">{requests.length}</p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-sm text-slate-500">Critical requests</p>
                    <p className="mt-2 text-3xl font-bold text-red-600">{criticalRequestsCount}</p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-sm text-slate-500">Requests on map</p>
                    <p className="mt-2 text-3xl font-bold text-blue-600">{requests.length}</p>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
                  <h3 className="font-bold text-slate-900 mb-4 text-lg">Active Emergency Requests</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 font-semibold bg-slate-50">
                          <th className="p-3">ID</th>
                          <th className="p-3">Title</th>
                          <th className="p-3">Crisis Type</th>
                          <th className="p-3">Severity</th>
                          <th className="p-3">Assigned Volunteer</th>
                          <th className="p-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {requests.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="p-4 text-center text-slate-500">No requests available.</td>
                          </tr>
                        ) : (
                          requests.map((req) => (
                            <tr key={req.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                              <td className="p-3 font-medium">#{req.id}</td>
                              <td className="p-3 font-semibold text-slate-900">{req.title}</td>
                              <td className="p-3">{req.crisisType}</td>
                              <td className="p-3">
                                <span className={`px-2 py-1 text-xs font-bold rounded-full ${
                                  req.severity === 3 ? 'bg-red-100 text-red-700' :
                                  req.severity === 2 ? 'bg-orange-100 text-orange-700' :
                                  'bg-blue-100 text-blue-700'
                                }`}>
                                  {req.severity === 3 ? 'Critical' : req.severity === 2 ? 'High' : 'Normal'}
                                </span>
                              </td>
                              <td className="p-3">
                                {req.volunteerId ? (
                                  <span className="text-xs font-semibold bg-emerald-100 text-emerald-800 px-2 py-1 rounded-md">
                                    Assigned
                                  </span>
                                ) : (
                                  <span className="text-xs font-medium text-slate-400">Unassigned</span>
                                )}
                              </td>
                              <td className="p-3 text-right">
                                <button
                                  onClick={() => handleOpenDispatchModal(req)}
                                  className="px-3 py-1.5 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-sm"
                                >
                                  {req.volunteerId ? 'Re-assign' : 'Dispatch Volunteer'}
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </main>

      {selectedRequest && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">Dispatch Volunteer</h3>
              <button
                onClick={handleCloseDispatchModal}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 text-sm text-slate-600">
              <p><strong className="text-slate-900">Request ID:</strong> #{selectedRequest.id}</p>
              <p><strong className="text-slate-900">Title:</strong> {selectedRequest.title}</p>
              <p><strong className="text-slate-900">Description:</strong> {selectedRequest.description}</p>
            </div>

            <div className="space-y-2">
              <label htmlFor="volunteer-select" className="block text-sm font-semibold text-slate-700">
                Select Available Volunteer
              </label>
              {volunteers.length > 0 ? (
                <select
                  id="volunteer-select"
                  value={selectedVolunteerId}
                  onChange={(e) => setSelectedVolunteerId(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                >
                  <option value="">-- Choose a Volunteer --</option>
                  {volunteers.map((vol) => (
                    <option key={vol.id} value={vol.id}>
                      {vol.fullName} {vol.isAvailable ? '(Available)' : '(Busy)'}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  placeholder="Enter Volunteer GUID"
                  value={selectedVolunteerId}
                  onChange={(e) => setSelectedVolunteerId(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              )}
            </div>

            {dispatchError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs font-medium">
                {dispatchError}
              </div>
            )}

            {dispatchSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-medium">
                {dispatchSuccess}
              </div>
            )}

            <div className="flex justify-end space-x-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleCloseDispatchModal}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDispatching}
                onClick={handleDispatch}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-sm disabled:opacity-50"
              >
                {isDispatching ? 'Dispatching...' : 'Confirm Dispatch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}