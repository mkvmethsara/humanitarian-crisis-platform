import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import axiosClient from '../api/axiosClient';
import { countUnresolvedCriticalRequests } from '../utils/requestStatus';
import '../context/useTheme'; // loads the shared theme tokens (theme.css)

interface SidebarProps {
  activeTab: string;
  criticalRequestsCount?: number;
}

const NAVIGATION_MENU: Array<{
  label: string;
  path: string;
  activeTab: string;
  allowedRoles: string[];
  iconPath: string;
}> = [
  {
    label: 'Donor Portal',
    path: '/donor',
    activeTab: 'donor',
    allowedRoles: ['Donor'],
    iconPath:
      'M12 8c-2.2 0-4 .9-4 2s1.8 2 4 2 4 .9 4 2-1.8 2-4 2m0-8c1.7 0 3.2.5 3.8 1.3M12 8V6m0 2v10m0 0v2m0-2c-1.7 0-3.2-.5-3.8-1.3M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  },
  {
    label: 'Citizen Profile',
    path: '/citizen/profile',
    activeTab: 'citizen-profile',
    allowedRoles: ['Citizen'],
    iconPath:
      'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
  },
  {
    label: 'Overview',
    path: '/coordinator',
    activeTab: 'dashboard',
    allowedRoles: ['Coordinator', 'EmergencyCoordinator', 'IncidentManager', 'SystemAdministrator'],
    iconPath:
      'M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z',
  },
  {
    label: 'Operations Summary',
    path: '/coordinator-operations',
    activeTab: 'operations',
    allowedRoles: ['Coordinator'],
    iconPath:
      'M4 19V5m0 14h16M8 15v-4m4 4V8m4 7V5m4 10V9',
  },
  {
    label: 'Requests',
    path: '/requests',
    activeTab: 'requests',
    allowedRoles: ['Coordinator', 'EmergencyCoordinator', 'IncidentManager', 'FieldVolunteer', 'SystemAdministrator'],
    iconPath:
      'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
  },
  {
    label: 'Shelters',
    path: '/shelters',
    activeTab: 'shelters',
    allowedRoles: ['Coordinator', 'EmergencyCoordinator', 'ShelterManager', 'ShelterAdministrator', 'SystemAdministrator'],
    iconPath:
      'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
  },
  {
    label: 'Volunteers',
    path: '/volunteers',
    activeTab: 'volunteers',
    allowedRoles: ['Coordinator', 'EmergencyCoordinator', 'VolunteerCoordinator', 'SystemAdministrator'],
    iconPath:
      'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z',
  },
  {
    label: 'Partners',
    path: '/partners',
    activeTab: 'partners',
    allowedRoles: ['Coordinator'],
    iconPath:
      'M16 11a4 4 0 10-8 0 4 4 0 008 0zm-12 9a8 8 0 0116 0M19 8a3 3 0 010 6m1 2a5 5 0 014 4',
  },
  {
    label: 'Inventory',
    path: '/inventory',
    activeTab: 'inventory',
    allowedRoles: ['Coordinator', 'EmergencyCoordinator', 'IncidentManager', 'SystemAdministrator'],
    iconPath:
      'M4 7.5L12 3l8 4.5M4 7.5v9L12 21l8-4.5v-9M4 7.5l8 4.5m0 0l8-4.5M12 12v9',
  },
  {
    label: 'AI Governance',
    path: '/ai-governance',
    activeTab: 'ai-governance',
    allowedRoles: ['Coordinator'],
    iconPath:
      'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3zm-3 9 2 2 4-4',
  },
  {
    label: 'Analytics & SitRep',
    path: '/analytics',
    activeTab: 'analytics',
    allowedRoles: ['Coordinator'],
    iconPath:
      'M3 3v18h18M7 14l4-4 4 3 5-7',
  },
  {
    label: 'Administration',
    path: '/admin',
    activeTab: 'administration',
    allowedRoles: ['Coordinator'],
    iconPath:
      'M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 01-.1 1.2l2 1.5-2 3.4-2.4-1a7.8 7.8 0 01-2.1 1.2l-.4 2.7h-4l-.4-2.7a7.8 7.8 0 01-2.1-1.2l-2.4 1-2-3.4 2-1.5a7.4 7.4 0 010-2.4l-2-1.5 2-3.4 2.4 1a7.8 7.8 0 012.1-1.2l.4-2.7h4l.4 2.7a7.8 7.8 0 012.1 1.2l2.4-1 2 3.4-2 1.5c.1.4.1.8.1 1.2z',
  },
  {
    label: 'Donations',
    path: '/donations',
    activeTab: 'donations',
    allowedRoles: ['Coordinator'],
    iconPath:
      'M12 8c-2.2 0-4 .9-4 2s1.8 2 4 2 4 .9 4 2-1.8 2-4 2m0-8c1.7 0 3.2.5 3.8 1.3M12 8V6m0 2v10m0 0v2m0-2c-1.7 0-3.2-.5-3.8-1.3M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  },
];

const baseLinkClass = 'ha-sb-link flex items-center px-3.5 py-2.5 rounded-xl text-sm transition-all duration-200';
const activeLinkClass = 'ha-sb-link ha-sb-link-active flex items-center px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-200';
const defaultWorkspaceName = 'Western Province Floods';

export default function Sidebar({ activeTab, criticalRequestsCount }: SidebarProps) {
  const { userRole } = useAuth();
  const [workspaceName, setWorkspaceName] = useState(defaultWorkspaceName);
  const [operationalArea, setOperationalArea] = useState('Coordination workspace');
  const [fallbackCriticalRequestsCount, setFallbackCriticalRequestsCount] = useState(0);
  const getLinkClass = (tab: string) => (activeTab === tab ? activeLinkClass : baseLinkClass);

  useEffect(() => {
    const controller = new AbortController();

    const fetchActiveCrisisEvent = async () => {
      try {
        const response = await axiosClient.get<{ name: string; operationalArea: string } | null>(
          '/admin/crisis-events/active',
          { signal: controller.signal },
        );
        if (controller.signal.aborted) {
          return;
        }

        if (!response.data) {
          setWorkspaceName(defaultWorkspaceName);
          setOperationalArea('Coordination workspace');
          return;
        }

        setWorkspaceName(response.data.name || defaultWorkspaceName);
        setOperationalArea(response.data.operationalArea || 'Coordination workspace');
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }

        console.error('Unable to load the active crisis event:', error);
        if (!controller.signal.aborted) {
          setWorkspaceName(defaultWorkspaceName);
          setOperationalArea('Coordination workspace');
        }
      }
    };

    void fetchActiveCrisisEvent();
    return () => controller.abort();
  }, []);

  const canViewRequests = ['Coordinator', 'EmergencyCoordinator', 'IncidentManager', 'FieldVolunteer', 'SystemAdministrator']
    .some((role) => role.toLowerCase() === userRole.toLowerCase());

  const fetchFallbackCriticalRequests = useCallback(async (signal?: AbortSignal) => {
    if (criticalRequestsCount !== undefined || !canViewRequests) {
      return;
    }

    try {
      const response = await axiosClient.get<Array<{ severity: number | string; status?: number | string | null }>>(
        '/assistancerequests',
        { signal },
      );
      setFallbackCriticalRequestsCount(countUnresolvedCriticalRequests(response.data));
    } catch (error: unknown) {
      if (!signal?.aborted && !axios.isCancel(error)) {
        setFallbackCriticalRequestsCount(0);
      }
    }
  }, [canViewRequests, criticalRequestsCount]);

  useEffect(() => {
    if (criticalRequestsCount !== undefined) {
      return;
    }

    const controller = new AbortController();
    void fetchFallbackCriticalRequests(controller.signal);
    return () => controller.abort();
  }, [criticalRequestsCount, fetchFallbackCriticalRequests]);

  useEffect(() => {
    if (criticalRequestsCount !== undefined) {
      return;
    }

    const handleRequestUpdate = () => {
      void fetchFallbackCriticalRequests();
    };
    window.addEventListener('ha:request-updated', handleRequestUpdate);
    return () => window.removeEventListener('ha:request-updated', handleRequestUpdate);
  }, [criticalRequestsCount, fetchFallbackCriticalRequests]);

  const requestsBadgeCount = criticalRequestsCount ?? fallbackCriticalRequestsCount;

  return (
    <aside className="ha-sb relative w-64 flex flex-col justify-between flex-shrink-0 overflow-hidden z-20">
      {/* Subtle luminous geometric arcs matching Login/Register brand panel */}
      <svg
        aria-hidden="true"
        className="ha-sb-arcs pointer-events-none absolute -bottom-24 -left-24 h-72 w-72"
        viewBox="0 0 200 200"
        fill="none"
      >
        <circle cx="100" cy="100" r="90" stroke="currentColor" strokeWidth="1" />
        <circle cx="122" cy="118" r="72" stroke="currentColor" strokeWidth="1" />
      </svg>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <div className="ha-sb-brand flex items-center px-6 py-5">
          <div className="ha-sb-logo w-9 h-9 rounded-full flex items-center justify-center mr-3 shrink-0">
            <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
          </div>
          <div>
            <h1 className="tx-head font-semibold text-[16px] leading-tight tracking-tight">Human Aid</h1>
            <p className="tx-muted text-[11px]">Response Coordination</p>
          </div>
        </div>

        <nav className="ops-scroll flex-1 overflow-y-auto p-3.5 space-y-1">
          {NAVIGATION_MENU
            .filter((item) =>
              item.allowedRoles.some((role) => role.toLowerCase() === userRole.toLowerCase()),
            )
            .map((item) => (
            <Link
              key={item.label}
              to={item.path}
              className={`${getLinkClass(item.activeTab)}${item.label === 'Requests' ? ' justify-between' : ''}`}
            >
              <span className="flex items-center">
                <svg className="ha-sb-icon w-[18px] h-[18px] mr-3 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d={item.iconPath} />
                </svg>
                {item.label}
              </span>
              {item.label === 'Requests' && requestsBadgeCount > 0 && (
                <span className="bg-red-500/90 text-white text-[11px] font-semibold px-2 py-0.5 rounded-full shadow-sm shadow-red-500/30">
                  {requestsBadgeCount}
                </span>
              )}
            </Link>
          ))}
        </nav>
      </div>

      <div className="relative z-10 p-3.5">
        <div className="ha-sb-card rounded-2xl p-4">
          <p className="tx-muted text-[11px] font-medium uppercase tracking-wider mb-1">Active response</p>
          <p className="tx-head text-sm font-semibold mb-2 leading-snug">{workspaceName}</p>
          <div className="tx-body flex items-center text-xs">
            <div className="ha-sb-dot w-2 h-2 rounded-full mr-2 shrink-0" />
            <span className="truncate">{operationalArea}</span>
          </div>
        </div>
      </div>
    </aside>
  );
}