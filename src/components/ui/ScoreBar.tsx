import type React from 'react';
import { cn } from '@/utils/cn';

export interface ScoreBarProps {
  label: string;
  value: number;
  max?: number;
  tone?: 'indigo' | 'emerald' | 'amber';
}

export function ScoreBar({
  label,
  value,
  max = 100,
  tone = 'indigo',
}: ScoreBarProps): React.ReactElement {
  const pct = Math.max(0, Math.min(100, Math.round((value / max) * 100)));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs font-medium text-slate-700">
        <span>{label}</span>
        <span>
          {value}/{max}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
      >
        <div
          className={cn(
            'h-full rounded-full transition-all',
            tone === 'emerald' && 'bg-emerald-600',
            tone === 'amber' && 'bg-amber-500',
            tone === 'indigo' && 'bg-indigo-600',
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
