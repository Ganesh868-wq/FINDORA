import type React from 'react';
import { ReportForm } from '@/components/reports/ReportForm';

export default function ReportFoundPage(): React.ReactElement {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Report a Found Item</h1>
        <p className="mt-1 text-sm text-slate-600">
          Keep hidden identifying details inside the Private Verification Vault so only the true
          owner can confirm ownership.
        </p>
      </div>
      <ReportForm kind="found" />
    </div>
  );
}
