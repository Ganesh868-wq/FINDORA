import type React from 'react';
import { useState } from 'react';
import { MapPin, Shield, List, Map as MapIcon } from 'lucide-react';
import type { ItemReport } from '@/types/report';
import { useGeolocation, type UseGeolocationResult } from '@/hooks/useGeolocation';
import { Badge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { isValidLatLng } from '@/utils/geo';
import { LostAndFoundMap } from './LostAndFoundMap';
import { LiveLocationControls } from './LiveLocationControls';

export interface ApproximateLocationMapProps {
  reports: readonly ItemReport[];
  selectedReportId?: string;
  onSelectReport?: (report: ItemReport) => void;
  isSampleFallback?: boolean;
  heightClassName?: string;
  showLiveLocationControls?: boolean;
  geolocation?: UseGeolocationResult;
}

/**
 * Privacy-preserving approximate location viewer powered by Leaflet & OpenStreetMap,
 * with opt-in live geolocation controls and a WCAG-accessible tabular alternative.
 */
export function ApproximateLocationMap({
  reports,
  selectedReportId,
  onSelectReport,
  isSampleFallback = false,
  heightClassName,
  showLiveLocationControls = true,
  geolocation: externalGeolocation,
}: ApproximateLocationMapProps): React.ReactElement {
  const [viewMode, setViewMode] = useState<'visual' | 'table'>('visual');
  const [centerOnUser, setCenterOnUser] = useState(false);

  const internalGeolocation = useGeolocation({
    onLocationUpdate: () => {
      setCenterOnUser(true);
    },
  });
  const geolocation = externalGeolocation ?? internalGeolocation;

  const handleSelectReport = (report: ItemReport): void => {
    setCenterOnUser(false);
    onSelectReport?.(report);
  };

  return (
    <section
      aria-labelledby="approx-map-heading"
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="approx-map-heading"
            className="flex items-center gap-2 text-base font-bold text-slate-900"
          >
            <MapPin className="h-4 w-4 text-indigo-700" aria-hidden="true" />
            Approximate Public Zone Map
          </h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
            <Shield className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            Exact street addresses and home coordinates are automatically fuzzed (~440m zones).
          </p>
        </div>

        <div className="flex items-center gap-2" role="group" aria-label="Map display mode">
          <Button
            size="sm"
            variant={viewMode === 'visual' ? 'primary' : 'outline'}
            onClick={() => setViewMode('visual')}
            aria-pressed={viewMode === 'visual'}
          >
            <MapIcon className="h-4 w-4" aria-hidden="true" />
            Map View
          </Button>
          <Button
            size="sm"
            variant={viewMode === 'table' ? 'primary' : 'outline'}
            onClick={() => setViewMode('table')}
            aria-pressed={viewMode === 'table'}
          >
            <List className="h-4 w-4" aria-hidden="true" />
            Accessible Table
          </Button>
        </div>
      </div>

      {showLiveLocationControls ? (
        <LiveLocationControls
          geolocation={geolocation}
          mode="browse"
          onClearAll={() => setCenterOnUser(false)}
        />
      ) : null}

      {viewMode === 'visual' ? (
        <LostAndFoundMap
          reports={reports}
          selectedReportId={selectedReportId}
          onSelectReport={handleSelectReport}
          userLocation={geolocation.coords}
          centerOverride={
            centerOnUser && geolocation.coords
              ? { lat: geolocation.coords.lat, lng: geolocation.coords.lng }
              : null
          }
          isSampleFallback={isSampleFallback}
          {...(heightClassName ? { heightClassName } : {})}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">
              Accessible tabular list of approximate report locations
            </caption>
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-600">
                <th className="py-2 pr-4">Type</th>
                <th className="py-2 pr-4">Item</th>
                <th className="py-2 pr-4">Approximate Area</th>
                <th className="py-2 pr-4">Venue Type</th>
                <th className="py-2">Zone Grid</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id} className="border-b border-slate-100">
                  <td className="py-2.5 pr-4">
                    <Badge tone={r.kind === 'lost' ? 'amber' : 'emerald'}>
                      {r.kind === 'lost' ? 'Lost' : 'Found'}
                    </Badge>
                  </td>
                  <td className="py-2.5 pr-4 font-semibold text-slate-900">{r.title}</td>
                  <td className="py-2.5 pr-4 text-slate-700">{r.location.areaLabel}</td>
                  <td className="py-2.5 pr-4 text-slate-700">{r.location.venueType}</td>
                  <td className="py-2.5 font-mono text-xs text-slate-600">
                    {isValidLatLng(r.location.approxLat, r.location.approxLng)
                      ? `${r.location.approxLat.toFixed(3)}, ${r.location.approxLng.toFixed(3)}`
                      : 'Unavailable'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
