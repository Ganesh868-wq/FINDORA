import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { OwnershipVerification, RecoveryCase, RecoveryMessage } from '@/types/verification';
import { useAuth } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServicesContext';
import { toSafeUserError } from '@/utils/errors';
import { Badge, Card } from '@/components/ui/Card';
import { RecoveryWorkspace } from '@/components/recovery/RecoveryWorkspace';

export default function RecoveryCasePage(): React.ReactElement {
  const { caseId } = useParams<{ caseId: string }>();
  const { session } = useAuth();
  const { recovery, verifications } = useServices();

  const [recCase, setRecCase] = useState<RecoveryCase | null>(null);
  const [verification, setVerification] = useState<OwnershipVerification | null>(null);
  const [messages, setMessages] = useState<RecoveryMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCase = useCallback(async () => {
    if (!caseId || !session) return;
    setLoading(true);
    setError(null);
    try {
      const found = await recovery.getCaseById(caseId, session.uid);
      setRecCase(found);
      if (!found) return;
      const [ver, msgs] = await Promise.all([
        verifications.getVerificationForMatch(found.matchId, session.uid),
        recovery.listMessages(found.id, session.uid),
      ]);
      setVerification(ver);
      setMessages(msgs);
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setLoading(false);
    }
  }, [caseId, session, recovery, verifications]);

  useEffect(() => {
    void loadCase();
  }, [loadCase]);

  if (loading) {
    return (
      <p role="status" className="py-12 text-center text-sm text-slate-600">
        Loading recovery workspace...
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

  if (!recCase) {
    return (
      <Card className="py-12 text-center">
        <h1 className="text-lg font-bold text-slate-900">Recovery case not found</h1>
        <Link
          to="/dashboard"
          className="mt-3 inline-block text-sm font-semibold text-indigo-700 hover:underline"
        >
          Go to My Cases
        </Link>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Recovery Case Coordination</h1>
          <p className="text-xs text-slate-600">
            Case ID: {recCase.id} · Lost Report: {recCase.lostReportId}
          </p>
        </div>
        <Badge tone={recCase.status === 'recovered' ? 'emerald' : 'indigo'}>
          {recCase.status.replace('_', ' ')}
        </Badge>
      </div>

      <RecoveryWorkspace
        recoveryCase={recCase}
        verification={verification}
        messages={messages}
        onRefresh={loadCase}
      />
    </div>
  );
}
