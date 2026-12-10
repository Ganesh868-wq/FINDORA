import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useGeolocation } from '@/hooks/useGeolocation';
import { ServicesProvider } from '@/contexts/ServicesContext';
import { AuthProvider } from '@/contexts/AuthContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { ReportForm } from '@/components/reports/ReportForm';
import { createDemoServices, DEMO_PASSWORD } from '@/services/demo/demoServices';

function installMockGeolocation() {
  const getCurrentPosition = vi.fn();
  const watchPosition = vi.fn();
  const clearWatch = vi.fn();

  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition,
      watchPosition,
      clearWatch,
    },
  });

  return { getCurrentPosition, watchPosition, clearWatch };
}

function makePosition(lat: number, lng: number, accuracy = 18): GeolocationPosition {
  return {
    coords: {
      latitude: lat,
      longitude: lng,
      accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON: () => ({}),
    },
    timestamp: Date.now(),
    toJSON: () => ({}),
  };
}

describe('useGeolocation Hook & Live Location Privacy', () => {
  const originalGeolocation = navigator.geolocation;

  afterEach(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: originalGeolocation,
    });
    vi.restoreAllMocks();
  });

  it('does not request geolocation automatically on mount and handles permission grant + clear', () => {
    const mock = installMockGeolocation();
    const { result } = renderHook(() => useGeolocation());

    expect(mock.getCurrentPosition).not.toHaveBeenCalled();
    expect(mock.watchPosition).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');

    act(() => {
      result.current.requestLiveLocation();
    });
    expect(result.current.isLoading).toBe(true);
    expect(mock.getCurrentPosition).toHaveBeenCalledTimes(1);

    const onSuccess = mock.getCurrentPosition.mock.calls[0]?.[0] as PositionCallback;
    act(() => {
      onSuccess(makePosition(37.43123, -122.17456, 14));
    });

    expect(result.current.status).toBe('located');
    expect(result.current.coords?.lat).toBe(37.43123);
    expect(result.current.coords?.lng).toBe(-122.17456);
    expect(result.current.coords?.accuracyMeters).toBe(14);

    act(() => {
      result.current.clearLocation();
    });
    expect(result.current.coords).toBeNull();
    expect(result.current.status).toBe('idle');
  });

  it('handles permission denied, position unavailable, timeout, and unsupported browser cases', () => {
    const mock = installMockGeolocation();
    const { result } = renderHook(() => useGeolocation());

    const triggerError = (code: number) => {
      act(() => {
        result.current.requestLiveLocation();
      });
      const lastCall = mock.getCurrentPosition.mock.calls.at(-1);
      const onError = lastCall?.[1] as PositionErrorCallback;
      act(() => {
        onError({
          code,
          message: 'geo error',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        });
      });
    };

    triggerError(1);
    expect(result.current.errorMessage).toMatch(/permission was denied/i);

    triggerError(2);
    expect(result.current.errorMessage).toMatch(/position is currently unavailable/i);

    triggerError(3);
    expect(result.current.errorMessage).toMatch(/timed out/i);

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: undefined,
    });
    const unsupportedHook = renderHook(() => useGeolocation());
    act(() => {
      unsupportedHook.result.current.requestLiveLocation();
    });
    expect(unsupportedHook.result.current.status).toBe('unsupported');
  });

  it('tracks with watchPosition, throttles redundant fixes, and cleans up on unmount', () => {
    const mock = installMockGeolocation();
    mock.watchPosition.mockReturnValue(42);

    const onUpdate = vi.fn();
    const { result, unmount } = renderHook(() =>
      useGeolocation({
        minUpdateIntervalMs: 5000,
        minDistanceMeters: 10,
        onLocationUpdate: onUpdate,
      }),
    );

    act(() => {
      result.current.startLiveTracking();
    });

    expect(result.current.isTracking).toBe(true);
    expect(mock.watchPosition).toHaveBeenCalledTimes(1);

    const onWatchSuccess = mock.watchPosition.mock.calls[0]?.[0] as PositionCallback;
    act(() => {
      onWatchSuccess(makePosition(37.43, -122.17, 25));
    });
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // Nearly identical position immediately after should be throttled to save battery
    act(() => {
      onWatchSuccess(makePosition(37.43001, -122.17001, 24));
    });
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // Significant movement (> 10m) updates marker
    act(() => {
      onWatchSuccess(makePosition(37.431, -122.17, 20));
    });
    expect(onUpdate).toHaveBeenCalledTimes(2);

    unmount();
    expect(mock.clearWatch).toHaveBeenCalledWith(42);
  });

  it('attaches current location in ReportForm without silently overwriting manual selection and persists accuracy + confirmation', async () => {
    const user = userEvent.setup();
    const mock = installMockGeolocation();
    mock.getCurrentPosition.mockImplementation((success: PositionCallback) => {
      success(makePosition(37.4325, -122.1755, 12));
    });

    const services = createDemoServices({ persist: false });
    await services.auth.loginWithEmail('maya.student@findora.demo', DEMO_PASSWORD);

    render(
      <MemoryRouter>
        <ServicesProvider services={services}>
          <AuthProvider>
            <ToastProvider>
              <ReportForm kind="lost" />
            </ToastProvider>
          </AuthProvider>
        </ServicesProvider>
      </MemoryRouter>,
    );

    // Clicking Use Current Location attaches live coordinates & accuracy
    await user.click(screen.getByRole('button', { name: /Use Current Location/i }));
    await waitFor(() => {
      expect(screen.getByText(/37\.4325, -122\.1755 \(±12 m\)/i)).toBeInTheDocument();
    });

    // Confirm location button marks it confirmed
    await user.click(screen.getByRole('button', { name: /Confirm This Location/i }));
    expect(screen.getByText('Location Confirmed')).toBeInTheDocument();

    // User switches preset zone manually -> manualOverrideActive prevents silent overwrite from live updates
    await user.selectOptions(screen.getByLabelText(/Quick Venue Zone/i), 'Transit Center Platform');
    expect(screen.getByText(/Manual map pin preserved/i)).toBeInTheDocument();

    // Re-trigger Use My Live Location -> manual pin stays intact until user clicks Use Current Location
    await user.click(screen.getByRole('button', { name: /Use My Live Location/i }));
    expect(screen.getByText(/Selected: 37\.4419, -122\.1645/i)).toBeInTheDocument();

    // Explicitly click Use Current Location -> now applies live coords and submits cleanly
    await user.click(screen.getByRole('button', { name: /Use Current Location/i }));
    await user.click(screen.getByRole('button', { name: /Confirm This Location/i }));

    await user.type(screen.getByLabelText(/Item Name \/ Short Title/i), 'Blue Hydro Flask Bottle');
    await user.type(
      screen.getByLabelText(/Detailed Description/i),
      'Insulated 32oz navy blue water bottle with national park stickers.',
    );
    await user.type(screen.getByLabelText(/Primary Color/i), 'blue');

    await user.click(screen.getByRole('button', { name: /Publish Lost Report/i }));

    await waitFor(async () => {
      const res = await services.reports.listReports({ searchQuery: 'Hydro Flask' });
      expect(res.items.length).toBe(1);
      const saved = res.items[0];
      expect(saved?.location.accuracyMeters).toBe(12);
      expect(saved?.location.confirmedByUser).toBe(true);
      expect(saved?.location.locationSource).toBe('live_geolocation');
    });
  });
});
