import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import type { HandoverOtpStatus, OtpDeliveryChannel, RecoveryCase } from '@/types/verification';
import { useAuth } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServicesContext';
import { useToast } from '@/contexts/ToastContext';
import { toSafeUserError } from '@/utils/errors';
import { formatDateTime } from '@/utils/date';
import { Badge, Card, type BadgeTone } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';

export interface HandoverOtpPanelProps {
  recoveryCase: RecoveryCase;
  onRefresh: () => Promise<void>;
}

const STATUS_META: Record<HandoverOtpStatus, { label: string; tone: BadgeTone }> = {
  handover_requested: { label: 'Handover Requested', tone: 'indigo' },
  otp_sent: { label: 'OTP Sent', tone: 'sky' },
  verification_pending: { label: 'Verification Pending', tone: 'amber' },
  handover_completed: { label: 'Handover Completed', tone: 'emerald' },
  verification_failed: { label: 'Verification Failed', tone: 'rose' },
  request_expired: { label: 'Request Expired', tone: 'rose' },
};

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function HandoverOtpPanel({
  recoveryCase,
  onRefresh,
}: HandoverOtpPanelProps): React.ReactElement {
  const { session } = useAuth();
  const { recovery } = useServices();
  const { notify } = useToast();

  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [channel, setChannel] = useState<OtpDeliveryChannel>('email');
  const [initiating, setInitiating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const otpSummary = recoveryCase.handoverOtp;
  const isFinder = session?.uid === recoveryCase.finderUid;
  const isOwner = session?.uid === recoveryCase.claimantUid;
  const verificationApproved =
    recoveryCase.status === 'verification_approved' || recoveryCase.status === 'handover_scheduled';

  useEffect(() => {
    if (!otpSummary || otpSummary.status === 'handover_completed') {
      return;
    }
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpSummary]);

  const expiresRemainingMs = otpSummary ? Date.parse(otpSummary.expiresAt) - nowMs : 0;
  const resendRemainingMs = otpSummary ? Date.parse(otpSummary.resendAvailableAt) - nowMs : 0;
  const isExpired = Boolean(
    otpSummary &&
    otpSummary.status !== 'handover_completed' &&
    (otpSummary.status === 'request_expired' || expiresRemainingMs <= 0),
  );
  const maxAttemptsExceeded = Boolean(
    otpSummary &&
    (otpSummary.status === 'verification_failed' ||
      otpSummary.attemptsUsed >= otpSummary.maxAttempts),
  );

  const effectiveStatus: HandoverOtpStatus = !otpSummary
    ? 'handover_requested'
    : isExpired && otpSummary.status !== 'handover_completed'
      ? 'request_expired'
      : otpSummary.status;
  const statusMeta = STATUS_META[effectiveStatus];

  const handleDigitChange = (index: number, rawValue: string): void => {
    const cleaned = rawValue.replace(/\D/g, '');
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (cleaned.length > 1) {
      const next = [...digits];
      for (let i = 0; i < 6 - index && i < cleaned.length; i += 1) {
        next[index + i] = cleaned[i] ?? '';
      }
      setDigits(next);
      const focusIdx = Math.min(5, index + cleaned.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>): void => {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    event.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i] ?? '';
    }
    setDigits(next);
    inputRefs.current[Math.min(5, pasted.length)]?.focus();
  };

  const handleInitiateOrResend = async (): Promise<void> => {
    if (!session) return;
    setInitiating(true);
    setErrorMessage(null);
    try {
      await recovery.initiateHandoverOtp(recoveryCase.id, session.uid, channel);
      setDigits(['', '', '', '', '', '']);
      setNowMs(Date.now());
      notify({
        title: 'Handover OTP sent to item owner',
        description: 'Ask the owner for the 6-digit code in person during handover.',
        tone: 'success',
      });
      await onRefresh();
    } catch (err) {
      setErrorMessage(toSafeUserError(err).userMessage);
    } finally {
      setInitiating(false);
    }
  };

  const handleVerifyOtp = async (e: React.SyntheticEvent): Promise<void> => {
    e.preventDefault();
    if (!session) return;
    const code = digits.join('');
    if (!/^\d{6}$/.test(code)) {
      setErrorMessage('Enter all 6 numeric digits from the item owner.');
      return;
    }

    setVerifying(true);
    setErrorMessage(null);
    try {
      await recovery.verifyHandoverOtp(recoveryCase.id, session.uid, code);
      notify({
        title: 'OTP verified — Handover Completed!',
        description: 'Recovery status updated and completion timestamp recorded.',
        tone: 'success',
      });
      await onRefresh();
    } catch (err) {
      setErrorMessage(toSafeUserError(err).userMessage);
      await onRefresh().catch(() => undefined);
    } finally {
      setVerifying(false);
    }
  };

  const otpCode = digits.join('');
  const resendCooldownSec = Math.max(0, Math.ceil(resendRemainingMs / 1000));

  return (
    <Card className="space-y-4 border-indigo-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <KeyRound className="h-5 w-5 text-indigo-700" aria-hidden="true" />
            Secure OTP-Based Safe Handover
          </h2>
          <p className="text-xs text-slate-600">
            Single-use 6-digit confirmation sent privately to the owner (expires in 5 minutes, max 5
            attempts).
          </p>
        </div>

        <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
      </div>

      {recoveryCase.status === 'recovered' || effectiveStatus === 'handover_completed' ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"
        >
          <p className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            Handover Completed — Item Recovered
          </p>
          {(recoveryCase.handoverCompletedAt ?? otpSummary?.completedAt) ? (
            <p className="mt-1 text-xs text-emerald-900">
              Recorded completion timestamp:{' '}
              {formatDateTime(recoveryCase.handoverCompletedAt ?? otpSummary?.completedAt ?? '')}
            </p>
          ) : null}
        </div>
      ) : !verificationApproved ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          Ownership verification must be approved before initiating an OTP-protected handover.
        </p>
      ) : (
        <div className="space-y-4">
          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-900"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          {otpSummary ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-indigo-700" aria-hidden="true" />
                {isExpired ? (
                  <strong className="text-rose-700">
                    Request Expired (5-minute limit reached)
                  </strong>
                ) : (
                  <span>
                    OTP expires in{' '}
                    <strong className="font-mono text-slate-900">
                      {formatCountdown(expiresRemainingMs)}
                    </strong>
                  </span>
                )}
              </span>
              <span>
                Attempts: <strong>{otpSummary.attemptsUsed}</strong>/{otpSummary.maxAttempts} · Sent
                via <strong>{otpSummary.channel === 'sms' ? 'SMS' : 'Email'}</strong> (
                {otpSummary.maskedRecipient})
              </span>
            </div>
          ) : null}

          {isOwner ? (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950">
              <p className="flex items-center gap-1.5 font-bold">
                <ShieldCheck className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                Owner Handover Instructions
              </p>
              <p className="mt-1">
                {otpSummary
                  ? `A 6-digit handover OTP was sent to ${otpSummary.maskedRecipient}. Inspect your item in person at the staffed handover venue, then share the code with the finder so they can complete recovery.`
                  : 'When you meet the finder at the public handover venue, ask them to click "Initiate Handover & Send OTP". You will receive the 6-digit code privately.'}
              </p>
            </div>
          ) : null}

          {isFinder ? (
            <div className="space-y-4">
              {!otpSummary ? (
                <div className="flex flex-wrap items-center gap-3">
                  <label htmlFor="otp-channel" className="text-xs font-semibold text-slate-700">
                    Delivery Method:
                  </label>
                  <select
                    id="otp-channel"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as OtpDeliveryChannel)}
                    className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900"
                  >
                    <option value="email">Owner Email OTP (Default)</option>
                    <option value="sms">Owner SMS OTP (If Configured)</option>
                  </select>
                  <Button
                    type="button"
                    loading={initiating}
                    onClick={() => void handleInitiateOrResend()}
                  >
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    Initiate Handover &amp; Send OTP
                  </Button>
                </div>
              ) : (
                <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-4">
                  {isExpired ? (
                    <p role="alert" className="text-xs font-semibold text-rose-700">
                      This OTP has expired. Click Resend OTP to issue a fresh 6-digit code.
                    </p>
                  ) : null}
                  {maxAttemptsExceeded ? (
                    <p role="alert" className="text-xs font-semibold text-rose-700">
                      Maximum incorrect attempts exceeded. Request a new OTP to continue.
                    </p>
                  ) : null}

                  <div>
                    <p id="otp-digits-label" className="mb-2 text-xs font-bold text-slate-800">
                      Enter 6-Digit OTP Provided by the Owner in Person
                    </p>
                    <div
                      role="group"
                      aria-labelledby="otp-digits-label"
                      className="flex flex-wrap items-center gap-2"
                    >
                      {digits.map((digit, idx) => (
                        <input
                          key={idx}
                          ref={(el) => {
                            inputRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                          maxLength={1}
                          value={digit}
                          disabled={isExpired || maxAttemptsExceeded || verifying}
                          aria-label={`OTP digit ${idx + 1} of 6`}
                          onChange={(e) => handleDigitChange(idx, e.target.value)}
                          onKeyDown={(e) => handleKeyDown(idx, e)}
                          onPaste={handlePaste}
                          className="h-12 w-11 rounded-xl border border-slate-300 bg-white text-center font-mono text-lg font-bold text-slate-950 focus:border-indigo-600 focus:outline-none disabled:bg-slate-100 sm:w-12"
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="submit"
                      variant="secondary"
                      loading={verifying}
                      disabled={otpCode.length !== 6 || isExpired || maxAttemptsExceeded}
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      Verify OTP
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      loading={initiating}
                      disabled={resendCooldownSec > 0}
                      onClick={() => void handleInitiateOrResend()}
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      {resendCooldownSec > 0 ? `Resend OTP (${resendCooldownSec}s)` : 'Resend OTP'}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
