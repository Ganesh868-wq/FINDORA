import type { ReportStatus } from '@/types/report';

const ALLOWED_STATUS_TRANSITIONS: Record<ReportStatus, readonly ReportStatus[]> = {
  active: ['matched', 'verification_pending', 'deactivated', 'flagged'],
  matched: ['active', 'verification_pending', 'recovered', 'deactivated', 'flagged'],
  verification_pending: ['matched', 'recovered', 'active', 'flagged'],
  recovered: [],
  deactivated: ['active'],
  flagged: ['active', 'deactivated'],
};

export function canTransitionReportStatus(from: ReportStatus, to: ReportStatus): boolean {
  if (from === to) return true;
  return ALLOWED_STATUS_TRANSITIONS[from].includes(to);
}

export function assertReportStatusTransition(from: ReportStatus, to: ReportStatus): void {
  if (!canTransitionReportStatus(from, to)) {
    throw new Error(`Invalid report status transition from "${from}" to "${to}".`);
  }
}

export function getStatusLabel(status: ReportStatus): string {
  switch (status) {
    case 'active':
      return 'Active Search';
    case 'matched':
      return 'Potential Match';
    case 'verification_pending':
      return 'Verification Pending';
    case 'recovered':
      return 'Recovered';
    case 'deactivated':
      return 'Deactivated';
    case 'flagged':
      return 'Under Safety Review';
  }
}
