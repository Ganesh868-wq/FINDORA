import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider } from '@/contexts/ServicesContext';
import { AuthProvider } from '@/contexts/AuthContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { HandoverOtpPanel } from '@/components/recovery/HandoverOtpPanel';
import { createDemoServices, DEMO_PASSWORD } from '@/services/demo/demoServices';

describe('HandoverOtpPanel UI & Interactions', () => {
  it('supports initiating OTP, 6-digit paste, invalid OTP error, resend cooldown, and completion', async () => {
    const user = userEvent.setup();
    const services = createDemoServices({ persist: false });

    const maya = await services.auth.loginWithEmail('maya.student@findora.demo', DEMO_PASSWORD);
    const alex = await services.auth.loginWithEmail('alex.finder@findora.demo', DEMO_PASSWORD);
    const questions = await services.reports.getPrivateQuestions('rep_found_headphones');
    const ver = await services.verifications.submitVerification(
      maya.uid,
      'match_rep_lost_headphones_rep_found_headphones',
      [
        {
          questionId: questions[0]?.id ?? 'q1',
          question: questions[0]?.question ?? 'Q',
          answer: 'mountain sticker',
        },
      ],
      '',
    );
    await services.verifications.reviewVerification(alex.uid, ver.id, 'approved', 'OK');

    let currentCase = await services.recovery.getCaseByMatchId(
      'match_rep_lost_headphones_rep_found_headphones',
      alex.uid,
    );
    if (!currentCase) throw new Error('Expected case');
    const caseId = currentCase.id;

    const refreshSpy = vi.fn(async () => {
      const next = await services.recovery.getCaseById(caseId, alex.uid);
      if (next) currentCase = next;
    });

    const { rerender } = render(
      <MemoryRouter>
        <ServicesProvider services={services}>
          <AuthProvider>
            <ToastProvider>
              <HandoverOtpPanel recoveryCase={currentCase} onRefresh={refreshSpy} />
            </ToastProvider>
          </AuthProvider>
        </ServicesProvider>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: /Initiate Handover & Send OTP/i }));

    await waitFor(() => expect(refreshSpy).toHaveBeenCalled());

    rerender(
      <MemoryRouter>
        <ServicesProvider services={services}>
          <AuthProvider>
            <ToastProvider>
              <HandoverOtpPanel recoveryCase={currentCase} onRefresh={refreshSpy} />
            </ToastProvider>
          </AuthProvider>
        </ServicesProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText('OTP Sent')).toBeInTheDocument();
    expect(screen.getByText(/OTP expires in/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resend OTP \(/i })).toBeDisabled();

    // Enter wrong 6-digit OTP -> shows Invalid OTP message
    for (let i = 0; i < 6; i += 1) {
      await user.type(screen.getByLabelText(`OTP digit ${i + 1} of 6`), '0');
    }
    await user.click(screen.getByRole('button', { name: /Verify OTP/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Invalid OTP code/i);
    });

    // Fetch real owner OTP from owner's private notification feed and verify
    const ownerNotifs = await services.notifications.listForUser(maya.uid);
    const otpNotif = ownerNotifs.find((n) => n.title.includes('Safe Handover OTP'));
    const realOtp = otpNotif?.message.match(/\b(\d{6})\b/)?.[1];
    if (!realOtp) throw new Error('Missing OTP');

    for (let i = 0; i < 6; i += 1) {
      const box = screen.getByLabelText(`OTP digit ${i + 1} of 6`);
      await user.clear(box);
      await user.type(box, realOtp[i] ?? '');
    }
    await user.click(screen.getByRole('button', { name: /Verify OTP/i }));

    await waitFor(() => expect(currentCase?.status).toBe('recovered'));

    rerender(
      <MemoryRouter>
        <ServicesProvider services={services}>
          <AuthProvider>
            <ToastProvider>
              <HandoverOtpPanel recoveryCase={currentCase} onRefresh={refreshSpy} />
            </ToastProvider>
          </AuthProvider>
        </ServicesProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText(/Handover Completed — Item Recovered/i)).toBeInTheDocument();
  });
});
