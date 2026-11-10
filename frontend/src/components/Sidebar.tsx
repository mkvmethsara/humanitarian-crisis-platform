import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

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
    label: 'Overview',
    path: '/coordinator',
    activeTab: 'dashboard',
    allowedRoles: ['Coordinator', 'EmergencyCoordinator', 'IncidentManager', 'SystemAdministrator'],
    iconPath:
      'M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z',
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
    label: 'Inventory',
    path: '/inventory',
    activeTab: 'inventory',
    allowedRoles: ['Coordinator', 'EmergencyCoordinator', 'IncidentManager', 'SystemAdministrator'],
    iconPath:
      'M4 7.5L12 3l8 4.5M4 7.5v9L12 21l8-4.5v-9M4 7.5l8 4.5m0 0l8-4.5M12 12v9',
  },
];

const baseLinkClass = 'flex items-center px-4 py-3 hover:bg-slate-800 rounded-lg transition-colors';
const activeLinkClass = 'flex items-center px-4 py-3 bg-white text-slate-900 rounded-lg font-semibold';

export default function Sidebar({ activeTab, criticalRequestsCount = 0 }: SidebarProps) {
  const { userRole } = useAuth();
  const getLinkClass = (tab: string) => (activeTab === tab ? activeLinkClass : baseLinkClass);
  const iconClass = (tab: string) =>
    activeTab === tab ? 'w-5 h-5 mr-3' : 'w-5 h-5 mr-3 text-slate-400';

  return (
    <aside className="w-64 bg-slate-900 text-slate-300 flex flex-col justify-between flex-shrink-0 z-20">
      <div>
        <div className="flex items-center px-6 py-6 border-b border-slate-800">
          <div className="w-8 h-8 bg-white rounded-md flex items-center justify-center mr-3 text-slate-900 font-bold">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"></path></svg>
          </div>
          <div>
            <h1 className="text-white font-bold text-lg leading-tight">Human Aid</h1>
            <p className="text-xs text-slate-400">Response Coordination</p>
          </div>
        </div>

        <nav className="p-4 space-y-2">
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
                <svg className={iconClass(item.activeTab)} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={item.iconPath}></path>
                </svg>
                {item.label}
              </span>
              {item.label === 'Requests' && criticalRequestsCount > 0 && (
                <span className="bg-red-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">
                  {criticalRequestsCount}
                </span>
              )}
            </Link>
          ))}
        </nav>
      </div>

      <div className="p-4 space-y-4">
        <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
          <p className="text-xs text-slate-400 font-semibold mb-1 uppercase tracking-wider">Active Response</p>
          <p className="text-sm text-white font-bold mb-2">Western Province Floods</p>
          <div className="flex items-center text-xs text-emerald-400">
            <div className="w-2 h-2 bg-emerald-400 rounded-full mr-2"></div>
            Coordination workspace
          </div>
        </div>
      </div>
    </aside>
  );
}
