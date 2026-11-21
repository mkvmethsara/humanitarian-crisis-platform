import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import ThemeToggle from './ThemeToggle';

interface AssistanceRequest {
  id: string | number;
  title: string;
  severity: number | string;
}

interface InventoryItem {
  id: string | number;
  name: string;
  status: string;
}

interface AlertItem {
  id: string;
  title: string;
  detail: string;
  href: '/requests' | '/inventory';
}

type OpenMenu = 'notifications' | 'profile' | null;

const refreshIntervalMs = 60_000;

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getStoredReadIds(storageKey: string): Set<string> {
  try {
    const storedIds = window.localStorage.getItem(storageKey);
    if (!storedIds) {
      return new Set();
    }

    const parsedIds: unknown = JSON.parse(storedIds);
    return Array.isArray(parsedIds)
      ? new Set(parsedIds.filter((id): id is string => typeof id === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

export default function HeaderActions() {
  const { userEmail, userRole, logout } = useAuth();
  const navigate = useNavigate();
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const readStorageKey = `ha_read_alerts_${userEmail || 'anonymous'}`;
  const [readState, setReadState] = useState(() => ({
    storageKey: readStorageKey,
    ids: getStoredReadIds(readStorageKey),
  }));
  const readIds = readState.storageKey === readStorageKey
    ? readState.ids
    : getStoredReadIds(readStorageKey);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const actionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !actionsRef.current?.contains(event.target)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    const controller = new AbortController();
    let timeoutId: number | undefined;

    const refreshAlerts = async () => {
      const inventoryRequest = userRole === 'Coordinator'
        ? axiosClient.get<InventoryItem[]>('/inventory', { signal: controller.signal })
        : Promise.resolve({ data: [] as InventoryItem[] });
      const [requestsResult, inventoryResult] = await Promise.allSettled([
        axiosClient.get<AssistanceRequest[]>('/assistancerequests', { signal: controller.signal }),
        inventoryRequest,
      ]);

      if (controller.signal.aborted) {
        return;
      }

      const nextAlerts: AlertItem[] = [];
      const errors: string[] = [];

      if (requestsResult.status === 'fulfilled') {
        for (const request of requestsResult.value.data) {
          if (request.severity === 3 || request.severity === 'Critical') {
            nextAlerts.push({
              id: `request:${request.id}`,
              title: request.title,
              detail: 'Critical assistance request',
              href: '/requests',
            });
          }
        }
      } else {
        errors.push(`Requests: ${getErrorMessage(requestsResult.reason)}`);
      }

      if (inventoryResult.status === 'fulfilled') {
        for (const item of inventoryResult.value.data) {
          if (item.status === 'Low Stock' || item.status === 'Depleted') {
            nextAlerts.push({
              id: `inventory:${item.id}`,
              title: item.name,
              detail: item.status,
              href: '/inventory',
            });
          }
        }
      } else {
        errors.push(`Inventory: ${getErrorMessage(inventoryResult.reason)}`);
      }

      const nextIds = new Set(nextAlerts.map((alert) => alert.id));
      if (requestsResult.status === 'fulfilled' && inventoryResult.status === 'fulfilled') {
        const nextReadIds = new Set([...getStoredReadIds(readStorageKey)].filter((id) => nextIds.has(id)));
        setReadState({ storageKey: readStorageKey, ids: nextReadIds });
        window.localStorage.setItem(readStorageKey, JSON.stringify([...nextReadIds]));
      }
      setAlerts(nextAlerts);
      setLoadErrors(errors);
      timeoutId = window.setTimeout(refreshAlerts, refreshIntervalMs);
    };

    void refreshAlerts();
    return () => {
      controller.abort();
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [readStorageKey, userRole]);

  const handleSignOut = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const unreadCount = alerts.filter((alert) => !readIds.has(alert.id)).length;

  const handleMarkAllAsRead = () => {
    const nextReadIds = new Set(readIds);
    for (const alert of alerts) {
      nextReadIds.add(alert.id);
    }
    setReadState({ storageKey: readStorageKey, ids: nextReadIds });
    window.localStorage.setItem(readStorageKey, JSON.stringify([...nextReadIds]));
  };

  return (
    <div ref={actionsRef} className="relative flex items-center gap-3">
      <ThemeToggle />
      <div className="relative">
        <button
          type="button"
          className="ha-icon-btn relative flex h-9 w-9 items-center justify-center rounded-full transition"
          aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
          aria-expanded={openMenu === 'notifications'}
          aria-haspopup="dialog"
          onClick={() => setOpenMenu((current) => current === 'notifications' ? null : 'notifications')}
        >
          <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6ZM10 19a2 2 0 0 0 4 0" />
          </svg>
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-medium text-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
        {openMenu === 'notifications' && (
          <section
            className="ha-card absolute right-0 top-12 z-30 w-80 max-w-[calc(100vw-2rem)] rounded-xl p-4 shadow-xl"
            role="dialog"
            aria-label="Notifications"
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="tx-head text-sm font-semibold">Notifications</h2>
              <button
                type="button"
                className="tx-muted text-xs transition hover:text-[var(--tx-head)] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={unreadCount === 0}
                onClick={handleMarkAllAsRead}
              >
                Mark all as read
              </button>
            </div>
            {loadErrors.length > 0 && (
              <div role="alert" className="mb-3 rounded-lg border-l-4 border-l-red-500 bg-[var(--tile-red-bg)] p-2 text-xs tx-head">
                Could not refresh all notifications: {loadErrors.join('; ')}
              </div>
            )}
            {alerts.length === 0 ? (
              <p className="tx-muted py-3 text-center text-sm">
                {loadErrors.length > 0 ? 'Notifications are unavailable.' : 'No current alerts.'}
              </p>
            ) : (
              <ul className="max-h-80 space-y-2 overflow-auto">
                {alerts.map((alert) => {
                  const isUnread = !readIds.has(alert.id);
                  return (
                    <li key={alert.id}>
                      <Link
                        to={alert.href}
                        onClick={() => setOpenMenu(null)}
                        className={`ha-card flex items-start gap-3 rounded-lg p-3 transition hover:bg-[var(--surface-2)] ${
                          isUnread ? 'border-l-2 border-l-[var(--primary)]' : ''
                        }`}
                      >
                        {isUnread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--primary)]" aria-label="Unread" />}
                        <span className="min-w-0 flex-1">
                          <span className="tx-head block truncate text-sm font-medium">{alert.title || alert.detail}</span>
                          <span className="tx-muted mt-1 block text-xs">{alert.detail}</span>
                        </span>
                        <span className="tx-muted text-xs">View</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>

      <div className="relative">
        <button
          type="button"
          className="ha-avatar flex h-9 w-9 items-center justify-center rounded-full text-xs font-medium"
          aria-label="Open profile menu"
          aria-expanded={openMenu === 'profile'}
          aria-haspopup="menu"
          onClick={() => setOpenMenu((current) => current === 'profile' ? null : 'profile')}
        >
          {userEmail.slice(0, 2).toUpperCase() || 'U'}
        </button>
        {openMenu === 'profile' && (
          <div className="ha-card absolute right-0 top-12 z-30 w-64 rounded-xl p-4 shadow-xl" role="menu" aria-label="Profile menu">
            <div className="border-b border-[var(--line)] pb-3">
              <p className="tx-head truncate text-sm font-medium">{userEmail}</p>
              <p className="tx-muted mt-1 text-xs">{userRole}</p>
            </div>
            <button
              type="button"
              role="menuitem"
              className="mt-3 w-full rounded-lg px-3 py-2 text-left text-sm tx-head transition hover:bg-[var(--surface-2)]"
              onClick={handleSignOut}
            >
              Sign Out
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
