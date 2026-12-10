import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { MatchResultsPanel } from '@/components/matching/MatchResultsPanel';
import { runStagedMatchingPipeline } from '@/services/matching/matchingEngine';
import { SEED_REPORTS } from '@/services/demo/seedData';

describe('MatchResultsPanel UI States & Actions', () => {
  const lostReport = SEED_REPORTS[0];
  const foundReport = SEED_REPORTS[1];
  if (!lostReport || !foundReport) throw new Error('Expected seed reports');

  const sampleMatches = runStagedMatchingPipeline(lostReport, [foundReport], {
    executionMode: 'demo_simulation',
  });

  it('renders loading, empty, and error + retry states cleanly', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    const { rerender } = render(
      <MemoryRouter>
        <MatchResultsPanel
          sourceReport={lostReport}
          matches={[]}
          counterparts={{}}
          casesByMatch={{}}
          currentUid="user_maya"
          isAuthorizedOwnerOrAdmin
          serviceMode="demo"
          loading
          error={null}
          onRetry={onRetry}
          onStartVerification={vi.fn()}
          onOpenRecoveryCase={vi.fn()}
          onDismissMatch={vi.fn(async () => undefined)}
          onMarkPotentiallyRecovered={vi.fn(async () => undefined)}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Analyzing report attributes/i)).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <MatchResultsPanel
          sourceReport={lostReport}
          matches={[]}
          counterparts={{}}
          casesByMatch={{}}
          currentUid="user_maya"
          isAuthorizedOwnerOrAdmin
          serviceMode="demo"
          loading={false}
          error="Network timeout while contacting matching service."
          onRetry={onRetry}
          onStartVerification={vi.fn()}
          onOpenRecoveryCase={vi.fn()}
          onDismissMatch={vi.fn(async () => undefined)}
          onMarkPotentiallyRecovered={vi.fn(async () => undefined)}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Unable to load match candidates/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Retry Matching/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <MatchResultsPanel
          sourceReport={lostReport}
          matches={[]}
          counterparts={{}}
          casesByMatch={{}}
          currentUid="user_maya"
          isAuthorizedOwnerOrAdmin
          serviceMode="demo"
          loading={false}
          error={null}
          onRetry={onRetry}
          onStartVerification={vi.fn()}
          onOpenRecoveryCase={vi.fn()}
          onDismissMatch={vi.fn(async () => undefined)}
          onMarkPotentiallyRecovered={vi.fn(async () => undefined)}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/No candidate matches found yet/i)).toBeInTheDocument();
  });

  it('renders ranked match card, confidence label, comparison, and action callbacks', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn(async () => undefined);
    const onMarkRecovered = vi.fn(async () => undefined);

    render(
      <MemoryRouter>
        <MatchResultsPanel
          sourceReport={lostReport}
          matches={sampleMatches}
          counterparts={{ [foundReport.id]: foundReport }}
          casesByMatch={{}}
          currentUid="user_maya"
          isAuthorizedOwnerOrAdmin
          serviceMode="demo"
          loading={false}
          error={null}
          onRetry={vi.fn()}
          onStartVerification={vi.fn()}
          onOpenRecoveryCase={vi.fn()}
          onDismissMatch={onDismiss}
          onMarkPotentiallyRecovered={onMarkRecovered}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Estimated Similarity:/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Matching Attributes/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Conflicting Attributes/i })).toBeInTheDocument();
    expect(screen.getByText(/Demo Mode · Deterministic Matching/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Mark Potentially Recovered/i }));
    expect(onMarkRecovered).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Dismiss/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
