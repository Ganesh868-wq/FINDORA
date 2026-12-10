import type React from 'react';
import { ReportForm } from '@/components/reports/ReportForm';

export default function ReportLostPage(): React.ReactElement {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Report a Lost Item</h1>
        <p className="mt-1 text-sm text-slate-600">
          Provide accurate visual and contextual clues so FINDORA can surface explainable matches
          with found reports.
        </p>
      </div>
      <ReportForm kind="lost" />
    </div>
  );
}
