import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import type { OwnershipVerification } from '@/types/verification';
import type { AuditLogEntry } from '@/types/notification';
import { useAuth } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServicesContext';
import { toSafeUserError } from '@/utils/errors';
import { formatDateTime } from '@/utils/date';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';

export default function AdminModerationPage(): React.ReactElement {
  const { session } = useAuth();
  const { verifications, audit } = useServices();

  const [pendingVerifications, setPendingVerifications] = useState<OwnershipVerification[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAdminQueue = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const [vers, logs] = await Promise.all([
        verifications.listPendingSafetyAndVerifications(session.uid),
        audit.listRecent(session.uid),
      ]);
      setPendingVerifications(vers);
      setAuditLogs(logs);
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setLoading(false);
    }
  }, [session, verifications, audit]);

  useEffect(() => {
    void loadAdminQueue();
  }, [loadAdminQueue]);

  const handleDecision = async (
    verificationId: string,
    decision: 'approved' | 'rejected',
  ): Promise<void> => {
    if (!session) return;
    await verifications.reviewVerification(
      session.uid,
      verificationId,
      decision,
      `Coordinator decision: ${decision}`,
    );
    await loadAdminQueue();
  };

  if (error) {
    return (
      <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-slate-900">
          <ShieldAlert className="h-6 w-6 text-amber-700" aria-hidden="true" />
          Coordinator &amp; Safety Moderation Desk
        </h1>
        <p className="text-sm text-slate-600">
          Enforced server-side / role-protected review queue for flagged claims and audit logs.
        </p>
      </div>

      {loading ? (
        <p role="status" className="text-sm text-slate-600">
          Loading moderation queue...
        </p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              Pending &amp; Flagged Verifications ({pendingVerifications.length})
            </h2>
            {pendingVerifications.length === 0 ? (
              <p className="text-sm text-slate-600">No pending verifications or flagged claims.</p>
            ) : (
              <ul className="space-y-3">
                {pendingVerifications.map((v) => (
                  <li
                    key={v.id}
                    className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold">Verification {v.id}</span>
                      <Badge tone="amber">{v.status}</Badge>
                    </div>
                    <p className="text-xs text-slate-600">
                      Private Alignment Score: {Math.round(v.privateAlignmentScore * 100)}%
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleDecision(v.id, 'approved')}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => void handleDecision(v.id, 'rejected')}
                      >
                        Reject
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Recent Security Audit Log</h2>
            {auditLogs.length === 0 ? (
              <p className="text-sm text-slate-600">No audit events recorded yet.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {auditLogs.slice(0, 15).map((log) => (
                  <li key={log.id} className="rounded-lg bg-slate-50 p-2.5">
                    <div className="flex items-center justify-between font-semibold text-slate-900">
                      <span>{log.action}</span>
                      <span className="text-slate-500">{formatDateTime(log.createdAt)}</span>
                    </div>
                    <p className="text-slate-600">
                      Actor: {log.actorUid} · Target: {log.targetType} ({log.targetId})
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
