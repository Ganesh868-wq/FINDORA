import type React from 'react';
import { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import type { MatchCandidate } from '@/types/match';
import type { VerificationQuestionItem } from '@/types/verification';
import { useAuth } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServicesContext';
import { useToast } from '@/contexts/ToastContext';
import { toSafeUserError } from '@/utils/errors';
import { AccessibleDialog } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { FormField, Input, Textarea } from '@/components/ui/FormControls';

export interface VerificationModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  match: MatchCandidate | null;
  onCompleted: (caseId?: string) => void;
}

export function VerificationModal({
  open,
  onOpenChange,
  match,
  onCompleted,
}: VerificationModalProps): React.ReactElement {
  const { session } = useAuth();
  const { reports, verifications, recovery } = useServices();
  const { notify } = useToast();

  const [questions, setQuestions] = useState<VerificationQuestionItem[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [additionalProofNote, setAdditionalProofNote] = useState('');
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !match) return;
    let active = true;
    setLoadingQuestions(true);
    setError(null);
    void reports
      .getPrivateQuestions(match.foundReportId)
      .then((qs) => {
        if (!active) return;
        setQuestions(qs);
        const init: Record<string, string> = {};
        for (const q of qs) init[q.id] = '';
        setAnswers(init);
      })
      .catch((err: unknown) => {
        if (active) setError(toSafeUserError(err).userMessage);
      })
      .finally(() => {
        if (active) setLoadingQuestions(false);
      });
    return () => {
      active = false;
    };
  }, [open, match, reports]);

  const handleSubmit = async (e: React.SyntheticEvent): Promise<void> => {
    e.preventDefault();
    if (!session || !match) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = questions.map((q) => ({
        questionId: q.id,
        question: q.question,
        answer: answers[q.id] ?? '',
      }));
      await verifications.submitVerification(session.uid, match.id, payload, additionalProofNote);
      const createdCase = await recovery.getCaseByMatchId(match.id, session.uid);
      notify({
        title: 'Ownership verification submitted',
        description: 'The finder or coordinator will review your private answers.',
        tone: 'success',
      });
      onOpenChange(false);
      onCompleted(createdCase?.id);
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AccessibleDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Private Ownership Verification"
      description="Answer the finder's hidden verification prompts. Your answers are shared privately only with the finder/coordinator for review."
    >
      {error ? (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"
        >
          {error}
        </div>
      ) : null}

      {loadingQuestions ? (
        <p role="status" className="py-6 text-sm text-slate-600">
          Loading private verification questions...
        </p>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="flex items-center gap-2 rounded-lg bg-indigo-50 p-3 text-xs text-indigo-950">
            <Lock className="h-4 w-4 shrink-0 text-indigo-700" aria-hidden="true" />
            <span>
              Expected answers are never exposed. Heuristic image similarity never replaces
              ownership verification.
            </span>
          </div>

          {questions.map((q) => (
            <FormField key={q.id} id={`verify-${q.id}`} label={q.question} required>
              {(aria) => (
                <Input
                  {...aria}
                  value={answers[q.id] ?? ''}
                  onChange={(e) =>
                    setAnswers((prev) => ({
                      ...prev,
                      [q.id]: e.target.value,
                    }))
                  }
                  placeholder="Enter your private answer"
                />
              )}
            </FormField>
          ))}

          <FormField
            id="verify-proof-note"
            label="Additional Ownership Context (Optional)"
            hint="Mention purchase location, receipt date, or non-public scuffs."
          >
            {(aria) => (
              <Textarea
                {...aria}
                rows={3}
                value={additionalProofNote}
                onChange={(e) => setAdditionalProofNote(e.target.value)}
                placeholder="Any extra proof details..."
              />
            )}
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Submit Verification
            </Button>
          </div>
        </form>
      )}
    </AccessibleDialog>
  );
}
