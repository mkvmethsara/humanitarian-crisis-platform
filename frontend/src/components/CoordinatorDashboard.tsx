import { useEffect, useState } from 'react';
import axios from 'axios';
import Sidebar from './Sidebar';
import axiosClient from '../api/axiosClient';
import { useSignalR } from '../hooks/useSignalR';

interface AssistanceRequest {
  severity: number;
}

export default function CoordinatorDashboard() {
  const token = localStorage.getItem('jwt');
  const connection = useSignalR();
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [alerts, setAlerts] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(token !== null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : 'Your session has expired. Please log in to view requests.',
  );

  useEffect(() => {
    const controller = new AbortController();

    if (!token) {
      return () => controller.abort();
    }

    const fetchRequests = async () => {
      try {
        const response = await axiosClient.get<AssistanceRequest[]>(
          '/assistancerequests',
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          },
        );
        setRequests(response.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }

        setErrorMessage(
          axios.isAxiosError(error)
            ? 'Unable to load assistance requests. Please try again.'
            : 'Unable to load assistance requests. Please try again.',
        );
      } finally {
        setIsLoading(false);
      }
    };

    void fetchRequests();
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (!connection) {
      return;
    }

    connection.on('ReceiveEmergencyUpdate', (message: string) => {
      console.log('Live Update:', message);
      setAlerts((currentAlerts) => [...currentAlerts, message]);
    });

    return () => {
      connection.off('ReceiveEmergencyUpdate');
    };
  }, [connection]);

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

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  <section className="bg-white border border-slate-200 rounded-xl p-6">
                    <h3 className="font-bold text-slate-900">System Alerts &amp; Global Health</h3>
                    <p className="text-sm text-slate-500 mt-1">Centralized system health and operational alerts will appear here.</p>
                    <div className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                      {alerts.map((alert, index) => (
                        <p key={`${alert}-${index}`}>{alert}</p>
                      ))}
                    </div>
                  </section>

                  <section className="bg-white border border-slate-200 rounded-xl p-6">
                    <h3 className="font-bold text-slate-900">Macro Trends (Heatmap Placeholder)</h3>
                    <p className="text-sm text-slate-500 mt-1">A regional trend visualization will be available here.</p>
                    <div className="mt-6 h-32 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-sm text-slate-500">
                      Heatmap visualization placeholder
                    </div>
                  </section>
                </div>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
