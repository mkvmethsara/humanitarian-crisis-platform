import { Circle, CircleMarker, Polyline, Popup } from 'react-leaflet';

export type MapLayerKey = 'requests' | 'shelters' | 'serviceCentres' | 'operationalZones' | 'coverageRings';

export interface MapLayerVisibility {
  requests: boolean;
  shelters: boolean;
  serviceCentres: boolean;
  operationalZones: boolean;
  coverageRings: boolean;
}

export const initialMapLayerVisibility: MapLayerVisibility = {
  requests: true,
  shelters: true,
  serviceCentres: true,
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

export interface CalculatedRoute {
  distanceKm: number;
  durationMinutes: number;
  polyline: [number, number][];
  source: 'OSRM' | 'HaversineFallback';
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
}: {
  layers: MapLayerVisibility;
  onToggle: (key: MapLayerKey) => void;
  showCoverageRings?: boolean;
}) {
  const options: { key: MapLayerKey; label: string }[] = [
    { key: 'requests', label: 'Assistance Requests' },
    { key: 'shelters', label: 'Shelters' },
    { key: 'serviceCentres', label: 'Service Centres' },
    { key: 'operationalZones', label: 'Operational Area Zones' },
    ...(showCoverageRings ? [{ key: 'coverageRings' as const, label: 'Coverage Rings' }] : []),
  ];

  return (
    <fieldset className="flex flex-wrap gap-x-3 gap-y-1.5">
      <legend className="sr-only">Map layers</legend>
      {options.map((option) => (
        <label key={option.key} className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] tx-muted">
          <input
            type="checkbox"
            checked={layers[option.key]}
            onChange={() => onToggle(option.key)}
            className="accent-[var(--primary)]"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

export function OperationalMapOverlays({
  layers,
  shelters,
  serviceCentres,
  zones,
  coverageRadiusKm = 10,
}: {
  layers: MapLayerVisibility;
  shelters: MapShelter[];
  serviceCentres: MapServiceCentre[];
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
        <CircleMarker
          key={`shelter-layer-${shelter.id}`}
          center={[shelter.latitude, shelter.longitude]}
          radius={8}
          pathOptions={{ color: '#15803d', fillColor: '#22c55e', fillOpacity: 0.9, weight: 2 }}
        >
          <Popup>
            <strong>{shelter.name}</strong>
            {shelter.remainingCapacity !== undefined && (
              <div>{shelter.remainingCapacity} spaces remaining</div>
            )}
          </Popup>
        </CircleMarker>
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
        <CircleMarker
          key={`centre-layer-${centre.id}`}
          center={[centre.latitude, centre.longitude]}
          radius={7}
          pathOptions={{ color: '#1d4ed8', fillColor: '#3b82f6', fillOpacity: 0.9, weight: 2 }}
        >
          <Popup>
            <strong>{centre.name}</strong>
            <div>{centre.centreType}</div>
          </Popup>
        </CircleMarker>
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

