import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer, ZoomControl, useMap } from 'react-leaflet';
import { Link } from 'react-router-dom';
import Sidebar from './Sidebar';
import ThemeToggle from './ThemeToggle';
import { useAuth } from '../context/AuthContext';
import '../context/useTheme'; // loads the shared theme tokens (theme.css)
import 'leaflet/dist/leaflet.css';

/* -------------------------------------------------------------------------- */
/*  Icons                                                                     */
/* -------------------------------------------------------------------------- */

const Svg = ({ children, className = 'h-[18px] w-[18px]' }: { children: ReactNode; className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

const Icons = {
  Alert: <Svg><path d="M12 9v3.5m0 3.5h.01M10.3 4.2 2.7 17.5A2 2 0 0 0 4.4 20.5h15.2a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" /></Svg>,
  Bulb: <Svg><path d="M9 18h6m-5 3h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z" /></Svg>,
  Wind: <Svg><path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7" /></Svg>,
  Trash: <Svg><path d="M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></Svg>,
  Sign: <Svg><path d="M12 3v18M5 6h11l3 3-3 3H5V6Z" /></Svg>,
  Clock: <Svg><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>,
  ClockSm: <Svg className="h-3.5 w-3.5"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>,
  Users: <Svg><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0M16 5.2a3 3 0 0 1 0 5.6M18 14.5A6 6 0 0 1 21 20" /></Svg>,
  Inbox: <Svg><path d="M4 13V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7M4 13l2 6h12l2-6M4 13h5l1 2h4l1-2h5" /></Svg>,
  Bolt: <Svg><path d="M13 3 5 13h6l-1 8 8-10h-6l1-8Z" /></Svg>,
  Check: <Svg><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></Svg>,
  Bell: <Svg><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6ZM10 19a2 2 0 0 0 4 0" /></Svg>,
  Calendar: <Svg><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M8 3v4m8-4v4M3.5 10h17" /></Svg>,
  Chevron: <Svg className="h-3.5 w-3.5"><path d="m6 9 6 6 6-6" /></Svg>,
  More: <Svg><circle cx="12" cy="5.5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="18.5" r="1" /></Svg>,
  Arrow: <Svg className="h-3.5 w-3.5"><path d="M5 12h14m-5-5 5 5-5 5" /></Svg>,
};

/* -------------------------------------------------------------------------- */
/*  Data                                                                      */
/* -------------------------------------------------------------------------- */

type Priority = 'High' | 'Medium' | 'Low';
type Status = 'OPEN' | 'IN PROGRESS' | 'RESOLVED';

const issues: {
  id: number; icon: ReactNode; title: string; coordinates: string;
  priority: Priority; time: string; status: Status; latitude: number; longitude: number;
}[] = [
  { id: 1, icon: Icons.Alert, title: 'Sector 4 Flooding', coordinates: '6.9382, 79.8612', priority: 'High', time: '2h left', status: 'IN PROGRESS', latitude: 6.9382, longitude: 79.8612 },
  { id: 2, icon: Icons.Bulb, title: 'Broken streetlight — Elm St', coordinates: '6.9134, 79.8731', priority: 'Medium', time: '2h left', status: 'OPEN', latitude: 6.9134, longitude: 79.8731 },
  { id: 3, icon: Icons.Wind, title: 'Gas leak on Park Avenue', coordinates: '6.9454, 79.8428', priority: 'Low', time: '5.8d left', status: 'OPEN', latitude: 6.9454, longitude: 79.8428 },
  { id: 4, icon: Icons.Trash, title: 'Overflowing bin — Market St', coordinates: '6.9187, 79.8861', priority: 'Medium', time: '4h left', status: 'RESOLVED', latitude: 6.9187, longitude: 79.8861 },
  { id: 5, icon: Icons.Sign, title: 'Damaged sign — Highway 12', coordinates: '6.9042, 79.8519', priority: 'High', time: '7h left', status: 'IN PROGRESS', latitude: 6.9042, longitude: 79.8519 },
];

const reportRows: { id: string; issue: string; location: string; category: string; status: Status; priority: Priority; reported: string; age: string }[] = [
  { id: 'REQ-0024', issue: 'Pothole on Main St', location: 'Main St & 1st Ave', category: 'Roads', status: 'IN PROGRESS', priority: 'High', reported: 'Apr 25, 9:24 AM', age: '7h' },
  { id: 'REQ-0023', issue: 'Broken streetlight — Elm St', location: 'Elm St & 3rd Ave', category: 'Infrastructure', status: 'OPEN', priority: 'Medium', reported: 'Apr 25, 8:12 AM', age: '9h' },
  { id: 'REQ-0022', issue: 'Overflowing bin — Park Ave', location: 'Park Ave & 2nd St', category: 'Sanitation', status: 'RESOLVED', priority: 'Medium', reported: 'Apr 24, 4:45 PM', age: '1d' },
  { id: 'REQ-0021', issue: 'Flooding near Sector 4', location: 'Sector 4, Western Province', category: 'Flood', status: 'OPEN', priority: 'High', reported: 'Apr 24, 9:24 AM', age: '2d' },
  { id: 'REQ-0020', issue: 'Damaged sign — Highway 12', location: 'Highway 12 North', category: 'Roads', status: 'IN PROGRESS', priority: 'High', reported: 'Apr 23, 9:24 AM', age: '3d' },
];

const tabs: { key: 'ALL' | Status; label: string; count: number }[] = [
  { key: 'ALL', label: 'All', count: 24 },
  { key: 'OPEN', label: 'Open', count: 8 },
  { key: 'IN PROGRESS', label: 'In progress', count: 6 },
  { key: 'RESOLVED', label: 'Resolved', count: 10 },
];

const metrics = [
  { label: 'Open issues', value: '2,128', delta: '8%', up: true, tile: 'tile-blue', trend: 'fg-blue', icon: Icons.Inbox },
  { label: 'Overdue', value: '126', delta: '15%', up: true, tile: 'tile-red', trend: 'fg-red', icon: Icons.Clock },
  { label: 'Unassigned', value: '18', delta: '20%', up: true, tile: 'tile-orange', trend: 'fg-orange', icon: Icons.Users },
  { label: 'Avg. response time', value: '10h 24m', delta: '5%', up: false, tile: 'tile-violet', trend: 'fg-green', icon: Icons.Bolt },
  { label: 'Avg. resolution time', value: '18h 42m', delta: '7%', up: false, tile: 'tile-green', trend: 'fg-green', icon: Icons.Check },
];

/* -------------------------------------------------------------------------- */
/*  Style helpers                                                             */
/* -------------------------------------------------------------------------- */

const statusPill: Record<Status, string> = { OPEN: 'pill-red', 'IN PROGRESS': 'pill-amber', RESOLVED: 'pill-green' };
const statusLabel: Record<Status, string> = { OPEN: 'Open', 'IN PROGRESS': 'In progress', RESOLVED: 'Resolved' };
const priorityFg: Record<Priority, string> = { High: 'fg-red', Medium: 'fg-amber', Low: 'fg-slate' };
const priorityTile: Record<Priority, string> = { High: 'tile-red', Medium: 'tile-amber', Low: 'tile-violet' };
const pinColor: Record<Priority, string> = { High: '#dc2626', Medium: '#f59e0b', Low: '#8b5cf6' };

const linkClass = 'ha-link flex items-center gap-1 text-xs font-medium transition';

const StatusPill = ({ status }: { status: Status }) => (
  <span className={`ha-pill ${statusPill[status]} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium`}>
    <span className="h-1.5 w-1.5 rounded-full bg-current" />
    {statusLabel[status]}
  </span>
);

const PriorityTag = ({ priority }: { priority: Priority }) => (
  <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${priorityFg[priority]}`}>
    <span className="h-1.5 w-1.5 rounded-full bg-current" />
    {priority}
  </span>
);

const pinIcon = (priority: Priority) =>
  L.divIcon({
    className: 'ops-pin',
    html: `<svg width="30" height="38" viewBox="0 0 30 38" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 2px 3px rgba(15,23,42,.35))"><path d="M15 36C15 36 2 24 2 14a13 13 0 0 1 26 0c0 10-13 22-13 22Z" fill="${pinColor[priority]}" style="stroke:var(--pin-stroke)" stroke-width="2"/><circle cx="15" cy="14" r="4.5" fill="#fff"/></svg>`,
    iconSize: [30, 38],
    iconAnchor: [15, 36],
    popupAnchor: [0, -32],
  });

const points: [number, number][] = issues.map((i) => [i.latitude, i.longitude]);

/** Re-measures the container and fits all markers (fixes the zoomed-out map). */
function FitToMarkers() {
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.invalidateSize();
      map.fitBounds(points, { padding: [56, 56], maxZoom: 14 });
    };
    const t = setTimeout(fit, 120);
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => {
      clearTimeout(t);
      ro.disconnect();
    };
  }, [map]);
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function Overview() {
  const { userEmail } = useAuth();
  const [activeTab, setActiveTab] = useState<'ALL' | Status>('ALL');

  const rows = useMemo(
    () => (activeTab === 'ALL' ? reportRows : reportRows.filter((r) => r.status === activeTab)),
    [activeTab],
  );

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="dashboard" criticalRequestsCount={3} />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top bar */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8 backdrop-blur">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Operations center</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="ha-card tx-body flex items-center gap-2 rounded-full px-3 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              System connected
            </span>
            <ThemeToggle />
            <button className="ha-icon-btn relative flex h-9 w-9 items-center justify-center rounded-full transition" aria-label="Notifications">
              {Icons.Bell}
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-medium text-white">3</span>
            </button>
            <span className="ha-avatar flex h-9 w-9 items-center justify-center rounded-full text-xs font-medium">
              {userEmail?.slice(0, 2).toUpperCase() || 'U'}
            </span>
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto p-8">
          <div className="mx-auto max-w-[1400px] space-y-6">
            {/* Title */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Operations center</h1>
                <p className="tx-muted mt-1 text-sm">Monitor response activity and coordinate emergency assistance.</p>
              </div>
              <div className="ha-card tx-body flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm">
                {Icons.Calendar}
                {today}
              </div>
            </div>

            {/* Needs attention */}
            <section className="ha-attn rounded-2xl p-5">
              <div className="mb-4 flex items-center gap-3">
                <span className="tile-orange-strong flex h-9 w-9 items-center justify-center rounded-xl">{Icons.Alert}</span>
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="tx-head text-[15px] font-semibold">Needs attention</h2>
                    <span className="badge-orange rounded-full px-2.5 py-0.5 text-[11px] font-medium">Action required</span>
                  </div>
                  <p className="tx-muted text-xs">3 items need action right now</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                {[
                  { icon: Icons.Alert, tile: 'tile-red', title: '2 overdue — all within SLA', body: 'Every active report still has time on the clock.', cta: 'Resolve now', btn: 'btn-red' },
                  { icon: Icons.Users, tile: 'tile-orange', title: '3 unassigned high-priority', body: 'Assign a team to start the clock.', cta: 'Assign now', btn: 'btn-orange' },
                  { icon: Icons.Clock, tile: 'tile-amber', title: '1 nearing SLA breach', body: 'Less than 25% of the SLA window remaining.', cta: 'Review now', btn: 'btn-amber' },
                ].map((item) => (
                  <div key={item.title} className="ha-card flex items-start gap-3.5 rounded-xl p-4">
                    <span className={`${item.tile} flex h-10 w-10 shrink-0 items-center justify-center rounded-xl`}>{item.icon}</span>
                    <div className="min-w-0">
                      <h3 className="tx-head text-sm font-semibold">{item.title}</h3>
                      <p className="tx-muted mt-0.5 text-xs leading-relaxed">{item.body}</p>
                      <button className={`${item.btn} mt-3 rounded-lg px-3.5 py-1.5 text-xs font-medium transition`}>{item.cta}</button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Metrics */}
            <section className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
              {metrics.map((m) => (
                <div key={m.label} className="ha-card flex items-center gap-4 rounded-2xl p-5">
                  <span className={`${m.tile} flex h-11 w-11 shrink-0 items-center justify-center rounded-xl`}>{m.icon}</span>
                  <div className="min-w-0">
                    <p className="tx-muted truncate text-xs uppercase tracking-wide">{m.label}</p>
                    <p className="tx-head mt-0.5 text-[22px] font-semibold tracking-tight">{m.value}</p>
                    <p className={`mt-0.5 text-xs font-medium ${m.trend}`}>
                      {m.up ? '↗' : '↘'} {m.delta} <span className="tx-muted font-normal">vs. last week</span>
                    </p>
                  </div>
                </div>
              ))}
            </section>

            {/* Issues + map */}
            <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <div className="ha-card flex flex-col overflow-hidden rounded-2xl">
                <div className="flex items-center justify-between px-6 py-4">
                  <div className="flex items-center gap-2.5">
                    <h2 className="tx-head text-[15px] font-semibold">High-priority issues</h2>
                    <span className="ha-pill pill-red inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />High
                    </span>
                  </div>
                  <Link to="/requests" className={linkClass}>View all {Icons.Arrow}</Link>
                </div>

                <div className="ha-divide ha-bt flex-1">
                  {issues.map((issue) => (
                    <div key={issue.id} className="ha-row flex items-center gap-3 px-5 py-3.5 transition">
                      <span className={`${priorityTile[issue.priority]} flex h-10 w-10 shrink-0 items-center justify-center rounded-xl`}>{issue.icon}</span>
                      <div className="min-w-0 flex-1">
                        <p className="tx-head text-sm font-medium leading-snug">{issue.title}</p>
                        <p className="tx-muted mt-0.5 text-xs">{issue.coordinates}</p>
                      </div>
                      <div className="hidden w-[60px] shrink-0 md:block"><PriorityTag priority={issue.priority} /></div>
                      <span className="tx-muted hidden w-[64px] shrink-0 items-center gap-1.5 whitespace-nowrap text-xs md:flex">
                        {Icons.ClockSm}{issue.time}
                      </span>
                      <div className="hidden w-[96px] shrink-0 md:block"><StatusPill status={issue.status} /></div>
                      <button className="btn-ghost flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition">
                        Assign {Icons.Chevron}
                      </button>
                      <button className="ha-kebab shrink-0 transition" aria-label="More">{Icons.More}</button>
                    </div>
                  ))}
                </div>

                <div className="ha-bt tx-muted px-6 py-3 text-xs">Showing 1–5 of 24 high-priority issues</div>
              </div>

              <div className="ha-card ops-map flex flex-col overflow-hidden rounded-2xl">
                <div className="flex items-center justify-between px-6 py-4">
                  <h2 className="tx-head text-[15px] font-semibold">Live map</h2>
                  <Link to="/requests" className={linkClass}>View full map {Icons.Arrow}</Link>
                </div>
                <div className="ha-bt ha-bb relative z-0 min-h-[380px] flex-1">
                  <MapContainer center={[6.9271, 79.8612]} zoom={12} zoomControl={false} className="absolute inset-0 h-full w-full">
                    <TileLayer
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                      maxZoom={19}
                      attribution="&copy; OpenStreetMap contributors"
                    />
                    <ZoomControl position="bottomright" />
                    <FitToMarkers />
                    {issues.map((issue) => (
                      <Marker key={issue.id} position={[issue.latitude, issue.longitude]} icon={pinIcon(issue.priority)}>
                        <Popup>
                          <div className="font-semibold">{issue.title}</div>
                          <div className="ha-popup-sub">{issue.priority} priority · {statusLabel[issue.status]}</div>
                        </Popup>
                      </Marker>
                    ))}
                  </MapContainer>
                </div>
                <div className="tx-body flex flex-wrap items-center justify-center gap-x-7 gap-y-2 px-6 py-3.5 text-xs">
                  {[
                    ['bg-red-500', '5 Incidents'],
                    ['bg-emerald-500', '3 Active shelters'],
                    ['bg-blue-500', '12 Units'],
                  ].map(([color, text]) => (
                    <span key={text} className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${color}`} /> {text}
                    </span>
                  ))}
                </div>
              </div>
            </section>

            {/* Recent reports */}
            <section className="ha-card overflow-hidden rounded-2xl">
              <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
                <div className="flex flex-wrap items-center gap-5">
                  <h2 className="tx-head text-[15px] font-semibold">Recent reports</h2>
                  <div className="ha-tabs flex gap-1 rounded-full p-1">
                    {tabs.map((tab) => (
                      <button
                        key={tab.key}
                        onClick={() => setActiveTab(tab.key)}
                        className={`ha-tab ${activeTab === tab.key ? 'ha-tab-active' : ''} flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition`}
                      >
                        {tab.label}
                        <span className="ha-tab-count rounded-full px-1.5 text-[10px]">{tab.count}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <Link to="/requests" className={linkClass}>View all {Icons.Arrow}</Link>
              </div>

              <div className="ops-scroll ha-bt overflow-x-auto">
                <table className="w-full min-w-[900px] text-left">
                  <thead>
                    <tr className="ha-thead ha-bb">
                      {['Issue', 'Location', 'Category', 'Status', 'Priority', 'Reported', 'Age'].map((h) => (
                        <th key={h} className="tx-muted px-6 py-3 text-xs font-medium">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="ha-divide">
                    {rows.map((row) => (
                      <tr key={row.id} className="ha-row transition">
                        <td className="tx-head px-6 py-3.5 text-sm font-medium">{row.issue}</td>
                        <td className="tx-body px-6 py-3.5 text-sm">{row.location}</td>
                        <td className="tx-body px-6 py-3.5 text-sm">{row.category}</td>
                        <td className="px-6 py-3.5"><StatusPill status={row.status} /></td>
                        <td className="px-6 py-3.5"><PriorityTag priority={row.priority} /></td>
                        <td className="tx-muted px-6 py-3.5 text-sm">{row.reported}</td>
                        <td className="tx-muted px-6 py-3.5 text-sm">{row.age}</td>
                      </tr>
                    ))}
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="tx-muted px-6 py-10 text-center text-sm">No reports in this view.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
