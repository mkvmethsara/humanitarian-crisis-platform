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

const userRoles = ['Coordinator', 'ShelterManager', 'FieldVolunteer', 'Citizen', 'Donor'];

const inputClass =
  'w-full rounded-full border border-[var(--line-btn)] bg-[var(--surface-2)] px-4 py-2.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';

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
  const [latitudeError, setLatitudeError] = useState<string | null>(null);
  const [longitudeError, setLongitudeError] = useState<string | null>(null);
  const [coordinatePairError, setCoordinatePairError] = useState<string | null>(null);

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

    setLatitudeError(null);
    setLongitudeError(null);
    setCoordinatePairError(null);

    let hasValidationError = false;
    if (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) {
      setLatitudeError('Latitude must be between -90 and 90.');
      hasValidationError = true;
    }
    if (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      setLongitudeError('Longitude must be between -180 and 180.');
      hasValidationError = true;
    }
    if ((latitude === null) !== (longitude === null)) {
      setCoordinatePairError('Provide both center coordinates or leave both empty.');
      hasValidationError = true;
    }
    if (hasValidationError) {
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

  const activeUsersCount = users.filter((u) => u.isActive).length;
  const activeEventsCount = crisisEvents.filter((e) => e.isActive).length;

  const tabs: { id: AdminTab; label: string; count: number }[] = [
    { id: 'users', label: 'Users & Roles', count: users.length },
    { id: 'crisis-events', label: 'Crisis Events', count: crisisEvents.length },
    { id: 'audit-logs', label: 'System Audit Logs', count: auditLogs.length },
  ];

  const kpiCards = [
    {
      label: 'Platform users',
      value: users.length.toLocaleString(),
      sub: `${activeUsersCount} active accounts`,
      subClass: 'fg-teal',
      glow: 'bg-teal-400/15',
    },
    {
      label: 'Active crisis events',
      value: activeEventsCount.toLocaleString(),
      sub: `of ${crisisEvents.length} total events`,
      subClass: activeEventsCount > 0 ? 'fg-amber' : 'tx-muted',
      glow: 'bg-amber-400/15',
    },
    {
      label: 'Audit log entries',
      value: auditLogs.length.toLocaleString(),
      sub: 'Recorded system changes',
      subClass: 'tx-muted',
      glow: 'bg-violet-400/15',
    },
  ];

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="administration" />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Unified Top Header */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Administration</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="ha-card tx-body flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400/60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-teal-400" />
              </span>
              System connected
            </span>
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto px-8 py-7">
          <div className="mx-auto max-w-[1400px] space-y-6">
            {/* Page Title + Tab Switcher */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Administration &amp; audit</h1>
                <p className="tx-muted mt-1 text-sm">
                  Manage platform access, active crisis events, and system changes.
                </p>
              </div>

              <div role="tablist" aria-label="Administration sections" className="ha-tabs inline-flex flex-wrap gap-1 rounded-full p-1">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`ha-tab ${activeTab === tab.id ? 'ha-tab-active' : ''} flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-200`}
                  >
                    {tab.label}
                    <span className="ha-tab-count rounded-full px-1.5 text-[10px]">{tab.count}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {kpiCards.map((card) => (
                <section
                  key={card.label}
                  className="ha-card ha-card-lift relative flex flex-col justify-between overflow-hidden rounded-3xl p-5"
                >
                  <div aria-hidden="true" className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${card.glow}`} />
                  <p className="relative z-10 text-xs font-medium uppercase tracking-wider tx-muted">{card.label}</p>
                  <p className="relative z-10 mt-3 text-3xl font-semibold leading-none tracking-tight tabular-nums tx-head">
                    {card.value}
                  </p>
                  <p className={`relative z-10 mt-3 text-xs font-medium ${card.subClass}`}>{card.sub}</p>
                </section>
              ))}
            </div>

            {errorMessage && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-400">
                {errorMessage}
              </div>
            )}
            {successMessage && (
              <div role="status" className="ha-pill pill-teal rounded-2xl px-5 py-3.5 text-sm font-medium">
                {successMessage}
              </div>
            )}
            {isLoading && (
              <div role="status" className="ha-card flex items-center gap-3 rounded-2xl px-5 py-3.5 text-sm tx-muted">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" aria-hidden="true" />
                Loading administration data...
              </div>
            )}

            {/* Tab 1: Users & Roles */}
            {activeTab === 'users' && (
              <section className="ha-card overflow-hidden rounded-3xl">
                <div className="ha-bb flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                  <div>
                    <h2 className="tx-head text-[15px] font-semibold">Users &amp; roles</h2>
                    <p className="tx-muted mt-0.5 text-xs">Update role assignments and account access.</p>
                  </div>
                  <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                    {users.length} {users.length === 1 ? 'user' : 'users'}
                  </span>
                </div>

                <div className="ops-scroll overflow-x-auto">
                  <table className="w-full min-w-[740px] text-left">
                    <thead className="ha-thead">
                      <tr>
                        <th scope="col" className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">User</th>
                        <th scope="col" className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Role</th>
                        <th scope="col" className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Account status</th>
                        <th scope="col" className="tx-muted px-6 py-3 text-right text-[11px] font-medium uppercase tracking-wider">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="ha-divide">
                      {users.map((user) => {
                        const selectedRole = selectedRoles[user.id] ?? user.role;
                        const roleOptions = userRoles.includes(user.role)
                          ? userRoles
                          : [user.role, ...userRoles];
                        const displayName = user.email ?? user.userName ?? '—';
                        const initials = displayName.slice(0, 2).toUpperCase();
                        const hasRoleChanged = selectedRole !== user.role;

                        return (
                          <tr key={user.id} className="ha-row transition-colors duration-150">
                            <td className="px-6 py-4 text-sm">
                              <div className="flex items-center gap-3">
                                <span className="tile-teal flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                                  {initials}
                                </span>
                                <div className="min-w-0">
                                  <span className="tx-head block truncate font-medium">{displayName}</span>
                                  {user.email && user.userName && user.email !== user.userName && (
                                    <span className="tx-muted mt-0.5 block truncate text-xs">{user.userName}</span>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                <label className="sr-only" htmlFor={`role-${user.id}`}>
                                  Role for {user.email ?? user.userName}
                                </label>
                                <select
                                  id={`role-${user.id}`}
                                  value={selectedRole}
                                  disabled={isSaving}
                                  onChange={(change) => setSelectedRoles((current) => ({ ...current, [user.id]: change.target.value }))}
                                  className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium outline-none focus:border-[var(--primary)]"
                                >
                                  {roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}
                                </select>
                                <button
                                  type="button"
                                  disabled={isSaving || !hasRoleChanged}
                                  onClick={() => void saveUserRole(user)}
                                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
                                    hasRoleChanged ? 'btn-teal' : 'btn-ghost'
                                  }`}
                                >
                                  Save role
                                </button>
                              </div>
                            </td>

                            <td className="px-6 py-4">
                              <span className={`ha-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${user.isActive ? 'pill-green' : 'pill-red'}`}>
                                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                {user.isActive ? 'Active' : 'Inactive'}
                              </span>
                            </td>

                            <td className="px-6 py-4 text-right">
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => void toggleUserStatus(user)}
                                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200 disabled:opacity-40 ${
                                  user.isActive ? 'btn-red' : 'ha-pill pill-teal hover:brightness-110'
                                }`}
                              >
                                {user.isActive ? 'Deactivate' : 'Activate'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {!isLoading && users.length === 0 && (
                        <tr>
                          <td colSpan={4} className="tx-muted px-6 py-10 text-center text-sm">No users found.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Tab 2: Crisis Events */}
            {activeTab === 'crisis-events' && (
              <div className="space-y-6">
                <section className="ha-card rounded-3xl p-6">
                  <div className="ha-bb mb-5 pb-4">
                    <h2 className="tx-head text-[15px] font-semibold">Create crisis event</h2>
                    <p className="tx-muted mt-0.5 text-xs">Define an operational area and optional map boundary zone.</p>
                  </div>

                  <form onSubmit={(event) => void createCrisisEvent(event)} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                    <div>
                      <label htmlFor="event-name" className="tx-muted mb-1.5 block text-xs font-medium">Event name</label>
                      <input
                        id="event-name"
                        required
                        maxLength={200}
                        value={eventName}
                        onChange={(event) => setEventName(event.target.value)}
                        className={inputClass}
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
                        className={inputClass}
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
                        className={inputClass}
                        placeholder="6.9271"
                      />
                      {latitudeError && (
                        <p role="alert" className="mt-1.5 text-xs text-red-400">{latitudeError}</p>
                      )}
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
                        className={inputClass}
                        placeholder="79.8612"
                      />
                      {longitudeError && (
                        <p role="alert" className="mt-1.5 text-xs text-red-400">{longitudeError}</p>
                      )}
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
                        className={inputClass}
                      />
                    </div>
                    {coordinatePairError && (
                      <div role="alert" className="ha-pill pill-red rounded-2xl px-4 py-3 text-xs font-medium sm:col-span-2 xl:col-span-5">
                        {coordinatePairError}
                      </div>
                    )}
                    <div className="pt-1 sm:col-span-2 xl:col-span-5">
                      <button
                        type="submit"
                        disabled={isSaving || !eventName.trim() || !operationalArea.trim()}
                        className="btn-teal rounded-full px-5 py-2.5 text-xs font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Create Event
                      </button>
                    </div>
                  </form>
                </section>

                <section className="ha-card overflow-hidden rounded-3xl">
                  <div className="ha-bb flex items-center justify-between px-6 py-4">
                    <div>
                      <h2 className="tx-head text-[15px] font-semibold">Crisis events</h2>
                      <p className="tx-muted mt-0.5 text-xs">Active and archived operational response theaters.</p>
                    </div>
                    <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      {crisisEvents.length} {crisisEvents.length === 1 ? 'event' : 'events'}
                    </span>
                  </div>

                  <div className="space-y-2.5 p-4">
                    {crisisEvents.map((event) => (
                      <div key={event.id} className="ha-subcard flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="tx-head text-sm font-semibold">{event.name}</p>
                            <span className={`ha-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${event.isActive ? 'pill-green' : 'pill-slate'}`}>
                              <span className="h-1.5 w-1.5 rounded-full bg-current" />
                              {event.isActive ? 'Active' : 'Inactive'}
                            </span>
                          </div>
                          <p className="tx-muted mt-1 text-xs">
                            {event.operationalArea}
                            <span className="tx-faint mx-1.5">·</span>
                            {event.centerLatitude !== null && event.centerLongitude !== null
                              ? `${event.centerLatitude.toFixed(4)}, ${event.centerLongitude.toFixed(4)} (${event.radiusKm ?? 10} km radius)`
                              : 'No map center'}
                            <span className="tx-faint mx-1.5">·</span>
                            Created {new Date(event.createdAt).toLocaleString()}
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void setEventActive(event)}
                          className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-200 disabled:opacity-40 ${
                            event.isActive ? 'btn-red' : 'btn-teal'
                          }`}
                        >
                          {event.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    ))}
                    {!isLoading && crisisEvents.length === 0 && (
                      <p className="tx-muted px-4 py-10 text-center text-sm">No crisis events found.</p>
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* Tab 3: System Audit Logs */}
            {activeTab === 'audit-logs' && (
              <section className="ha-card overflow-hidden rounded-3xl">
                <div className="ha-bb flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                  <div>
                    <h2 className="tx-head text-[15px] font-semibold">System audit logs</h2>
                    <p className="tx-muted mt-0.5 text-xs">Changes are listed newest first.</p>
                  </div>
                  <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                    {auditLogs.length} {auditLogs.length === 1 ? 'entry' : 'entries'}
                  </span>
                </div>

                <div className="ops-scroll overflow-x-auto">
                  <table className="w-full min-w-[860px] text-left">
                    <thead className="ha-thead">
                      <tr>
                        {['Timestamp', 'Action', 'Old value', 'New value', 'Changed by'].map((heading) => (
                          <th key={heading} scope="col" className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">
                            {heading}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="ha-divide">
                      {auditLogs.map((log) => (
                        <tr key={log.id} className="ha-row transition-colors duration-150">
                          <td className="tx-muted whitespace-nowrap px-6 py-4 text-xs">
                            {new Date(log.timestamp).toLocaleString()}
                          </td>
                          <td className="px-6 py-4">
                            <span className="ha-pill pill-teal rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                              {log.action}
                            </span>
                          </td>
                          <td className="tx-muted px-6 py-4 text-xs">{log.oldValue || '—'}</td>
                          <td className="tx-head px-6 py-4 text-xs font-medium">{log.newValue || '—'}</td>
                          <td className="tx-body px-6 py-4 text-xs">{log.userEmail || '—'}</td>
                        </tr>
                      ))}
                      {!isLoading && auditLogs.length === 0 && (
                        <tr>
                          <td colSpan={5} className="tx-muted px-6 py-10 text-center text-sm">No audit logs found.</td>
                        </tr>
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