import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LostAndFoundMap } from '@/components/maps/LostAndFoundMap';
import { ApproximateLocationMap } from '@/components/maps/ApproximateLocationMap';
import { isValidLatLng } from '@/utils/geo';
import { SEED_REPORTS } from '@/services/demo/seedData';
import type { ItemReport } from '@/types/report';

describe('LostAndFoundMap & ApproximateLocationMap (Leaflet / OpenStreetMap)', () => {
  it('validates coordinates and filters out missing or invalid coordinates gracefully', () => {
    const baseReport = SEED_REPORTS[0];
    if (!baseReport) throw new Error('Expected seed report');

    const invalidReport: ItemReport = {
      ...baseReport,
      id: 'rep_invalid_coords',
      location: {
        areaLabel: 'Unknown Area',
        venueType: 'Unknown',
        approxLat: Number.NaN,
        approxLng: 999,
      },
    };

    expect(isValidLatLng(baseReport.location.approxLat, baseReport.location.approxLng)).toBe(true);
    expect(isValidLatLng(invalidReport.location.approxLat, invalidReport.location.approxLng)).toBe(
      false,
    );

    render(
      <MemoryRouter>
        <LostAndFoundMap reports={[baseReport, invalidReport]} />
      </MemoryRouter>,
    );

    expect(
      screen.getByText(/Skipped 1 report\(s\) with missing or invalid coordinates/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/OpenStreetMap contributors/i)).toBeInTheDocument();
  });

  it('displays clearly labeled sample data when backend fallback is active', () => {
    render(
      <MemoryRouter>
        <LostAndFoundMap reports={[]} isSampleFallback />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Sample Preview Data:/i)).toBeInTheDocument();
    expect(screen.getByText(/Sample Data/i)).toBeInTheDocument();
  });

  it('toggles between Leaflet Map View and Accessible Table in ApproximateLocationMap', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const firstReport = SEED_REPORTS[0];
    if (!firstReport) throw new Error('Expected seed report');

    render(
      <MemoryRouter>
        <ApproximateLocationMap reports={SEED_REPORTS} onSelectReport={onSelect} />
      </MemoryRouter>,
    );

    expect(screen.getByRole('button', { name: /Map View/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: /Accessible Table/i }));

    expect(
      screen.getByRole('table', {
        name: /Accessible tabular list of approximate report locations/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(firstReport.title)).toBeInTheDocument();
  });
});
