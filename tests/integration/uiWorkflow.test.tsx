import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/App';
import { createDemoServices } from '@/services/demo/demoServices';

describe('FINDORA UI Integration States & Accessibility', () => {
  it('renders home page, navigates to browse, and handles empty filter state cleanly', async () => {
    const user = userEvent.setup();
    const services = createDemoServices({ persist: false });
    window.history.pushState({}, '', '/');

    render(<App services={services} />);

    expect(
      await screen.findByRole('heading', { name: /Lost Something\? Let AI Bring It Back\./i }),
    ).toBeInTheDocument();

    const browseLinks = screen.getAllByRole('link', { name: /Browse Reports/i });
    const firstLink = browseLinks[0];
    if (!firstLink) throw new Error('Expected Browse Reports link');
    await user.click(firstLink);

    expect(
      await screen.findByRole(
        'heading',
        { name: /Browse Lost & Found Reports/i },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();

    const searchBox = await screen.findByLabelText(/Search reports/i);
    await user.type(searchBox, 'xyznonexistentitem999');

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /No reports match your filters/i }),
      ).toBeInTheDocument();
    });
  });

  it('redirects unauthenticated users from protected report route to sign-in', async () => {
    const services = createDemoServices({ persist: false });
    window.history.pushState({}, '', '/report/lost');

    render(<App services={services} />);

    expect(await screen.findByRole('heading', { name: /Sign in to FINDORA/i })).toBeInTheDocument();
  });
});
