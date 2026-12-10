import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, MailCheck, ShieldCheck } from 'lucide-react';
import type { ItemReport } from '@/types/report';
import type { RecoveryCase } from '@/types/verification';
import type { AppNotification } from '@/types/notification';
import { useAuth } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServicesContext';
import { useToast } from '@/contexts/ToastContext';
import { formatDateTime } from '@/utils/date';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ReportCard } from '@/components/reports/ReportCard';

export default function DashboardPage(): React.ReactElement {
  const { session, sendVerificationEmail } = useAuth();
  const { reports, recovery, notifications } = useServices();
  const { notify } = useToast();

  const [myReports, setMyReports] = useState<ItemReport[]>([]);
  const [myCases, setMyCases] = useState<RecoveryCase[]>([]);
  const [myNotifications, setMyNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    try {
      const [repRes, caseRes, notifRes] = await Promise.all([
        reports.listReports({ ownerUid: session.uid, page: 1, pageSize: 20 }),
        recovery.listCasesForUser(session.uid),
        notifications.listForUser(session.uid),
      ]);
      setMyReports(repRes.items);
      setMyCases(caseRes);
      setMyNotifications(notifRes);
    } finally {
      setLoading(false);
    }
  }, [session, reports, recovery, notifications]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleMarkAllRead = async (): Promise<void> => {
    if (!session) return;
    await notifications.markAllAsRead(session.uid);
    await loadDashboard();
  };

  const handleVerifyEmail = async (): Promise<void> => {
    await sendVerificationEmail();
    notify({ title: 'Verification email sent / status updated', tone: 'success' });
  };

  if (!session) return <></>;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Welcome back, {session.displayName}
          </h1>
          <p className="text-sm text-slate-600">
            Manage your lost &amp; found reports, match notifications, and active recovery cases.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/report/lost">
            <Button size="sm">Report Lost</Button>
          </Link>
          <Link to="/report/found">
            <Button size="sm" variant="secondary">
              Report Found
            </Button>
          </Link>
        </div>
      </div>

      {!session.emailVerified ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-amber-200 bg-amber-50">
          <div className="flex items-center gap-2 text-sm text-amber-950">
            <MailCheck className="h-5 w-5 text-amber-700" aria-hidden="true" />
            <span>
              Your email address is not verified yet. Verify your email for trusted recovery
              coordination.
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={() => void handleVerifyEmail()}>
            Verify Email Now
          </Button>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Bell className="h-5 w-5 text-indigo-700" aria-hidden="true" />
              Notifications ({myNotifications.filter((n) => !n.read).length} unread)
            </h2>
            {myNotifications.some((n) => !n.read) ? (
              <Button size="sm" variant="ghost" onClick={() => void handleMarkAllRead()}>
                <CheckCheck className="h-4 w-4" aria-hidden="true" />
                Mark all read
              </Button>
            ) : null}
          </div>

          {myNotifications.length === 0 ? (
            <p className="text-sm text-slate-600">No notifications yet.</p>
          ) : (
            <ul className="space-y-2">
              {myNotifications.map((n) => (
                <li
                  key={n.id}
                  className={`rounded-xl border p-3 text-sm ${
                    n.read ? 'border-slate-200 bg-white' : 'border-indigo-200 bg-indigo-50/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <Link to={n.linkTo} className="font-bold text-slate-900 hover:underline">
                      {n.title}
                    </Link>
                    <span className="text-[11px] text-slate-500">
                      {formatDateTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-700">{n.message}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <ShieldCheck className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            Active Recovery Cases ({myCases.length})
          </h2>

          {myCases.length === 0 ? (
            <p className="text-sm text-slate-600">
              No recovery cases started yet. Inspect a report match to initiate ownership
              verification.
            </p>
          ) : (
            <ul className="space-y-3">
              {myCases.map((c) => (
                <li
                  key={c.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">Case {c.id}</p>
                    <p className="text-xs text-slate-600">Updated {formatDateTime(c.updatedAt)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={c.status === 'recovered' ? 'emerald' : 'indigo'}>
                      {c.status.replace('_', ' ')}
                    </Badge>
                    <Link to={`/recovery/${c.id}`}>
                      <Button size="sm" variant="outline">
                        Open
                      </Button>
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <section aria-labelledby="my-reports-heading" className="space-y-4">
        <h2 id="my-reports-heading" className="text-xl font-bold text-slate-900">
          My Reports ({myReports.length})
        </h2>
        {loading ? (
          <p role="status" className="text-sm text-slate-600">
            Loading your reports...
          </p>
        ) : myReports.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-600">You have not submitted any reports yet.</p>
          </Card>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {myReports.map((r) => (
              <ReportCard key={r.id} report={r} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
