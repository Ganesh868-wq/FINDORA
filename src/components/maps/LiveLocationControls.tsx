import type React from 'react';
import {
  CheckCircle2,
  Crosshair,
  LocateFixed,
  Navigation,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import type { UseGeolocationResult } from '@/hooks/useGeolocation';
import { Badge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';

export interface LiveLocationControlsProps {
  geolocation: UseGeolocationResult;
  mode: 'browse' | 'report';
  /** Report form: applies current detected coordinates into the report draft */
  onApplyCurrentToReport?: (() => void) | undefined;
  /** Report form: explicitly confirms the currently selected report location */
  onConfirmLocation?: (() => void) | undefined;
  /** Clears live geolocation (and optionally selected report pin) */
  onClearAll?: (() => void) | undefined;
  /** Indicates whether the report form location has been confirmed by the user */
  locationConfirmed?: boolean | undefined;
  /** Indicates whether the user manually customized the report pin on the map */
  manualOverrideActive?: boolean | undefined;
  /** True if report coordinates are currently set/active */
  hasSelectedLocation?: boolean | undefined;
}

function getAccuracyDescription(accuracyMeters: number): string {
  if (accuracyMeters <= 25) return 'High precision';
  if (accuracyMeters <= 100) return 'Good precision';
  return 'Approximate area';
}

export function LiveLocationControls({
  geolocation,
  mode,
  onApplyCurrentToReport,
  onConfirmLocation,
  onClearAll,
  locationConfirmed = false,
  manualOverrideActive = false,
  hasSelectedLocation = false,
}: LiveLocationControlsProps): React.ReactElement {
  const {
    status,
    coords,
    errorMessage,
    isLoading,
    isTracking,
    requestLiveLocation,
    startLiveTracking,
    stopLiveTracking,
    clearLocation,
  } = geolocation;

  const handleClear = (): void => {
    clearLocation();
    onClearAll?.();
  };

  return (
    <div
      aria-label="Live location controls"
      className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/90 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LocateFixed className="h-4 w-4 text-blue-700" aria-hidden="true" />
          <span className="text-xs font-bold text-slate-900">Live Location &amp; Privacy Controls</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="status" aria-live="polite">
          {isLoading ? <Badge tone="indigo">Detecting location...</Badge> : null}
          {isTracking ? <Badge tone="sky">Live Tracking Active</Badge> : null}
          {!isLoading && !isTracking && coords ? (
            <Badge tone="emerald">Location Detected</Badge>
          ) : null}
          {mode === 'report' && locationConfirmed ? (
            <Badge tone="emerald">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Location Confirmed
            </Badge>
          ) : null}
          {status === 'idle' && !coords ? <Badge tone="neutral">Location Off</Badge> : null}
        </div>
      </div>

      <p className="flex items-start gap-1.5 text-xs text-slate-600">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
        <span>
          Your browser asks for permission only when you click a location button. Live location stays
          private in your browser, never tracks in the background, and is saved only if you attach it
          and submit a report.
        </span>
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="primary"
          loading={status === 'requesting'}
          onClick={requestLiveLocation}
        >
          <Crosshair className="h-4 w-4" aria-hidden="true" />
          Use My Live Location
        </Button>

        {!isTracking ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={startLiveTracking}
          >
            <Navigation className="h-4 w-4 text-blue-700" aria-hidden="true" />
            Start Live Tracking
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="danger"
            onClick={stopLiveTracking}
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            Stop Tracking
          </Button>
        )}

        {mode === 'report' && onApplyCurrentToReport ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={onApplyCurrentToReport}
          >
            <LocateFixed className="h-4 w-4" aria-hidden="true" />
            Use Current Location
          </Button>
        ) : null}

        {mode === 'report' && onConfirmLocation ? (
          <Button
            type="button"
            size="sm"
            variant={locationConfirmed ? 'secondary' : 'outline'}
            disabled={!hasSelectedLocation}
            onClick={onConfirmLocation}
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Confirm This Location
          </Button>
        ) : null}

        {coords || hasSelectedLocation ? (
          <Button type="button" size="sm" variant="ghost" onClick={handleClear}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Clear Location
          </Button>
        ) : null}
      </div>

      {coords ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-950">
          <span>
            <strong>Coordinates:</strong>{' '}
            <span className="font-mono">
              {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
            </span>
          </span>
          <span>
            <strong>Accuracy:</strong> ±{coords.accuracyMeters} m ({getAccuracyDescription(coords.accuracyMeters)})
          </span>
          {manualOverrideActive ? (
            <span className="text-amber-900">
              Manual map pin preserved — click &ldquo;Use Current Location&rdquo; if you want to replace it.
            </span>
          ) : null}
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900"
        >
          {errorMessage}
        </div>
      ) : null}
    </div>
  );
}
