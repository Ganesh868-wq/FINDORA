import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Calendar, Flag, MapPin, PowerOff, Sparkles } from 'lucide-react';
import type { ItemReport } from '@/types/report';
import type { MatchCandidate } from '@/types/match';
import type { RecoveryCase } from '@/types/verification';
import { useAuth } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServicesContext';
import { useToast } from '@/contexts/ToastContext';
import { toSafeUserError } from '@/utils/errors';
import { formatReadableDate } from '@/utils/date';
import { getStatusLabel } from '@/utils/reportStatus';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { MatchResultsPanel } from '@/components/matching/MatchResultsPanel';
import { VerificationModal } from '@/components/verification/VerificationModal';
import { ApproximateLocationMap } from '@/components/maps/ApproximateLocationMap';

export default function ReportDetailPage(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { mode, reports, matches, recovery } = useServices();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [report, setReport] = useState<ItemReport | null>(null);
  const [matchList, setMatchList] = useState<MatchCandidate[]>([]);
  const [counterparts, setCounterparts] = useState<Record<string, ItemReport>>({});
  const [casesByMatch, setCasesByMatch] = useState<Record<string, RecoveryCase>>({});
  const [loading, setLoading] = useState(true);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const [busyMatchId, setBusyMatchId] = useState<string | null>(null);
  const [activeMatchForClaim, setActiveMatchForClaim] = useState<MatchCandidate | null>(null);

  const loadMatches = useCallback(
    async (foundReport: ItemReport) => {
      if (!session) return;
      setMatchesLoading(true);
      setMatchesError(null);
      try {
        const candidateMatches = await matches.getMatchesForReport(foundReport.id, session.uid);
        setMatchList(candidateMatches);

        const cpMap: Record<string, ItemReport> = {};
        const caseMap: Record<string, RecoveryCase> = {};
        for (const m of candidateMatches) {
          const cpId = m.lostReportId === foundReport.id ? m.foundReportId : m.lostReportId;
          const cp = await reports.getReportById(cpId);
          if (cp) cpMap[cpId] = cp;
          const existingCase = await recovery.getCaseByMatchId(m.id, session.uid).catch(() => null);
          if (existingCase) caseMap[m.id] = existingCase;
        }
        setCounterparts(cpMap);
        setCasesByMatch(caseMap);
      } catch (err) {
        setMatchesError(toSafeUserError(err).userMessage);
      } finally {
        setMatchesLoading(false);
      }
    },
    [session, matches, reports, recovery],
  );

  const loadData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const found = await reports.getReportById(id);
      setReport(found);
      if (found) {
        await loadMatches(found);
      }
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setLoading(false);
    }
  }, [id, reports, loadMatches]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleDeactivate = async (): Promise<void> => {
    if (!session || !report) return;
    try {
      await reports.deactivateReport(session.uid, report.id);
      notify({ title: 'Report deactivated', tone: 'info' });
      await loadData();
    } catch (err) {
      notify({
        title: 'Action failed',
        description: toSafeUserError(err).userMessage,
        tone: 'error',
      });
    }
  };

  const handleFlag = async (): Promise<void> => {
    if (!session || !report) return;
    try {
      await reports.flagReportForSafety(session.uid, report.id, 'User requested safety review');
      notify({ title: 'Report flagged for Safety Desk review', tone: 'info' });
      await loadData();
    } catch (err) {
      notify({
        title: 'Action failed',
        description: toSafeUserError(err).userMessage,
        tone: 'error',
      });
    }
  };

  const handleDismissMatch = async (candidate: MatchCandidate): Promise<void> => {
    if (!session || !report) return;
    setBusyMatchId(candidate.id);
    try {
      const updated = await matches.updateMatchStatus(candidate.id, session.uid, 'dismissed');
      setMatchList((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      notify({ title: 'Match dismissed', tone: 'info' });
    } catch (err) {
      notify({
        title: 'Unable to dismiss match',
        description: toSafeUserError(err).userMessage,
        tone: 'error',
      });
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleMarkPotentiallyRecovered = async (candidate: MatchCandidate): Promise<void> => {
    if (!session || !report) return;
    setBusyMatchId(candidate.id);
    try {
      const updated = await matches.updateMatchStatus(candidate.id, session.uid, 'verified');
      setMatchList((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      notify({
        title: 'Marked as potentially recovered',
        description: 'Complete ownership verification or handover coordination to close the case.',
        tone: 'success',
      });
    } catch (err) {
      notify({
        title: 'Action failed',
        description: toSafeUserError(err).userMessage,
        tone: 'error',
      });
    } finally {
      setBusyMatchId(null);
    }
  };

  if (loading) {
    return (
      <p role="status" className="py-12 text-center text-sm text-slate-600">
        Loading report and AI analysis...
      </p>
    );
  }

  if (error) {
    return (
      <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
        {error}
      </div>
    );
  }

  if (!report) {
    return (
      <Card className="py-12 text-center">
        <h1 className="text-lg font-bold text-slate-900">Report not found</h1>
        <Link
          to="/browse"
          className="mt-3 inline-block text-sm font-semibold text-indigo-700 hover:underline"
        >
          Return to Browse Reports
        </Link>
      </Card>
    );
  }

  const isOwner = session?.uid === report.ownerUid;
  const isAuthorizedOwnerOrAdmin =
    isOwner || session?.role === 'admin' || session?.role === 'moderator';

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={report.kind === 'lost' ? 'amber' : 'emerald'}>
              {report.kind === 'lost' ? 'Lost Report' : 'Found Report'}
            </Badge>
            <Badge tone="indigo">{getStatusLabel(report.status)}</Badge>
            <Badge tone="neutral">{report.category.replace('_', ' ')}</Badge>
            {report.isDemoFixture ? <Badge tone="amber">Demo Sample</Badge> : null}
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">{report.title}</h1>
          <p className="text-xs text-slate-600">
            Posted by {report.ownerDisplayName} · {formatReadableDate(report.eventDate)}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {isOwner && report.status !== 'deactivated' && report.status !== 'recovered' ? (
            <Button variant="outline" size="sm" onClick={() => void handleDeactivate()}>
              <PowerOff className="h-4 w-4" aria-hidden="true" />
              Deactivate Report
            </Button>
          ) : null}
          {session && !isOwner ? (
            <Button variant="ghost" size="sm" onClick={() => void handleFlag()}>
              <Flag className="h-4 w-4" aria-hidden="true" />
              Flag for Safety
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="space-y-4 lg:col-span-2">
          {report.imageUrl ? (
            <img
              src={report.imageUrl}
              alt={report.imageAlt ?? `Photo of ${report.title}`}
              className="max-h-80 w-full rounded-xl border border-slate-200 bg-slate-50 object-contain"
            />
          ) : null}

          <div>
            <h2 className="text-base font-bold text-slate-900">Description &amp; Visible Clues</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">{report.description}</p>
          </div>

          <dl className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold text-slate-500">Primary Color</dt>
              <dd className="font-semibold text-slate-900">{report.primaryColor}</dd>
            </div>
            {report.brand ? (
              <div>
                <dt className="text-xs font-semibold text-slate-500">Brand</dt>
                <dd className="font-semibold text-slate-900">{report.brand}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-xs font-semibold text-slate-500">Approximate Location</dt>
              <dd className="flex items-center gap-1 font-semibold text-slate-900">
                <MapPin className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                {report.location.areaLabel}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-slate-500">Event Date</dt>
              <dd className="flex items-center gap-1 font-semibold text-slate-900">
                <Calendar className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                {formatReadableDate(report.eventDate)}
              </dd>
            </div>
          </dl>

          {report.distinctiveFeatures.length > 0 ? (
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                Reported Characteristics
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {report.distinctiveFeatures.map((feat) => (
                  <Badge key={feat} tone="neutral">
                    {feat}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}
        </Card>

        <div className="space-y-4">
          {report.aiAnalysis ? (
            <Card className="space-y-3 border-indigo-200 bg-indigo-50/40">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Sparkles className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                AI Structured Analysis
              </h2>
              <p className="text-xs text-slate-700">{report.aiAnalysis.publicSummary}</p>
              <p className="text-xs text-slate-600">
                <strong>Material/Shape:</strong> {report.aiAnalysis.shapeAndMaterial}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {report.aiAnalysis.visualTags.map((tag) => (
                  <Badge key={tag} tone="indigo">
                    {tag}
                  </Badge>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">{report.aiAnalysis.confidenceNote}</p>
            </Card>
          ) : null}

          <ApproximateLocationMap
            reports={[report]}
            selectedReportId={report.id}
            heightClassName="h-60 sm:h-64"
            showLiveLocationControls={false}
          />
        </div>
      </div>

      {!session ? (
        <Card className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-slate-700">
            Sign in as the report owner to view ranked AI matches and initiate ownership
            verification.
          </p>
          <Link to="/auth">
            <Button>Sign in to Continue</Button>
          </Link>
        </Card>
      ) : (
        <MatchResultsPanel
          sourceReport={report}
          matches={matchList}
          counterparts={counterparts}
          casesByMatch={casesByMatch}
          currentUid={session.uid}
          isAuthorizedOwnerOrAdmin={isAuthorizedOwnerOrAdmin}
          serviceMode={mode}
          loading={matchesLoading}
          error={matchesError}
          onRetry={() => void loadMatches(report)}
          onStartVerification={(candidate) => setActiveMatchForClaim(candidate)}
          onOpenRecoveryCase={(caseId) => void navigate(`/recovery/${caseId}`)}
          onDismissMatch={handleDismissMatch}
          onMarkPotentiallyRecovered={handleMarkPotentiallyRecovered}
          busyMatchId={busyMatchId}
        />
      )}

      <VerificationModal
        open={Boolean(activeMatchForClaim)}
        onOpenChange={(open) => {
          if (!open) setActiveMatchForClaim(null);
        }}
        match={activeMatchForClaim}
        onCompleted={(caseId) => {
          if (caseId) {
            void navigate(`/recovery/${caseId}`);
          } else {
            void loadData();
          }
        }}
      />
    </div>
  );
}
