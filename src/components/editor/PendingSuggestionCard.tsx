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
      className="mt-1 rounded-control bg-accent-soft px-2.5 py-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 text-micro font-medium text-accent-fg">
          <Bot className="h-3 w-3" aria-hidden="true" />
          AGT Hayalet Öneri
          <span className="font-normal text-fg-muted">
            {suggestion.tmMatchCount} TM ·{' '}
            {suggestion.glossaryTermCount} terim
          </span>
        </span>
        <div className="flex items-center gap-1">
          {onAccept && (
            <button
              type="button"
              onClick={() => onAccept(segmentId)}
              className="hm-btn hm-btn-primary hm-btn-sm"
            >
              <Check className="h-3 w-3" />
              Kabul Et{isTargetEmpty ? ' (Tab)' : ''}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={() => onDismiss(segmentId)}
              className="hm-btn hm-btn-sm"
            >
              <X className="h-3 w-3" />
              Reddet
            </button>
          )}
        </div>
      </div>
      <p className="hm-text mt-0.5 text-fg-secondary">
        {suggestion.translation}
      </p>
    </div>
  );
}
