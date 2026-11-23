import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import axiosClient from '../api/axiosClient';
import '../context/useTheme';
import HeaderActions from './HeaderActions';
import Sidebar from './Sidebar';

interface AdminUser {
  id: string;
  email: string | null;
  userName: string | null;
  role: string;
  isActive: boolean;
}

interface CrisisEvent {
  id: string;
  name: string;
  operationalArea: string;
  isActive: boolean;
  centerLatitude: number | null;
  centerLongitude: number | null;
  radiusKm: number | null;
  createdAt: string;
}

interface AuditLog {
  id: number;
  assistanceRequestId: string;
  action: string;
  oldValue: string;
  newValue: string;
  userEmail: string;
  timestamp: string;
}

type AdminTab = 'users' | 'crisis-events' | 'audit-logs';

const userRoles = ['Coordinator', 'ShelterManager', 'FieldVolunteer'];
const tabs: { id: AdminTab; label: string }[] = [
  { id: 'users', label: 'Users & Roles' },
  { id: 'crisis-events', label: 'Crisis Events' },
  { id: 'audit-logs', label: 'System Audit Logs' },
];

function getErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data: unknown = error.response?.data;
    if (typeof data === 'string') return data;
    if (data && typeof data === 'object' && 'detail' in data) return String(data.detail);
    if (data && typeof data === 'object' && 'title' in data) return String(data.title);
  }
  return error instanceof Error ? error.message : 'An unexpected error occurred.';
}

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [crisisEvents, setCrisisEvents] = useState<CrisisEvent[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [selectedRoles, setSelectedRoles] = useState<Record<string, string>>({});
  const [eventName, setEventName] = useState('');
  const [operationalArea, setOperationalArea] = useState('');
  const [centerLatitude, setCenterLatitude] = useState('');
  const [centerLongitude, setCenterLongitude] = useState('');
  const [radiusKm, setRadiusKm] = useState('10');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    try {
      setErrorMessage(null);
      const [usersResponse, eventsResponse, logsResponse] = await Promise.all([
        axiosClient.get<AdminUser[]>('/admin/users', { signal }),
        axiosClient.get<CrisisEvent[]>('/admin/crisis-events', { signal }),
        axiosClient.get<AuditLog[]>('/admin/audit-logs', { signal }),
      ]);
      if (signal?.aborted) return;
      setUsers(usersResponse.data);
      setCrisisEvents(eventsResponse.data);
      setAuditLogs(logsResponse.data);
    } catch (error: unknown) {
      if (axios.isCancel(error)) return;
      console.error('Unable to load administration data:', error);
      setErrorMessage(`Unable to load administration data. ${getErrorMessage(error)}`);
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const saveUserRole = async (user: AdminUser) => {
    const role = selectedRoles[user.id] ?? user.role;
    if (role === user.role) return;

    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await axiosClient.put(`/admin/users/${user.id}/role`, { role });
      setSelectedRoles((current) => {
        const next = { ...current };
        delete next[user.id];
        return next;
      });
      setSuccessMessage(`Updated ${user.email ?? user.userName ?? 'user'} to ${role}.`);
      await loadData();
    } catch (error: unknown) {
      console.error(`Unable to update user ${user.id} role:`, error);
      setErrorMessage(`Unable to update user role. ${getErrorMessage(error)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const toggleUserStatus = async (user: AdminUser) => {
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await axiosClient.put(`/admin/users/${user.id}/status`);
      setSuccessMessage(`${user.email ?? user.userName ?? 'User'} account ${user.isActive ? 'deactivated' : 'activated'}.`);
      await loadData();
    } catch (error: unknown) {
      console.error(`Unable to update user ${user.id} status:`, error);
      setErrorMessage(`Unable to update user status. ${getErrorMessage(error)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const createCrisisEvent = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const latitude = centerLatitude.trim() ? Number(centerLatitude) : null;
    const longitude = centerLongitude.trim() ? Number(centerLongitude) : null;
    if ((latitude === null) !== (longitude === null)) {
      setErrorMessage('Provide both center coordinates or leave both empty.');
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await axiosClient.post('/admin/crisis-events', {
        name: eventName.trim(),
        operationalArea: operationalArea.trim(),
        centerLatitude: latitude,
        centerLongitude: longitude,
        radiusKm: Number(radiusKm) || 10,
        isActive: true,
      });
      setEventName('');
      setOperationalArea('');
      setCenterLatitude('');
      setCenterLongitude('');
      setRadiusKm('10');
      setSuccessMessage('Crisis event created.');
      await loadData();
    } catch (error: unknown) {
      console.error('Unable to create crisis event:', error);
      setErrorMessage(`Unable to create crisis event. ${getErrorMessage(error)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const setEventActive = async (event: CrisisEvent) => {
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await axiosClient.put(`/admin/crisis-events/${event.id}/activate`, { isActive: !event.isActive });
      setSuccessMessage(`${event.name} ${event.isActive ? 'deactivated' : 'activated'}.`);
      await loadData();
    } catch (error: unknown) {
      console.error(`Unable to update crisis event ${event.id}:`, error);
      setErrorMessage(`Unable to update crisis event. ${getErrorMessage(error)}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="administration" />
      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8 backdrop-blur">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Administration</span>
          </div>
          <div className="flex items-center gap-3"><HeaderActions /></div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto p-8">
          <div className="mx-auto max-w-[1400px] space-y-6">
            <div>
              <h1 className="tx-head text-[26px] font-semibold tracking-tight">Administration &amp; Audit</h1>
              <p className="tx-muted mt-1 text-sm">Manage platform access, active crisis events, and system changes.</p>
            </div>

            <div role="tablist" aria-label="Administration sections" className="ha-card flex w-fit flex-wrap gap-1 rounded-xl p-1">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                    activeTab === tab.id ? 'bg-[var(--primary)] text-white' : 'tx-body hover:tx-head'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {errorMessage && (
              <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600">
                {errorMessage}
              </div>
            )}
            {successMessage && (
              <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
                {successMessage}
              </div>
            )}
            {isLoading && <div role="status" className="ha-card tx-muted rounded-xl px-4 py-3 text-sm">Loading administration data...</div>}

            {activeTab === 'users' && (
              <section className="ha-card overflow-hidden rounded-2xl">
                <div className="px-6 py-4">
                  <h2 className="tx-head text-[15px] font-semibold">Users &amp; Roles</h2>
                  <p className="tx-muted mt-1 text-xs">Update role assignments and account access.</p>
                </div>
                <div className="ops-scroll ha-bt overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left">
                    <thead className="ha-thead ha-bb">
                      <tr>
                        {['User', 'Role', 'Account status', 'Actions'].map((heading) => (
                          <th key={heading} scope="col" className="tx-muted px-6 py-3 text-xs font-medium">{heading}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="ha-divide">
                      {users.map((user) => {
                        const selectedRole = selectedRoles[user.id] ?? user.role;
                        return (
                          <tr key={user.id} className="ha-row">
                            <td className="tx-head px-6 py-4 text-sm">
                              <span className="block font-medium">{user.email ?? user.userName ?? '—'}</span>
                              {user.email && user.userName && user.email !== user.userName && (
                                <span className="tx-muted mt-1 block text-xs">{user.userName}</span>
                              )}
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                <label className="sr-only" htmlFor={`role-${user.id}`}>Role for {user.email ?? user.userName}</label>
                                <select
                                  id={`role-${user.id}`}
                                  value={selectedRole}
                                  disabled={isSaving}
                                  onChange={(change) => setSelectedRoles((current) => ({ ...current, [user.id]: change.target.value }))}
                                  className="btn-ghost rounded-lg px-3 py-2 text-xs outline-none focus:border-[var(--primary)]"
                                >
                                  {userRoles.map((role) => <option key={role} value={role}>{role}</option>)}
                                </select>
                                <button
                                  type="button"
                                  disabled={isSaving || selectedRole === user.role}
                                  onClick={() => void saveUserRole(user)}
                                  className="rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  Save role
                                </button>
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <span className={`ha-pill inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${user.isActive ? 'pill-green' : 'pill-red'}`}>
                                {user.isActive ? 'Active' : 'Inactive'}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => void toggleUserStatus(user)}
                                className="btn-ghost rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-40"
                              >
                                {user.isActive ? 'Deactivate' : 'Activate'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {!isLoading && users.length === 0 && (
                        <tr><td colSpan={4} className="tx-muted px-6 py-10 text-center text-sm">No users found.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {activeTab === 'crisis-events' && (
              <div className="space-y-6">
                <section className="ha-card rounded-2xl p-6">
                  <h2 className="tx-head text-[15px] font-semibold">Create crisis event</h2>
                  <form onSubmit={(event) => void createCrisisEvent(event)} className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                    <div>
                      <label htmlFor="event-name" className="tx-muted mb-1.5 block text-xs font-medium">Event name</label>
                      <input
                        id="event-name"
                        required
                        maxLength={200}
                        value={eventName}
                        onChange={(event) => setEventName(event.target.value)}
                        className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                        placeholder="e.g. Western Province Floods"
                      />
                    </div>
                    <div>
                      <label htmlFor="event-area" className="tx-muted mb-1.5 block text-xs font-medium">Operational area</label>
                      <input
                        id="event-area"
                        required
                        maxLength={200}
                        value={operationalArea}
                        onChange={(event) => setOperationalArea(event.target.value)}
                        className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                        placeholder="e.g. Western Province"
                      />
                    </div>
                    <div>
                      <label htmlFor="event-center-latitude" className="tx-muted mb-1.5 block text-xs font-medium">Center latitude (optional)</label>
                      <input
                        id="event-center-latitude"
                        type="number"
                        min="-90"
                        max="90"
                        step="any"
                        value={centerLatitude}
                        onChange={(event) => setCenterLatitude(event.target.value)}
                        className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                        placeholder="6.9271"
                      />
                    </div>
                    <div>
                      <label htmlFor="event-center-longitude" className="tx-muted mb-1.5 block text-xs font-medium">Center longitude (optional)</label>
                      <input
                        id="event-center-longitude"
                        type="number"
                        min="-180"
                        max="180"
                        step="any"
                        value={centerLongitude}
                        onChange={(event) => setCenterLongitude(event.target.value)}
                        className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                        placeholder="79.8612"
                      />
                    </div>
                    <div>
                      <label htmlFor="event-radius-km" className="tx-muted mb-1.5 block text-xs font-medium">Zone radius (km)</label>
                      <input
                        id="event-radius-km"
                        type="number"
                        min="0.1"
                        max="1000"
                        step="any"
                        required
                        value={radiusKm}
                        onChange={(event) => setRadiusKm(event.target.value)}
                        className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSaving || !eventName.trim() || !operationalArea.trim()}
                      className="self-end rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40 sm:col-span-2 xl:col-span-5 xl:justify-self-start"
                    >
                      Create event
                    </button>
                  </form>
                </section>

                <section className="ha-card overflow-hidden rounded-2xl">
                  <div className="px-6 py-4">
                    <h2 className="tx-head text-[15px] font-semibold">Crisis events</h2>
                  </div>
                  <div className="ha-bt ha-divide">
                    {crisisEvents.map((event) => (
                      <div key={event.id} className="ha-row flex flex-wrap items-center justify-between gap-4 px-6 py-4">
                        <div>
                          <p className="tx-head text-sm font-medium">{event.name}</p>
                          <p className="tx-muted mt-1 text-xs">
                            {event.operationalArea} · {event.centerLatitude !== null && event.centerLongitude !== null
                              ? `${event.centerLatitude.toFixed(4)}, ${event.centerLongitude.toFixed(4)} · ${event.radiusKm ?? 10} km radius · `
                              : 'No map center · '}
                            Created {new Date(event.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className={`ha-pill inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${event.isActive ? 'pill-green' : 'pill-red'}`}>
                            {event.isActive ? 'Active' : 'Inactive'}
                          </span>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void setEventActive(event)}
                            className="btn-ghost rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-40"
                          >
                            {event.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </div>
                    ))}
                    {!isLoading && crisisEvents.length === 0 && (
                      <p className="tx-muted px-6 py-10 text-center text-sm">No crisis events found.</p>
                    )}
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'audit-logs' && (
              <section className="ha-card overflow-hidden rounded-2xl">
                <div className="px-6 py-4">
                  <h2 className="tx-head text-[15px] font-semibold">System audit logs</h2>
                  <p className="tx-muted mt-1 text-xs">Changes are listed newest first.</p>
                </div>
                <div className="ops-scroll ha-bt overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left">
                    <thead className="ha-thead ha-bb">
                      <tr>
                        {['Timestamp', 'Action', 'Old value', 'New value', 'Changed by'].map((heading) => (
                          <th key={heading} scope="col" className="tx-muted px-6 py-3 text-xs font-medium">{heading}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="ha-divide">
                      {auditLogs.map((log) => (
                        <tr key={log.id} className="ha-row">
                          <td className="tx-muted whitespace-nowrap px-6 py-4 text-xs">{new Date(log.timestamp).toLocaleString()}</td>
                          <td className="tx-head px-6 py-4 text-sm font-medium">{log.action}</td>
                          <td className="tx-body px-6 py-4 text-sm">{log.oldValue || '—'}</td>
                          <td className="tx-body px-6 py-4 text-sm">{log.newValue || '—'}</td>
                          <td className="tx-muted px-6 py-4 text-sm">{log.userEmail || '—'}</td>
                        </tr>
                      ))}
                      {!isLoading && auditLogs.length === 0 && (
                        <tr><td colSpan={5} className="tx-muted px-6 py-10 text-center text-sm">No audit logs found.</td></tr>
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
