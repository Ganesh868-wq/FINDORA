import { useCallback, useEffect, useRef, useState } from 'react';
import { haversineDistanceKm } from '@/utils/geo';

export type GeolocationStatus =
  'idle' | 'requesting' | 'located' | 'tracking' | 'error' | 'unsupported';

export interface LiveCoordinates {
  lat: number;
  lng: number;
  accuracyMeters: number;
  updatedAt: string;
}

export interface UseGeolocationOptions {
  /** Minimum ms between accepted watchPosition updates to conserve battery */
  minUpdateIntervalMs?: number;
  /** Minimum movement in meters before emitting a new watchPosition update */
  minDistanceMeters?: number;
  /** Optional callback fired whenever a new valid coordinate is accepted */
  onLocationUpdate?: ((coords: LiveCoordinates, source: 'single' | 'watch') => void) | undefined;
}

export interface UseGeolocationResult {
  status: GeolocationStatus;
  coords: LiveCoordinates | null;
  errorMessage: string | null;
  isSupported: boolean;
  isLoading: boolean;
  isTracking: boolean;
  requestLiveLocation: () => void;
  startLiveTracking: () => void;
  stopLiveTracking: () => void;
  clearLocation: () => void;
}

const MIN_INTERVAL_MS_DEFAULT = 3000;
const MIN_DISTANCE_METERS_DEFAULT = 5;

function mapGeolocationError(err: GeolocationPositionError): string {
  switch (err.code) {
    case 1:
      return 'Location permission was denied. Enable browser location access or select an approximate zone manually on the map.';
    case 2:
      return 'Your position is currently unavailable. Check device location services or pick a location on the map.';
    case 3:
      return 'Location detection timed out. Please try again or choose a location manually on the map.';
    default:
      return 'Unable to retrieve your current location. You can still pick an approximate location on the map.';
  }
}

export function useGeolocation(options: UseGeolocationOptions = {}): UseGeolocationResult {
  const minUpdateIntervalMs = options.minUpdateIntervalMs ?? MIN_INTERVAL_MS_DEFAULT;
  const minDistanceMeters = options.minDistanceMeters ?? MIN_DISTANCE_METERS_DEFAULT;
  const onLocationUpdateRef = useRef(options.onLocationUpdate);
  onLocationUpdateRef.current = options.onLocationUpdate;

  const isSupported =
    typeof navigator !== 'undefined' && typeof navigator.geolocation !== 'undefined';

  const [status, setStatus] = useState<GeolocationStatus>('idle');
  const [coords, setCoords] = useState<LiveCoordinates | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [waitingFirstWatchFix, setWaitingFirstWatchFix] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const lastAcceptedRef = useRef<{ coords: LiveCoordinates; timestampMs: number } | null>(null);

  const clearWatcher = useCallback(() => {
    if (watchIdRef.current !== null && isSupported) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setWaitingFirstWatchFix(false);
  }, [isSupported]);

  useEffect(() => {
    return () => {
      clearWatcher();
    };
  }, [clearWatcher]);

  const toLiveCoordinates = (pos: GeolocationPosition): LiveCoordinates => ({
    lat: Math.round(pos.coords.latitude * 100000) / 100000,
    lng: Math.round(pos.coords.longitude * 100000) / 100000,
    accuracyMeters: Math.round(pos.coords.accuracy),
    updatedAt: new Date(pos.timestamp || Date.now()).toISOString(),
  });

  const requestLiveLocation = useCallback(() => {
    if (!isSupported) {
      setStatus('unsupported');
      setErrorMessage(
        'Geolocation is not supported in this browser. Pick a location manually on the map.',
      );
      return;
    }

    setErrorMessage(null);
    setStatus('requesting');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next = toLiveCoordinates(position);
        lastAcceptedRef.current = { coords: next, timestampMs: Date.now() };
        setCoords(next);
        setStatus((prev) => (prev === 'tracking' ? 'tracking' : 'located'));
        onLocationUpdateRef.current?.(next, 'single');
      },
      (err) => {
        setStatus('error');
        setErrorMessage(mapGeolocationError(err));
      },
      {
        enableHighAccuracy: true,
        timeout: 12_000,
        maximumAge: 15_000,
      },
    );
  }, [isSupported]);

  const startLiveTracking = useCallback(() => {
    if (!isSupported) {
      setStatus('unsupported');
      setErrorMessage('Geolocation is not supported in this browser.');
      return;
    }

    clearWatcher();
    setErrorMessage(null);
    setStatus('tracking');
    if (!coords) {
      setWaitingFirstWatchFix(true);
    }

    const id = navigator.geolocation.watchPosition(
      (position) => {
        const next = toLiveCoordinates(position);
        const nowMs = Date.now();
        const prev = lastAcceptedRef.current;

        if (prev) {
          const elapsed = nowMs - prev.timestampMs;
          const movedMeters =
            haversineDistanceKm(prev.coords.lat, prev.coords.lng, next.lat, next.lng) * 1000;
          const accuracyImproved = prev.coords.accuracyMeters - next.accuracyMeters > 15;

          if (
            elapsed < minUpdateIntervalMs &&
            movedMeters < minDistanceMeters &&
            !accuracyImproved
          ) {
            return;
          }
        }

        lastAcceptedRef.current = { coords: next, timestampMs: nowMs };
        setWaitingFirstWatchFix(false);
        setCoords(next);
        setStatus('tracking');
        onLocationUpdateRef.current?.(next, 'watch');
      },
      (err) => {
        clearWatcher();
        setStatus('error');
        setErrorMessage(mapGeolocationError(err));
      },
      {
        enableHighAccuracy: true,
        timeout: 15_000,
        maximumAge: 10_000,
      },
    );

    watchIdRef.current = id;
  }, [isSupported, clearWatcher, coords, minUpdateIntervalMs, minDistanceMeters]);

  const stopLiveTracking = useCallback(() => {
    clearWatcher();
    setStatus((prev) => {
      if (prev === 'tracking') {
        return coords ? 'located' : 'idle';
      }
      return prev;
    });
  }, [clearWatcher, coords]);

  const clearLocation = useCallback(() => {
    clearWatcher();
    lastAcceptedRef.current = null;
    setCoords(null);
    setErrorMessage(null);
    setStatus('idle');
  }, [clearWatcher]);

  return {
    status,
    coords,
    errorMessage,
    isSupported,
    isLoading: status === 'requesting' || waitingFirstWatchFix,
    isTracking: status === 'tracking',
    requestLiveLocation,
    startLiveTracking,
    stopLiveTracking,
    clearLocation,
  };
}
