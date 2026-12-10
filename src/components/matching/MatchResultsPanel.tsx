import type React from 'react';
import { useState } from 'react';
import { AlertTriangle, RefreshCw, SearchX, Sparkles } from 'lucide-react';
import type { MatchCandidate } from '@/types/match';
import type { ItemReport } from '@/types/report';
import type { RecoveryCase } from '@/types/verification';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ExplainableMatchCard } from './ExplainableMatchCard';

export interface MatchResultsPanelProps {
  sourceReport: ItemReport;
  matches: readonly MatchCandidate[];
  counterparts: Record<string, ItemReport>;
  casesByMatch: Record<string, RecoveryCase>;
  currentUid: string | null;
  isAuthorizedOwnerOrAdmin: boolean;
  serviceMode: 'firebase' | 'demo';
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onStartVerification: (match: MatchCandidate) => void;
  onOpenRecoveryCase: (caseId: string) => void;
  onDismissMatch: (match: MatchCandidate) => Promise<void>;
  onMarkPotentiallyRecovered: (match: MatchCandidate) => Promise<void>;
  busyMatchId?: string | null;
}

export function MatchResultsPanel({
  sourceReport,
  matches,
  counterparts,
  casesByMatch,
  currentUid,
  isAuthorizedOwnerOrAdmin,
  serviceMode,
  loading,
  error,
  onRetry,
  onStartVerification,
  onOpenRecoveryCase,
  onDismissMatch,
  onMarkPotentiallyRecovered,
  busyMatchId,
}: MatchResultsPanelProps): React.ReactElement {
  const [showDismissed, setShowDismissed] = useState(false);

  const activeMatches = matches.filter((m) => m.status !== 'dismissed');
  const dismissedMatches = matches.filter((m) => m.status === 'dismissed');
  const visibleMatches = showDismissed ? matches : activeMatches;

  return (
    <section aria-labelledby="matches-heading" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="matches-heading" className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Sparkles className="h-5 w-5 text-indigo-700" aria-hidden="true" />
            AI Match Results
          </h2>
          <p className="text-sm text-slate-600">
            {currentUid
              ? isAuthorizedOwnerOrAdmin
                ? 'Ranked candidates from FINDORA weighted matching pipeline. Scores reflect estimated similarity, not guaranteed probability.'
                : 'For privacy, full candidate match rankings are visible to the report owner and coordinators.'
              : 'Sign in as the report owner to inspect private candidate matches and initiate ownership verification.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={serviceMode === 'firebase' ? 'indigo' : 'amber'}>
            {serviceMode === 'firebase'
              ? 'Firebase + Server AI Mode'
              : 'Demo Mode · Deterministic Matching (Live Gemini API Off)'}
          </Badge>
          {dismissedMatches.length > 0 ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowDismissed((prev) => !prev)}
            >
              {showDismissed
                ? `Hide Dismissed (${dismissedMatches.length})`
                : `Show Dismissed (${dismissedMatches.length})`}
            </Button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <Card role="status" aria-live="polite" className="py-10 text-center text-sm text-slate-600">
          Analyzing report attributes and evaluating candidate matches...
        </Card>
      ) : error ? (
        <Card role="alert" className="space-y-3 border-rose-200 bg-rose-50 text-rose-950">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="h-5 w-5 text-rose-700" aria-hidden="true" />
            <span>Unable to load match candidates</span>
          </div>
          <p className="text-sm">{error}</p>
          <Button size="sm" variant="outline" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry Matching
          </Button>
        </Card>
      ) : !currentUid ? null : visibleMatches.length === 0 ? (
        <Card className="space-y-2 py-10 text-center">
          <SearchX className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
          <h3 className="text-base font-bold text-slate-900">No candidate matches found yet</h3>
          <p className="text-sm text-slate-600">
            {dismissedMatches.length > 0
              ? 'All candidate matches have been dismissed. Use "Show Dismissed" above to review them.'
              : 'We will notify you automatically in-app when a matching report is published.'}
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {visibleMatches.map((m) => {
            const cpId = m.lostReportId === sourceReport.id ? m.foundReportId : m.lostReportId;
            const existingCase = casesByMatch[m.id];
            const isParticipant =
              currentUid === m.lostOwnerUid || currentUid === m.foundOwnerUid;
            return (
              <ExplainableMatchCard
                key={m.id}
                match={m}
                sourceReport={sourceReport}
                counterpartReport={counterparts[cpId]}
                canClaim={currentUid === m.lostOwnerUid}
                canManageMatch={isParticipant || isAuthorizedOwnerOrAdmin}
                onStartVerification={onStartVerification}
                onDismissMatch={(cand) => void onDismissMatch(cand)}
                onMarkPotentiallyRecovered={(cand) => void onMarkPotentiallyRecovered(cand)}
                existingCaseId={existingCase?.id}
                onOpenRecoveryCase={onOpenRecoveryCase}
                busyMatchId={busyMatchId}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
