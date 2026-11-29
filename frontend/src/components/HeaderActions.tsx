import { useCallback, useEffect, useRef, useState } from 'react';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import { useSignalR, type LiveNotification } from '../hooks/useSignalR';
import useSignOut from '../hooks/useSignOut';
import ThemeToggle from './ThemeToggle';

type OpenMenu = 'notifications' | 'profile' | null;
type NotificationCategory = 'StatusUpdate' | 'Assignment' | 'Shelter' | 'Emergency';

interface UserNotification extends LiveNotification {
  id: number;
  isRead: boolean;
  createdAt: string;
}

const categoryLabels: Record<NotificationCategory, string> = {
  StatusUpdate: 'Status Updates',
  Assignment: 'Assignments',
  Shelter: 'Shelter Updates',
  Emergency: 'Emergency Announcements',
};

const notificationCategories = Object.keys(categoryLabels) as NotificationCategory[];

function isNotificationCategory(category: string): category is NotificationCategory {
  return category in categoryLabels;
}

function getStoredPushPreference(userEmail: string): boolean {
  try {
    return window.localStorage.getItem(`ha_push_enabled_${userEmail || 'anonymous'}`) === 'true';
  } catch {
    return false;
  }
}

export default function HeaderActions() {
  const { token, userEmail, userRole } = useAuth();
  const handleSignOut = useSignOut();
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [isLoading, setIsLoading] = useState(Boolean(token));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pushEnabled, setPushEnabled] = useState(() => getStoredPushPreference(userEmail));
  const actionsRef = useRef<HTMLDivElement>(null);

  useSignalR();

  useEffect(() => {
    setPushEnabled(getStoredPushPreference(userEmail));
  }, [userEmail]);

  const refreshNotifications = useCallback(async (signal?: AbortSignal) => {
    if (!token) {
      setNotifications([]);
      setIsLoading(false);
      return;
    }

    try {
      const response = await axiosClient.get<UserNotification[]>('/notifications/me', { signal });
      setNotifications(response.data);
      setErrorMessage(null);
    } catch (error) {
      if (signal?.aborted) {
        return;
      }
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      if (!signal?.aborted) {
        setIsLoading(false);
      }
    }
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(Boolean(token));
    void refreshNotifications(controller.signal);
    return () => controller.abort();
  }, [refreshNotifications, token]);

  useEffect(() => {
    const onNotification = (event: Event) => {
      const notification = (event as CustomEvent<LiveNotification>).detail;
      if (pushEnabled && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(notification.title, { body: notification.message });
      }
      void refreshNotifications();
    };

    window.addEventListener('ha:notification', onNotification);
    return () => window.removeEventListener('ha:notification', onNotification);
  }, [pushEnabled, refreshNotifications]);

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

  const unreadCount = notifications.filter((notification) => !notification.isRead).length;
  const isFieldVolunteer = userRole.toLowerCase() === 'fieldvolunteer';

  const handleMarkRead = async (id: number) => {
    try {
      await axiosClient.put(`/notifications/${id}/read`);
      setNotifications((current) => current.map((notification) =>
        notification.id === id ? { ...notification, isRead: true } : notification,
      ));
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await axiosClient.put('/notifications/read-all');
      setNotifications((current) => current.map((notification) => ({ ...notification, isRead: true })));
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handlePushToggle = async () => {
    if (!('Notification' in window)) {
      setErrorMessage('Browser notifications are not supported in this browser.');
      return;
    }

    try {
      const storageKey = `ha_push_enabled_${userEmail || 'anonymous'}`;
      if (pushEnabled) {
        window.localStorage.removeItem(storageKey);
        setPushEnabled(false);
        return;
      }

      const permission = Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== 'granted') {
        setErrorMessage('Browser notification permission was not granted.');
        return;
      }

      window.localStorage.setItem(storageKey, 'true');
      setPushEnabled(true);
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div ref={actionsRef} className="relative flex min-w-0 items-center gap-2 md:gap-3">
      {!isFieldVolunteer && (
        <button
          type="button"
          className="ha-icon-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition md:hidden"
          aria-label="Open navigation menu"
          onClick={() => window.dispatchEvent(new Event('ha:open-mobile-sidebar'))}
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      )}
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
            className="ha-card absolute right-[-44px] top-12 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-xl p-4 shadow-xl md:right-0"
            role="dialog"
            aria-label="Notifications"
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="tx-head text-sm font-semibold">Notifications</h2>
              <button
                type="button"
                role="switch"
                aria-checked={pushEnabled}
                className="rounded-lg px-2 py-1 text-xs tx-muted transition hover:text-[var(--tx-head)] disabled:opacity-50"
                onClick={() => void handlePushToggle()}
                disabled={!('Notification' in window)}
              >
                {pushEnabled ? 'Push Alerts Enabled' : 'Enable Push Alerts'}
              </button>
            </div>
            <div className="mb-3 flex items-center justify-end">
              <button
                type="button"
                className="tx-muted text-xs transition hover:text-[var(--tx-head)] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={unreadCount === 0}
                onClick={() => void handleMarkAllRead()}
              >
                Mark All as Read
              </button>
            </div>
            {errorMessage && (
              <div role="alert" className="mb-3 rounded-lg border-l-4 border-l-red-500 bg-[var(--tile-red-bg)] p-2 text-xs tx-head">
                {errorMessage}
              </div>
            )}
            {isLoading ? (
              <p className="tx-muted py-3 text-center text-sm">Loading notifications...</p>
            ) : (
              <div className="max-h-[28rem] space-y-4 overflow-auto">
                {notificationCategories.map((category) => {
                  const items = notifications.filter((item) =>
                    isNotificationCategory(item.category) && item.category === category,
                  );
                  if (items.length === 0) {
                    return null;
                  }

                  return (
                    <section key={category} aria-label={categoryLabels[category]}>
                      <h3 className="tx-muted mb-2 text-xs font-semibold uppercase tracking-wide">
                        {categoryLabels[category]}
                      </h3>
                      <ul className="space-y-2">
                        {items.map((notification) => (
                          <li
                            key={notification.id}
                            className={`ha-card flex items-start gap-3 rounded-lg p-3 ${
                              notification.isRead ? '' : 'border-l-2 border-l-[var(--primary)]'
                            }`}
                          >
                            {!notification.isRead && (
                              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--primary)]" aria-label="Unread" />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="tx-head block text-sm font-medium">{notification.title}</span>
                              <span className="tx-muted mt-1 block whitespace-pre-wrap text-xs">{notification.message}</span>
                              <time className="tx-muted mt-2 block text-[10px]" dateTime={notification.createdAt}>
                                {new Date(notification.createdAt).toLocaleString()}
                              </time>
                            </span>
                            {!notification.isRead && (
                              <button
                                type="button"
                                className="shrink-0 text-xs tx-muted transition hover:text-[var(--tx-head)]"
                                onClick={() => void handleMarkRead(notification.id)}
                              >
                                Mark as Read
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
                {notifications.length === 0 && (
                  <p className="tx-muted py-3 text-center text-sm">No notifications yet.</p>
                )}
              </div>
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
          <div className="ha-card absolute right-0 top-12 z-50 w-64 max-w-[calc(100vw-2rem)] rounded-xl p-4 shadow-xl" role="menu" aria-label="Profile menu">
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
