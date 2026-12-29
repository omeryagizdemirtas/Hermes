import { Bot, Check, X } from 'lucide-react';
import type { PendingAiSuggestion } from '../../types/qa';

interface PendingSuggestionCardProps {
  segmentId: string;
  suggestion: PendingAiSuggestion;
  isTargetEmpty: boolean;
  onAccept?: (segmentId: string) => void;
  onDismiss?: (segmentId: string) => void;
}

/** AI suggestion kept apart from the target until accepted (Tab) or dismissed (Esc). */
export function PendingSuggestionCard({
  segmentId,
  suggestion,
  isTargetEmpty,
  onAccept,
  onDismiss,
}: PendingSuggestionCardProps) {
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="mt-1.5 rounded-control border border-dashed border-ai-border bg-ai-soft/50 px-2.5 py-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-ai-fg">
          <Bot className="h-3 w-3 text-ai-icon" aria-hidden="true" />
          AGT Hayalet Öneri
          <span className="font-normal text-fg-muted">
            ({suggestion.tmMatchCount} TM •{' '}
            {suggestion.glossaryTermCount} terim)
          </span>
        </span>
        <div className="flex items-center gap-1">
          {onAccept && (
            <button
              type="button"
              onClick={() => onAccept(segmentId)}
              className="inline-flex items-center gap-1 rounded-xs bg-accent px-2 py-0.5 text-[11px] font-semibold text-on-accent hover:bg-accent-hover"
            >
              <Check className="h-3 w-3" />
              Kabul Et{isTargetEmpty ? ' (Tab)' : ''}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={() => onDismiss(segmentId)}
              className="inline-flex items-center gap-0.5 rounded-xs border border-line bg-surface px-1.5 py-0.5 text-[11px] font-medium text-fg-muted hover:text-fg"
            >
              <X className="h-3 w-3" />
              Reddet
            </button>
          )}
        </div>
      </div>
      <p className="mt-1 text-[13.5px] italic leading-relaxed text-fg-secondary">
        {suggestion.translation}
      </p>
    </div>
  );
}
