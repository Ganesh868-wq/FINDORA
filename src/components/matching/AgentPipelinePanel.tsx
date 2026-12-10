import type React from 'react';
import { useState } from 'react';
import { Bot, ChevronDown, ChevronUp } from 'lucide-react';
import type { AgentTaskTrace } from '@/types/match';
import { Badge } from '@/components/ui/Card';

export function AgentPipelinePanel({
  traces,
}: {
  traces: readonly AgentTaskTrace[];
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false);

  if (traces.length === 0) return <></>;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between text-left text-xs font-semibold text-slate-800"
      >
        <span className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-indigo-700" aria-hidden="true" />
          Multi-Agent Pipeline Trace ({traces.length} task-oriented steps)
        </span>
        {expanded ? (
          <ChevronUp className="h-4 w-4" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {expanded ? (
        <ol className="mt-3 space-y-2 border-t border-slate-200 pt-3 text-xs">
          {traces.map((trace, idx) => (
            <li
              key={`${trace.agent}_${idx}`}
              className="flex flex-wrap items-start justify-between gap-2"
            >
              <div>
                <span className="font-bold text-slate-900">{trace.agent}:</span>{' '}
                <span className="text-slate-700">{trace.task}</span>
                <p className="text-slate-600">Outcome: {trace.outcome}</p>
              </div>
              <Badge tone={trace.mode === 'live_ai' ? 'emerald' : 'indigo'}>
                {trace.mode === 'demo_simulation'
                  ? 'Demo Engine'
                  : trace.mode === 'live_ai'
                    ? 'Gemini AI'
                    : 'Deterministic'}
              </Badge>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
