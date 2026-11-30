import L from 'leaflet';
import { Circle, Marker, Polyline, Popup } from 'react-leaflet';
import { normalizeRequestStatus } from '../utils/requestStatus';

export type MapLayerKey = 'requests' | 'shelters' | 'serviceCentres' | 'volunteers' | 'operationalZones' | 'coverageRings';

export interface MapLayerVisibility {
  requests: boolean;
  shelters: boolean;
  serviceCentres: boolean;
  volunteers: boolean;
  operationalZones: boolean;
  coverageRings: boolean;
}

export const initialMapLayerVisibility: MapLayerVisibility = {
  requests: true,
  shelters: true,
  serviceCentres: true,
  volunteers: false,
  operationalZones: true,
  coverageRings: false,
};

export interface MapShelter {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  remainingCapacity?: number;
}

export interface MapServiceCentre {
  id: string;
  name: string;
  centreType: string;
  latitude: number;
  longitude: number;
}

export interface MapOperationalZone {
  id: string;
  name: string;
  operationalArea: string;
  isActive?: boolean;
  centerLatitude: number | null;
  centerLongitude: number | null;
  radiusKm: number | null;
}

export interface MapVolunteer {
  id: number;
  userId?: string | null;
  fullName: string;
  contactNumber: string | null;
  skills: string | null;
  isVerified: boolean;
  isAvailable: boolean;
  latitude: number;
  longitude: number;
}

export interface VolunteerDeploymentRequest {
  volunteerId?: string | null;
  status?: number | string | null;
}

export interface CalculatedRoute {
  distanceKm: number;
  durationMinutes: number;
  polyline: [number, number][];
  source: 'OSRM' | 'HaversineFallback';
}

const requestAlertSvg = `
  <circle cx="8.5" cy="8.5" r="6.5" stroke="#fff" stroke-width="1.5"/>
  <path d="M8.5 4.5v5" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
  <circle cx="8.5" cy="12.5" r="1" fill="#fff"/>`;

const shelterHouseSvg = `
  <path d="M3 7.2 8.5 2.8 14 7.2v6.1H10.6v-4H6.4v4H3V7.2Z" fill="#fff" stroke="#fff" stroke-width=".7" stroke-linejoin="round"/>`;

const medicalCrossSvg = `
  <path d="M6.1 2.5h4.8v3.6h3.6v4.8h-3.6v3.6H6.1v-3.6H2.5V6.1h3.6V2.5Z" fill="#fff"/>`;

const volunteerPersonSvg = `
  <circle cx="8.5" cy="5" r="2.4" fill="#fff"/>
  <path d="M3.3 14.5c0-3 2.2-5.2 5.2-5.2s5.2 2.2 5.2 5.2" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>`;

const markerSvg = (color: string, iconSvg: string, critical = false) => `
  <span class="tactical-marker-wrap${critical ? ' tactical-marker-critical' : ''}" aria-hidden="true">
    ${critical ? '<span class="tactical-marker-pulse"></span>' : ''}
    <svg class="tactical-marker-svg" width="38" height="48" viewBox="0 0 38 48" fill="none">
      <path d="M19 46S3.5 33.2 3.5 18.2C3.5 8.6 10.4 2 19 2s15.5 6.6 15.5 16.2C34.5 33.2 19 46 19 46Z" fill="${color}" stroke="#fff" stroke-width="2.5"/>
      <g transform="translate(10.5 9.5)" fill="none">${iconSvg}</g>
    </svg>
  </span>`;

export function getRequestMarkerIcon(severity: number | string) {
  const numericSeverity = typeof severity === 'string'
    ? ({
        low: 0,
        medium: 1,
        high: 2,
        critical: 3,
        '0': 0,
        '1': 1,
        '2': 2,
        '3': 3,
      }[severity.toLowerCase()] ?? 0)
    : severity;
  const colors: Record<number, string> = {
    0: '#3b82f6',
    1: '#eab308',
    2: '#f97316',
    3: '#ef4444',
  };
  return L.divIcon({
    className: 'ops-tactical-marker',
    html: markerSvg(colors[numericSeverity] ?? colors[0], requestAlertSvg, numericSeverity === 3),
    iconSize: [38, 48],
    iconAnchor: [19, 46],
    popupAnchor: [0, -42],
  });
}

export const shelterMarkerIcon = L.divIcon({
  className: 'ops-tactical-marker',
  html: markerSvg('#10b981', shelterHouseSvg),
  iconSize: [38, 48],
  iconAnchor: [19, 46],
  popupAnchor: [0, -42],
});

export const serviceCentreMarkerIcon = L.divIcon({
  className: 'ops-tactical-marker',
  html: markerSvg('#2563eb', medicalCrossSvg),
  iconSize: [38, 48],
  iconAnchor: [19, 46],
  popupAnchor: [0, -42],
});

export function getActiveDeploymentUserIds(requests: readonly VolunteerDeploymentRequest[]) {
  return new Set(
    requests
      .filter((request): request is VolunteerDeploymentRequest & { volunteerId: string } =>
        typeof request.volunteerId === 'string' &&
        ['ASSIGNED', 'ACKNOWLEDGED', 'EN ROUTE'].includes(normalizeRequestStatus(request.status)),
      )
      .map((request) => request.volunteerId.toLowerCase()),
  );
}

export function isVolunteerActivelyDeployed(
  volunteer: Pick<MapVolunteer, 'userId' | 'isVerified'>,
  activeDeploymentUserIds: ReadonlySet<string>,
) {
  return Boolean(
    volunteer.isVerified &&
    volunteer.userId &&
    activeDeploymentUserIds.has(volunteer.userId.toLowerCase()),
  );
}

export function isVolunteerReadyForDeployment(
  volunteer: Pick<MapVolunteer, 'userId' | 'isAvailable' | 'isVerified'>,
  activeDeploymentUserIds: ReadonlySet<string>,
) {
  return volunteer.isVerified &&
    volunteer.isAvailable &&
    Boolean(volunteer.userId) &&
    !isVolunteerActivelyDeployed(volunteer, activeDeploymentUserIds);
}

export function getVolunteerStatusLabel(
  volunteer: Pick<MapVolunteer, 'userId' | 'isAvailable' | 'isVerified'>,
  activeDeploymentUserIds: ReadonlySet<string>,
) {
  if (!volunteer.isVerified) return 'Pending verification';
  if (isVolunteerActivelyDeployed(volunteer, activeDeploymentUserIds)) return 'Deployed';
  if (isVolunteerReadyForDeployment(volunteer, activeDeploymentUserIds)) return 'Available';
  return 'Unavailable';
}

export function getVolunteerMapStatus(
  volunteer: Pick<MapVolunteer, 'userId' | 'isAvailable' | 'isVerified'>,
  activeDeploymentUserIds: ReadonlySet<string>,
) {
  const status = getVolunteerStatusLabel(volunteer, activeDeploymentUserIds);
  return status === 'Available' ? 'Standby' : status;
}

export function getVolunteerMarkerIcon(isAvailable: boolean) {
  return L.divIcon({
    className: 'ops-tactical-marker',
    html: markerSvg(isAvailable ? '#8b5cf6' : '#f59e0b', volunteerPersonSvg),
    iconSize: [38, 48],
    iconAnchor: [19, 46],
    popupAnchor: [0, -42],
  });
}

export function isMappableVolunteer(
  volunteer: MapVolunteer,
): volunteer is MapVolunteer & { latitude: number; longitude: number } {
  return volunteer.isVerified &&
    Number.isFinite(volunteer.latitude) &&
    Number.isFinite(volunteer.longitude) &&
    volunteer.latitude !== 0 &&
    volunteer.longitude !== 0 &&
    Math.abs(volunteer.latitude) <= 90 &&
    Math.abs(volunteer.longitude) <= 180;
}

export function RoutePolyline({ route }: { route: CalculatedRoute | null }) {
  if (!route) return null;

  return (
    <Polyline
      positions={route.polyline}
      pathOptions={{ color: '#7c3aed', weight: 5, opacity: 0.85 }}
    >
      <Popup>
        Road distance: {route.distanceKm.toFixed(1)} km · ETA: {route.durationMinutes.toFixed(0)} mins
        {route.source === 'HaversineFallback' && <div>Straight-line estimate (routing service unavailable)</div>}
      </Popup>
    </Polyline>
  );
}

export function MapLayerToggles({
  layers,
  onToggle,
  showCoverageRings = false,
  showVolunteers = false,
}: {
  layers: MapLayerVisibility;
  onToggle: (key: MapLayerKey) => void;
  showCoverageRings?: boolean;
  showVolunteers?: boolean;
}) {
  const options: { key: MapLayerKey; label: string }[] = [
    { key: 'requests', label: 'Assistance Requests' },
    { key: 'shelters', label: 'Shelters' },
    { key: 'serviceCentres', label: 'Service Centres' },
    ...(showVolunteers ? [{ key: 'volunteers' as const, label: 'Volunteers' }] : []),
    { key: 'operationalZones', label: 'Operational Area Zones' },
    ...(showCoverageRings ? [{ key: 'coverageRings' as const, label: 'Coverage Rings' }] : []),
  ];

  const legendIcon = (key: MapLayerKey) => {
    if (key === 'requests') {
      return (
        <svg
          aria-hidden="true"
          className="h-[18px] w-[18px] shrink-0"
          viewBox="0 0 18 18"
          fill="none"
        >
          <path d="M9 17S2 11.5 2 7a7 7 0 0 1 14 0c0 4.5-7 10-7 10Z" fill="#ef4444" stroke="#ef4444" strokeWidth="1"/>
          <circle cx="9" cy="7" r="4" fill="#fff"/>
          <path d="M9 4.8v3" stroke="#ef4444" strokeWidth="1.4" strokeLinecap="round"/>
          <circle cx="9" cy="9.4" r=".7" fill="#ef4444"/>
        </svg>
      );
    }
    if (key === 'shelters') {
      return (
        <svg aria-hidden="true" className="h-[18px] w-[18px] shrink-0" viewBox="0 0 18 18" fill="none">
          <path d="M9 17S2 11.5 2 7a7 7 0 0 1 14 0c0 4.5-7 10-7 10Z" fill="#10b981" stroke="#10b981"/>
          <path d="M5.5 7.2 9 4.5l3.5 2.7v4H10v-2.6H8v2.6H5.5v-4Z" fill="#fff" stroke="#fff" strokeWidth=".4" strokeLinejoin="round"/>
        </svg>
      );
    }
    if (key === 'serviceCentres') {
      return (
        <svg aria-hidden="true" className="h-[18px] w-[18px] shrink-0" viewBox="0 0 18 18" fill="none">
          <path d="M9 17S2 11.5 2 7a7 7 0 0 1 14 0c0 4.5-7 10-7 10Z" fill="#2563eb" stroke="#2563eb"/>
          <path d="M7.4 4.7h3.2v2.4h2.4v3.2h-2.4v2.4H7.4v-2.4H5V7.1h2.4V4.7Z" fill="#fff"/>
        </svg>
      );
    }
    if (key === 'volunteers') {
      return (
        <svg aria-hidden="true" className="h-[18px] w-[18px] shrink-0" viewBox="0 0 18 18" fill="none">
          <path d="M9 17S2 11.5 2 7a7 7 0 0 1 14 0c0 4.5-7 10-7 10Z" fill="#8b5cf6" stroke="#8b5cf6"/>
          <circle cx="9" cy="6" r="2" fill="#fff"/>
          <path d="M5.5 12.7c0-2.1 1.5-3.7 3.5-3.7s3.5 1.6 3.5 3.7" stroke="#fff" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
      );
    }
    if (key === 'operationalZones') {
      return (
        <svg aria-hidden="true" className="h-[18px] w-[18px] shrink-0" viewBox="0 0 18 18" fill="none">
          <circle cx="9" cy="9" r="7" fill="#f59e0b" fillOpacity=".14" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="3 2"/>
          <circle cx="9" cy="9" r="2.5" fill="#f59e0b" fillOpacity=".28" stroke="#f59e0b" strokeWidth="1"/>
        </svg>
      );
    }
    return (
      <svg aria-hidden="true" className="h-[18px] w-[18px] shrink-0" viewBox="0 0 18 18" fill="none">
        <circle cx="9" cy="9" r="7" fill="#2563eb" fillOpacity=".05" stroke="#2563eb" strokeWidth="1"/>
      </svg>
    );
  };

  return (
    <fieldset className="flex flex-wrap items-center gap-1.5">
      <legend className="sr-only">Map layers</legend>
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={layers[option.key]}
          onClick={() => onToggle(option.key)}
          className={`inline-flex min-h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-1 text-[10px] font-semibold transition-all duration-200 ${
            layers[option.key]
              ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head shadow-sm'
              : 'border-[var(--line)] bg-[var(--surface)] tx-muted opacity-50'
          }`}
        >
          {legendIcon(option.key)}
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

export function OperationalMapOverlays({
  layers,
  shelters,
  serviceCentres,
  volunteers = [],
  activeDeploymentUserIds = new Set<string>(),
  zones,
  coverageRadiusKm = 10,
}: {
  layers: MapLayerVisibility;
  shelters: MapShelter[];
  serviceCentres: MapServiceCentre[];
  volunteers?: MapVolunteer[];
  activeDeploymentUserIds?: ReadonlySet<string>;
  zones: MapOperationalZone[];
  coverageRadiusKm?: number;
}) {
  return (
    <>
      {layers.shelters && layers.coverageRings && shelters.map((shelter) => (
        <Circle
          key={`shelter-ring-${shelter.id}`}
          center={[shelter.latitude, shelter.longitude]}
          radius={coverageRadiusKm * 1000}
          pathOptions={{ color: '#16a34a', fillColor: '#16a34a', fillOpacity: 0.06, weight: 1 }}
        />
      ))}
      {layers.shelters && shelters.map((shelter) => (
        <Marker
          key={`shelter-layer-${shelter.id}`}
          position={[shelter.latitude, shelter.longitude]}
          icon={shelterMarkerIcon}
        >
          <Popup>
            <strong>{shelter.name}</strong>
            {shelter.remainingCapacity !== undefined && (
              <div>{shelter.remainingCapacity} spaces remaining</div>
            )}
          </Popup>
        </Marker>
      ))}
      {layers.serviceCentres && layers.coverageRings && serviceCentres.map((centre) => (
        <Circle
          key={`centre-ring-${centre.id}`}
          center={[centre.latitude, centre.longitude]}
          radius={coverageRadiusKm * 1000}
          pathOptions={{ color: '#2563eb', fillColor: '#2563eb', fillOpacity: 0.05, weight: 1 }}
        />
      ))}
      {layers.serviceCentres && serviceCentres.map((centre) => (
        <Marker
          key={`centre-layer-${centre.id}`}
          position={[centre.latitude, centre.longitude]}
          icon={serviceCentreMarkerIcon}
        >
          <Popup>
            <strong>{centre.name}</strong>
            <div>{centre.centreType}</div>
          </Popup>
        </Marker>
      ))}
      {layers.volunteers && volunteers.filter(isMappableVolunteer).map((volunteer) => (
        <Marker
          key={`volunteer-layer-${volunteer.id}`}
          position={[volunteer.latitude, volunteer.longitude]}
          icon={getVolunteerMarkerIcon(isVolunteerReadyForDeployment(volunteer, activeDeploymentUserIds))}
        >
          <Popup>
            <strong>{volunteer.fullName}</strong>
            <div className="ha-popup-sub">{getVolunteerMapStatus(volunteer, activeDeploymentUserIds)}</div>
            <div>Skills: {volunteer.skills || 'Not listed'}</div>
            <div>Contact: {volunteer.contactNumber || 'Not provided'}</div>
          </Popup>
        </Marker>
      ))}
      {layers.operationalZones && zones
        .filter((zone) =>
          zone.centerLatitude !== null &&
          zone.centerLongitude !== null &&
          zone.isActive !== false)
        .map((zone) => (
          <Circle
            key={`zone-layer-${zone.id}`}
            center={[zone.centerLatitude!, zone.centerLongitude!]}
            radius={Math.max(0.1, zone.radiusKm ?? 10) * 1000}
            pathOptions={{ color: '#f59e0b', fillColor: '#f59e0b', fillOpacity: 0.14, weight: 2 }}
          >
            <Popup>
              <strong>{zone.name}</strong>
              <div>{zone.operationalArea}</div>
              <div>{zone.radiusKm ?? 10} km operational radius</div>
            </Popup>
          </Circle>
        ))}
    </>
  );
}

