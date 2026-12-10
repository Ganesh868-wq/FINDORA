import type React from 'react';
import { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  MessageSquare,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { OwnershipVerification, RecoveryCase, RecoveryMessage } from '@/types/verification';
import { useAuth } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServicesContext';
import { useToast } from '@/contexts/ToastContext';
import { toSafeUserError } from '@/utils/errors';
import { formatDateTime } from '@/utils/date';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { FormField, Input, Textarea } from '@/components/ui/FormControls';
import { HandoverOtpPanel } from './HandoverOtpPanel';

export interface RecoveryWorkspaceProps {
  recoveryCase: RecoveryCase;
  verification: OwnershipVerification | null;
  messages: RecoveryMessage[];
  onRefresh: () => Promise<void>;
}

export function RecoveryWorkspace({
  recoveryCase,
  verification,
  messages,
  onRefresh,
}: RecoveryWorkspaceProps): React.ReactElement {
  const { session } = useAuth();
  const { verifications, recovery } = useServices();
  const { notify } = useToast();

  const [reviewNote, setReviewNote] = useState('');
  const [messageBody, setMessageBody] = useState('');
  const [venueName, setVenueName] = useState(
    recoveryCase.handoverPlan?.venueName ?? 'Main Library Security Desk',
  );
  const [publicAreaDescription, setPublicAreaDescription] = useState(
    recoveryCase.handoverPlan?.publicAreaDescription ?? 'Front lobby staffed lost & found counter',
  );
  const [scheduledAt, setScheduledAt] = useState(
    recoveryCase.handoverPlan?.scheduledAt ?? '2026-12-12T14:00',
  );
  const [safetyChecklistConfirmed, setSafetyChecklistConfirmed] = useState(
    recoveryCase.handoverPlan?.safetyChecklistConfirmed ?? false,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isFinderOrAdmin =
    session?.uid === recoveryCase.finderUid ||
    session?.role === 'admin' ||
    session?.role === 'moderator';

  const handleReview = async (
    decision: 'approved' | 'needs_more_info' | 'rejected',
  ): Promise<void> => {
    if (!session || !verification) return;
    setBusy(true);
    setError(null);
    try {
      await verifications.reviewVerification(session.uid, verification.id, decision, reviewNote);
      notify({
        title: `Verification ${decision}`,
        tone: decision === 'approved' ? 'success' : 'info',
      });
      await onRefresh();
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setBusy(false);
    }
  };

  const handleSendMessage = async (e: React.SyntheticEvent): Promise<void> => {
    e.preventDefault();
    if (!session || !messageBody.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await recovery.sendMessage(recoveryCase.id, session.uid, session.displayName, messageBody);
      setMessageBody('');
      await onRefresh();
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setBusy(false);
    }
  };

  const handleScheduleHandover = async (e: React.SyntheticEvent): Promise<void> => {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await recovery.scheduleHandover(recoveryCase.id, session.uid, {
        venueName,
        publicAreaDescription,
        scheduledAt,
        safetyChecklistConfirmed,
      });
      notify({ title: 'Safe handover plan saved', tone: 'success' });
      await onRefresh();
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setBusy(false);
    }
  };

  const handleMarkRecovered = async (): Promise<void> => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await recovery.markRecovered(recoveryCase.id, session.uid);
      notify({
        title: 'Item marked recovered!',
        description: 'Both lost and found reports are now closed as recovered.',
        tone: 'success',
      });
      await onRefresh();
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
        >
          {error}
        </div>
      ) : null}

      {verification ? (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <ShieldCheck className="h-5 w-5 text-indigo-700" aria-hidden="true" />
              Ownership Verification Review
            </h2>
            <Badge
              tone={
                verification.status === 'approved'
                  ? 'emerald'
                  : verification.status === 'rejected'
                    ? 'rose'
                    : 'amber'
              }
            >
              Status: {verification.status.replace('_', ' ')}
            </Badge>
          </div>

          <div className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
            {verification.answers.map((ans) => (
              <div
                key={ans.questionId}
                className="border-b border-slate-200 pb-2 last:border-none last:pb-0"
              >
                <p className="text-xs font-semibold text-slate-600">{ans.question}</p>
                <p className="mt-0.5 font-medium text-slate-900">{ans.answer}</p>
              </div>
            ))}
            {verification.additionalProofNote ? (
              <div>
                <p className="text-xs font-semibold text-slate-600">Additional Proof Note</p>
                <p className="mt-0.5 text-slate-900">{verification.additionalProofNote}</p>
              </div>
            ) : null}
          </div>

          {verification.safetyFlags.length > 0 ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                aria-hidden="true"
              />
              <span>{verification.safetyFlags.join(' ')}</span>
            </div>
          ) : null}

          {isFinderOrAdmin && verification.status === 'pending_review' ? (
            <div className="space-y-3 border-t border-slate-200 pt-3">
              <FormField id="reviewer-note" label="Reviewer Note">
                {(aria) => (
                  <Textarea
                    {...aria}
                    rows={2}
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder="Confirm whether the answers match the item..."
                  />
                )}
              </FormField>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  loading={busy}
                  onClick={() => void handleReview('approved')}
                >
                  Approve Ownership
                </Button>
                <Button
                  variant="outline"
                  loading={busy}
                  onClick={() => void handleReview('needs_more_info')}
                >
                  Request More Info
                </Button>
                <Button
                  variant="danger"
                  loading={busy}
                  onClick={() => void handleReview('rejected')}
                >
                  Reject Claim
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      <HandoverOtpPanel recoveryCase={recoveryCase} onRefresh={onRefresh} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <MessageSquare className="h-5 w-5 text-indigo-700" aria-hidden="true" />
            Protected Recovery Chat
          </h2>

          <div
            aria-label="Recovery conversation messages"
            className="max-h-72 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3"
          >
            {messages.length === 0 ? (
              <p className="text-xs text-slate-600">
                No messages yet. Keep communication inside FINDORA and never share private financial
                information.
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl p-3 text-sm ${
                    m.senderUid === session?.uid
                      ? 'ml-6 bg-indigo-700 text-white'
                      : 'mr-6 border border-slate-200 bg-white text-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] opacity-80">
                    <span className="font-semibold">{m.senderLabel}</span>
                    <span>{formatDateTime(m.createdAt)}</span>
                  </div>
                  <p className="mt-1">{m.body}</p>
                  {m.safetyWarning ? (
                    <p className="mt-2 rounded bg-amber-100 p-2 text-xs font-medium text-amber-950">
                      {m.safetyWarning}
                    </p>
                  ) : null}
                </div>
              ))
            )}
          </div>

          <form onSubmit={(e) => void handleSendMessage(e)} className="flex gap-2">
            <label htmlFor="recovery-chat-input" className="sr-only">
              Message to recovery participant
            </label>
            <Input
              id="recovery-chat-input"
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              placeholder="Coordinate a safe public desk pickup..."
            />
            <Button type="submit" loading={busy} aria-label="Send message">
              <Send className="h-4 w-4" aria-hidden="true" />
              Send
            </Button>
          </form>
        </Card>

        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <CalendarClock className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            Safe Handover &amp; Completion
          </h2>

          {recoveryCase.status === 'recovered' ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
              <p className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                Case Closed — Item Recovered!
              </p>
              <p className="mt-1 text-xs">
                Both the lost and found reports have been marked recovered.
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => void handleScheduleHandover(e)} className="space-y-3">
              <FormField id="handover-venue" label="Public Handover Venue" required>
                {(aria) => (
                  <Input
                    {...aria}
                    value={venueName}
                    onChange={(e) => setVenueName(e.target.value)}
                  />
                )}
              </FormField>

              <FormField id="handover-area" label="Staffed / Public Desk Details" required>
                {(aria) => (
                  <Input
                    {...aria}
                    value={publicAreaDescription}
                    onChange={(e) => setPublicAreaDescription(e.target.value)}
                  />
                )}
              </FormField>

              <FormField id="handover-time" label="Proposed Date & Time" required>
                {(aria) => (
                  <Input
                    {...aria}
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                  />
                )}
              </FormField>

              <label className="flex items-start gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={safetyChecklistConfirmed}
                  onChange={(e) => setSafetyChecklistConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-700"
                />
                <span>
                  I confirm this handover will happen in a staffed, well-lit public venue (never a
                  private residence).
                </span>
              </label>

              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  type="submit"
                  variant="outline"
                  loading={busy}
                  disabled={
                    recoveryCase.status !== 'verification_approved' &&
                    recoveryCase.status !== 'handover_scheduled'
                  }
                >
                  Save Handover Plan
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  loading={busy}
                  disabled={
                    recoveryCase.status !== 'verification_approved' &&
                    recoveryCase.status !== 'handover_scheduled'
                  }
                  onClick={() => void handleMarkRecovered()}
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Mark Item Recovered
                </Button>
              </div>
            </form>
          )}

          <div className="border-t border-slate-200 pt-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Case Timeline
            </h3>
            <ol className="mt-2 space-y-2 text-xs text-slate-700">
              {recoveryCase.timeline.map((event) => (
                <li key={event.id} className="rounded-lg bg-slate-50 p-2">
                  <span className="font-bold text-slate-900">{event.action}</span> ·{' '}
                  <span>{event.actorRole}</span>
                  <p className="text-slate-600">{event.detail}</p>
                </li>
              ))}
            </ol>
          </div>
        </Card>
      </div>
    </div>
  );
}
