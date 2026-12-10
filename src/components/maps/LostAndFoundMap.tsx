import type React from 'react';
import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Circle,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  ZoomControl,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import { Link } from 'react-router-dom';
import { ITEM_CATEGORIES } from '@/config/constants';
import type { ItemReport } from '@/types/report';
import type { LiveCoordinates } from '@/hooks/useGeolocation';
import { formatReadableDate } from '@/utils/date';
import { isValidLatLng } from '@/utils/geo';
import { cn } from '@/utils/cn';
import { SEED_REPORTS } from '@/services/demo/seedData';
import { Badge } from '@/components/ui/Card';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface LostAndFoundMapProps {
  reports?: readonly ItemReport[];
  selectedReportId?: string | undefined;
  onSelectReport?: ((report: ItemReport) => void) | undefined;
  /** Enables click-to-pick location mode for report submission */
  selectionMode?: 'view' | 'picker';
  pickedLocation?: LatLngPoint | undefined;
  onPickLocation?: ((coords: LatLngPoint) => void) | undefined;
  /** Optional current browser geolocation shown as a distinctive blue "You are here" marker */
  userLocation?: LiveCoordinates | null | undefined;
  /** Optional explicit center override (e.g., center on live location immediately) */
  centerOverride?: LatLngPoint | null | undefined;
  /** When true, displays clearly labeled sample reports if live backend data is unavailable */
  isSampleFallback?: boolean;
  /** Optional override for responsive map container height */
  heightClassName?: string;
  /** Accessible label for the map region */
  ariaLabel?: string;
}

const DEFAULT_CENTER: [number, number] = [37.4282, -122.17];
const DEFAULT_ZOOM = 14;

function hasValidCoordinates(report: ItemReport): boolean {
  return isValidLatLng(report.location.approxLat, report.location.approxLng);
}

function formatCategoryLabel(category: ItemReport['category']): string {
  return ITEM_CATEGORIES.find((c) => c.value === category)?.label ?? category.replace('_', ' ');
}

function createPinIcon(kind: 'lost' | 'found' | 'picker', selected = false): L.DivIcon {
  const colors =
    kind === 'lost'
      ? { bg: '#d97706', border: '#78350f', label: 'L' }
      : kind === 'found'
        ? { bg: '#059669', border: '#064e3b', label: 'F' }
        : { bg: '#4338ca', border: '#1e1b4b', label: '+' };

  const ring = selected
    ? 'box-shadow:0 0 0 4px rgba(79,70,229,0.45);'
    : 'box-shadow:0 2px 6px rgba(15,23,42,0.35);';

  return L.divIcon({
    className: 'findora-leaflet-pin',
    html: `<span style="pointer-events:none;display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${colors.bg};border:2px solid ${colors.border};color:#ffffff;font-weight:800;font-size:12px;${ring}">${colors.label}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

function createUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'findora-user-location-pin',
    html: '<span style="pointer-events:none;display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:9999px;background:#2563eb;border:3px solid #ffffff;box-shadow:0 0 0 5px rgba(37,99,235,0.28);"><span style="width:8px;height:8px;border-radius:9999px;background:#ffffff;"></span></span>',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
  });
}

function MapClickHandler({
  enabled,
  onPick,
}: {
  enabled: boolean;
  onPick?: ((coords: LatLngPoint) => void) | undefined;
}): null {
  useMapEvents({
    click(event) {
      if (!enabled || !onPick) return;
      onPick({
        lat: Math.round(event.latlng.lat * 10000) / 10000,
        lng: Math.round(event.latlng.lng * 10000) / 10000,
      });
    },
  });
  return null;
}

function MapViewportSync({ center }: { center: [number, number] }): null {
  const map = useMap();
  const lat = center[0];
  const lng = center[1];

  useEffect(() => {
    map.setView([lat, lng], map.getZoom(), { animate: false });
  }, [map, lat, lng]);

  return null;
}

/**
 * Reusable, responsive OpenStreetMap + Leaflet map for viewing Lost & Found reports,
 * displaying the user's opt-in live geolocation, and picking approximate report locations.
 */
export function LostAndFoundMap({
  reports = [],
  selectedReportId,
  onSelectReport,
  selectionMode = 'view',
  pickedLocation,
  onPickLocation,
  userLocation,
  centerOverride,
  isSampleFallback = false,
  heightClassName = 'h-64 sm:h-80 lg:h-96',
  ariaLabel = 'Interactive OpenStreetMap of approximate lost and found locations',
}: LostAndFoundMapProps): React.ReactElement {
  const effectiveReports = useMemo(() => {
    if (isSampleFallback && reports.length === 0) {
      return SEED_REPORTS;
    }
    return reports;
  }, [isSampleFallback, reports]);

  const { validReports, invalidCount } = useMemo(() => {
    const valid: ItemReport[] = [];
    let invalid = 0;
    for (const report of effectiveReports) {
      if (hasValidCoordinates(report)) {
        valid.push(report);
      } else {
        invalid += 1;
      }
    }
    return { validReports: valid, invalidCount: invalid };
  }, [effectiveReports]);

  const mapCenter = useMemo<[number, number]>(() => {
    if (centerOverride && isValidLatLng(centerOverride.lat, centerOverride.lng)) {
      return [centerOverride.lat, centerOverride.lng];
    }

    if (
      selectionMode === 'picker' &&
      pickedLocation &&
      isValidLatLng(pickedLocation.lat, pickedLocation.lng)
    ) {
      return [pickedLocation.lat, pickedLocation.lng];
    }

    if (userLocation && isValidLatLng(userLocation.lat, userLocation.lng) && !selectedReportId) {
      return [userLocation.lat, userLocation.lng];
    }

    const selected = validReports.find((r) => r.id === selectedReportId);
    if (selected) {
      return [selected.location.approxLat, selected.location.approxLng];
    }

    if (userLocation && isValidLatLng(userLocation.lat, userLocation.lng)) {
      return [userLocation.lat, userLocation.lng];
    }

    const first = validReports[0];
    if (first) {
      return [first.location.approxLat, first.location.approxLng];
    }

    return DEFAULT_CENTER;
  }, [centerOverride, selectionMode, pickedLocation, userLocation, validReports, selectedReportId]);

  const positionedReports = useMemo(() => {
    const seen = new Map<string, number>();
    return validReports.map((report) => {
      const key = `${report.location.approxLat.toFixed(4)},${report.location.approxLng.toFixed(4)}`;
      const count = seen.get(key) ?? 0;
      seen.set(key, count + 1);
      // Small visual offset (~20m) when multiple reports share the same 440m privacy grid cell
      const angle = count * 2.1;
      const radius = count === 0 ? 0 : 0.00022 * Math.ceil(count / 2);
      return {
        report,
        lat: report.location.approxLat + Math.sin(angle) * radius,
        lng: report.location.approxLng + Math.cos(angle) * radius,
      };
    });
  }, [validReports]);

  const lostIcon = useMemo(() => createPinIcon('lost', false), []);
  const lostSelectedIcon = useMemo(() => createPinIcon('lost', true), []);
  const foundIcon = useMemo(() => createPinIcon('found', false), []);
  const foundSelectedIcon = useMemo(() => createPinIcon('found', true), []);
  const pickerIcon = useMemo(() => createPinIcon('picker', true), []);
  const userLocationIcon = useMemo(() => createUserLocationIcon(), []);

  return (
    <div className="space-y-2">
      {isSampleFallback ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <span>
            <strong>Sample Preview Data:</strong> Live backend reports are unavailable right now;
            showing labeled sample fixtures.
          </span>
          <Badge tone="amber">Sample Data</Badge>
        </div>
      ) : null}

      {invalidCount > 0 ? (
        <p role="status" className="text-xs text-slate-600">
          Skipped {invalidCount} report(s) with missing or invalid coordinates.
        </p>
      ) : null}

      <div
        role="region"
        aria-label={ariaLabel}
        className={cn(
          'relative isolate z-0 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100',
          heightClassName,
        )}
      >
        <MapContainer
          center={mapCenter}
          zoom={DEFAULT_ZOOM}
          scrollWheelZoom={false}
          zoomControl={false}
          className="h-full w-full"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />
          <ZoomControl position="topright" />
          <MapViewportSync center={mapCenter} />
          <MapClickHandler enabled={selectionMode === 'picker'} onPick={onPickLocation} />

          {selectionMode === 'view'
            ? positionedReports.map(({ report, lat, lng }) => {
                const isSelected = report.id === selectedReportId;
                const icon =
                  report.kind === 'lost'
                    ? isSelected
                      ? lostSelectedIcon
                      : lostIcon
                    : isSelected
                      ? foundSelectedIcon
                      : foundIcon;

                return (
                  <Marker
                    key={report.id}
                    position={[lat, lng]}
                    icon={icon}
                    eventHandlers={{
                      click: () => onSelectReport?.(report),
                    }}
                  >
                    <Popup>
                      <div className="min-w-48 space-y-1.5 text-xs text-slate-800">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              report.kind === 'lost'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-emerald-100 text-emerald-900'
                            }`}
                          >
                            {report.kind === 'lost' ? 'Lost' : 'Found'}
                          </span>
                          <span className="text-[11px] text-slate-600">
                            {formatReadableDate(report.eventDate)}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-950">{report.title}</p>
                        <p className="text-slate-700">
                          <strong>Category:</strong> {formatCategoryLabel(report.category)}
                        </p>
                        <p className="text-slate-700">
                          <strong>Approx. Location:</strong> {report.location.areaLabel} (
                          {report.location.venueType})
                        </p>
                        <Link
                          to={`/reports/${report.id}`}
                          className="inline-block pt-1 font-semibold text-indigo-700 hover:underline"
                        >
                          View report &amp; matches →
                        </Link>
                      </div>
                    </Popup>
                  </Marker>
                );
              })
            : null}

          {selectionMode === 'picker' &&
          pickedLocation &&
          isValidLatLng(pickedLocation.lat, pickedLocation.lng) ? (
            <Marker position={[pickedLocation.lat, pickedLocation.lng]} icon={pickerIcon}>
              <Popup>
                <div className="space-y-1 text-xs text-slate-800">
                  <p className="font-bold text-slate-950">Selected Report Location</p>
                  <p className="font-mono">
                    {pickedLocation.lat.toFixed(4)}, {pickedLocation.lng.toFixed(4)}
                  </p>
                  <p className="text-slate-600">
                    Coordinates are automatically fuzzed (~440m) when published.
                  </p>
                </div>
              </Popup>
            </Marker>
          ) : null}

          {userLocation && isValidLatLng(userLocation.lat, userLocation.lng) ? (
            <>
              {userLocation.accuracyMeters > 0 ? (
                <Circle
                  center={[userLocation.lat, userLocation.lng]}
                  radius={Math.min(2000, Math.max(10, userLocation.accuracyMeters))}
                  pathOptions={{
                    color: '#2563eb',
                    fillColor: '#3b82f6',
                    fillOpacity: 0.14,
                    weight: 1.5,
                  }}
                />
              ) : null}
              <Marker
                position={[userLocation.lat, userLocation.lng]}
                icon={userLocationIcon}
                zIndexOffset={600}
              >
                <Popup>
                  <div className="space-y-1 text-xs text-slate-800">
                    <p className="font-bold text-blue-700">You are here</p>
                    <p className="font-mono text-[11px]">
                      {userLocation.lat.toFixed(5)}, {userLocation.lng.toFixed(5)}
                    </p>
                    <p className="text-slate-600">
                      Accuracy: ±{userLocation.accuracyMeters} m (private to your browser)
                    </p>
                  </div>
                </Popup>
              </Marker>
            </>
          ) : null}
        </MapContainer>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        {selectionMode === 'picker' ? (
          <div className="flex flex-wrap items-center gap-3">
            <span>Click anywhere on the map to adjust the report location manually.</span>
            {userLocation ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-blue-700">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full bg-blue-600"
                  aria-hidden="true"
                />
                You are here
              </span>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full bg-amber-600"
                aria-hidden="true"
              />
              Lost ({validReports.filter((r) => r.kind === 'lost').length})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-600"
                aria-hidden="true"
              />
              Found ({validReports.filter((r) => r.kind === 'found').length})
            </span>
            {userLocation ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-blue-700">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full bg-blue-600"
                  aria-hidden="true"
                />
                You are here (±{userLocation.accuracyMeters} m)
              </span>
            ) : null}
          </div>
        )}
        <span>Map tiles &copy; OpenStreetMap contributors</span>
      </div>
    </div>
  );
}
