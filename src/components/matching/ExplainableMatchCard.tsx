import type React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Image as ImageIcon,
  Info,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MatchCandidate } from '@/types/match';
import type { ItemReport } from '@/types/report';
import { formatReadableDate } from '@/utils/date';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ScoreBar } from '@/components/ui/ScoreBar';
import { AgentPipelinePanel } from './AgentPipelinePanel';

export interface ExplainableMatchCardProps {
  match: MatchCandidate;
  sourceReport?: ItemReport | undefined;
  counterpartReport?: ItemReport | undefined;
  canClaim: boolean;
  canManageMatch: boolean;
  onStartVerification?: ((match: MatchCandidate) => void) | undefined;
  onDismissMatch?: ((match: MatchCandidate) => void) | undefined;
  onMarkPotentiallyRecovered?: ((match: MatchCandidate) => void) | undefined;
  existingCaseId?: string | undefined;
  onOpenRecoveryCase?: ((caseId: string) => void) | undefined;
  busyMatchId?: string | null | undefined;
}

export function ExplainableMatchCard({
  match,
  sourceReport,
  counterpartReport,
  canClaim,
  canManageMatch,
  onStartVerification,
  onDismissMatch,
  onMarkPotentiallyRecovered,
  existingCaseId,
  onOpenRecoveryCase,
  busyMatchId,
}: ExplainableMatchCardProps): React.ReactElement {
  const scoreTone =
    match.confidenceBand === 'high'
      ? 'emerald'
      : match.confidenceBand === 'medium'
        ? 'indigo'
        : 'amber';

  const lostSide =
    sourceReport?.kind === 'lost'
      ? sourceReport
      : counterpartReport?.kind === 'lost'
        ? counterpartReport
        : undefined;
  const foundSide =
    sourceReport?.kind === 'found'
      ? sourceReport
      : counterpartReport?.kind === 'found'
        ? counterpartReport
        : undefined;

  const isBusy = busyMatchId === match.id;
  const isDismissed = match.status === 'dismissed';

  return (
    <Card
      className={`space-y-4 border-slate-200 ${isDismissed ? 'opacity-70 bg-slate-50' : ''}`}
      data-testid={`match-card-${match.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={scoreTone}>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Estimated Similarity: {match.heuristicScore}/100
            </Badge>
            <Badge tone={scoreTone}>{match.confidenceLabel}</Badge>
            <Badge tone="neutral">~{match.distanceKm} km apart</Badge>
            <Badge tone="neutral">{match.dateDeltaDays} day(s) apart</Badge>
            {counterpartReport?.isDemoFixture ? <Badge tone="amber">Demo Sample</Badge> : null}
            {match.status === 'verified' ? (
              <Badge tone="emerald">Marked Potentially Recovered</Badge>
            ) : null}
            {isDismissed ? <Badge tone="neutral">Dismissed</Badge> : null}
          </div>

          <h3 className="mt-2 text-base font-bold text-slate-900">
            {counterpartReport
              ? counterpartReport.title
              : `Candidate Report (${match.foundReportId})`}
          </h3>
          {counterpartReport ? (
            <p className="mt-1 text-sm text-slate-700">{counterpartReport.description}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          {counterpartReport ? (
            <Link to={`/reports/${counterpartReport.id}`}>
              <Button size="sm" variant="outline">
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                View Report
              </Button>
            </Link>
          ) : null}

          {existingCaseId && onOpenRecoveryCase ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onOpenRecoveryCase(existingCaseId)}
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              Contact / Recovery Chat
            </Button>
          ) : canClaim && onStartVerification && !isDismissed ? (
            <Button size="sm" onClick={() => onStartVerification(match)}>
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Verify &amp; Contact
            </Button>
          ) : null}

          {canManageMatch &&
          !isDismissed &&
          match.status !== 'verified' &&
          onMarkPotentiallyRecovered ? (
            <Button
              size="sm"
              variant="secondary"
              loading={isBusy}
              onClick={() => onMarkPotentiallyRecovered(match)}
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Mark Potentially Recovered
            </Button>
          ) : null}

          {canManageMatch && !isDismissed && onDismissMatch ? (
            <Button
              size="sm"
              variant="ghost"
              loading={isBusy}
              onClick={() => onDismissMatch(match)}
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              Dismiss
            </Button>
          ) : null}
        </div>
      </div>

      <ScoreBar
        label="Estimated Similarity Score (not guaranteed probability or proof of ownership)"
        value={match.heuristicScore}
        tone={scoreTone}
      />

      {lostSide && foundSide ? (
        <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs sm:grid-cols-2">
          <div>
            <p className="font-bold uppercase tracking-wide text-amber-900">Lost Item</p>
            <p className="mt-1 font-semibold text-slate-900">{lostSide.title}</p>
            <p className="text-slate-600">
              {lostSide.category.replace('_', ' ')} · {lostSide.primaryColor}
              {lostSide.brand ? ` · ${lostSide.brand}` : ''}
            </p>
            <p className="text-slate-600">
              {formatReadableDate(lostSide.eventDate)} · {lostSide.location.areaLabel}
            </p>
          </div>
          <div className="border-t border-slate-200 pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
            <p className="font-bold uppercase tracking-wide text-emerald-900">Found Item</p>
            <p className="mt-1 font-semibold text-slate-900">{foundSide.title}</p>
            <p className="text-slate-600">
              {foundSide.category.replace('_', ' ')} · {foundSide.primaryColor}
              {foundSide.brand ? ` · ${foundSide.brand}` : ''}
            </p>
            <p className="text-slate-600">
              {formatReadableDate(foundSide.eventDate)} · {foundSide.location.areaLabel}
            </p>
          </div>
        </div>
      ) : null}

      <p className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700" aria-hidden="true" />
        <span>
          <strong>Similarity explanation:</strong> {match.explanation}{' '}
          <span className="italic text-slate-600">{match.heuristicDisclaimer}</span>
        </span>
      </p>

      {match.approximateVisualNote ? (
        <p className="flex items-start gap-2 rounded-lg border border-indigo-100 bg-indigo-50/50 px-3 py-2 text-[11px] text-indigo-950">
          <ImageIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-700" aria-hidden="true" />
          <span>{match.approximateVisualNote}</span>
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-900">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Matching Attributes ({match.supportingEvidence.length})
          </h4>
          <ul className="mt-2 space-y-1.5 text-xs text-emerald-950">
            {match.supportingEvidence.map((item, idx) => (
              <li key={`${item.kind}_${idx}`}>
                <strong className="font-semibold">{item.label}:</strong> {item.detail}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-900">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            Conflicting Attributes ({match.contradictions.length})
          </h4>
          {match.contradictions.length > 0 ? (
            <ul className="mt-2 space-y-1.5 text-xs text-amber-950">
              {match.contradictions.map((c, idx) => (
                <li key={`${c.field}_${idx}`}>
                  <strong className="font-semibold">{c.field}:</strong> {c.detail}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-amber-900">
              No direct attribute contradictions detected.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-800">
            <HelpCircle className="h-4 w-4" aria-hidden="true" />
            Missing Attributes ({match.missingAttributes.length})
          </h4>
          {match.missingAttributes.length > 0 ? (
            <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
              {match.missingAttributes.map((m, idx) => (
                <li key={idx}>{m}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-slate-600">All core matching attributes present.</p>
          )}
        </div>
      </div>

      <AgentPipelinePanel traces={match.agentTraces} />
    </Card>
  );
}
