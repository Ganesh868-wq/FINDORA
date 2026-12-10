import type React from 'react';
import { Link } from 'react-router-dom';
import { Calendar, CheckCircle2, Clock, MapPin, Search, ShieldAlert, Sparkles } from 'lucide-react';
import type { ItemReport } from '@/types/report';
import { Badge, Card, type BadgeTone } from '@/components/ui/Card';
import { formatReadableDate } from '@/utils/date';
import { getStatusLabel } from '@/utils/reportStatus';

function getStatusBadgeTone(status: ItemReport['status']): BadgeTone {
  switch (status) {
    case 'recovered':
      return 'emerald';
    case 'matched':
      return 'indigo';
    case 'verification_pending':
      return 'sky';
    case 'flagged':
      return 'rose';
    case 'deactivated':
      return 'neutral';
    default:
      return 'amber';
  }
}

export function ReportCard({ report }: { report: ItemReport }): React.ReactElement {
  return (
    <Card className="flex h-full flex-col justify-between gap-4 transition-shadow hover:shadow-md">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={report.kind === 'lost' ? 'amber' : 'emerald'}>
              {report.kind === 'lost' ? (
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {report.kind === 'lost' ? 'Lost Item' : 'Found Item'}
            </Badge>
            {report.isDemoFixture ? <Badge tone="neutral">Demo Sample</Badge> : null}
          </div>

          <Badge tone={getStatusBadgeTone(report.status)}>
            {report.status === 'flagged' ? (
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {getStatusLabel(report.status)}
          </Badge>
        </div>

        {report.imageUrl ? (
          <img
            src={report.imageUrl}
            alt={report.imageAlt ?? `Photo of ${report.title}`}
            loading="lazy"
            className="h-44 w-full rounded-xl border border-slate-200 object-cover"
          />
        ) : null}

        <div>
          <h3 className="text-base font-bold text-slate-900">
            <Link to={`/reports/${report.id}`} className="hover:text-indigo-700 hover:underline">
              {report.title}
            </Link>
          </h3>
          <p className="mt-1 line-clamp-2 text-sm text-slate-700">{report.description}</p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Badge tone="neutral">{report.category.replace('_', ' ')}</Badge>
          <Badge tone="neutral">{report.primaryColor}</Badge>
          {report.brand ? <Badge tone="neutral">{report.brand}</Badge> : null}
          {report.aiAnalysis ? (
            <Badge tone="indigo">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              AI Analyzed
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
        <p className="flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
          <span>
            {report.location.areaLabel} ({report.location.venueType})
          </span>
        </p>
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
            <span>{formatReadableDate(report.eventDate)}</span>
          </p>
          <Link
            to={`/reports/${report.id}`}
            className="font-semibold text-indigo-700 hover:text-indigo-900 hover:underline"
          >
            Inspect &amp; Match →
          </Link>
        </div>
      </div>
    </Card>
  );
}
