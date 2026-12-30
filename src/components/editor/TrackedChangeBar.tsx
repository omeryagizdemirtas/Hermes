import { Check, PencilLine, Undo2 } from 'lucide-react';
import { TrackedText } from './TaggedText';

interface TrackedChangeBarProps {
  segmentIndex: number;
  baseline: string;
  target: string;
  sourceText: string;
  compactTags: boolean;
  showInvisibles: boolean;
  isLocked: boolean;
  /** The editor shows plain text, so the marked text is repeated below it. */
  isEditing: boolean;
  onAccept: () => void;
  onReject: () => void;
}

/** Decision strip under a revised target. */
export function TrackedChangeBar({
  segmentIndex,
  baseline,
  target,
  sourceText,
  compactTags,
  showInvisibles,
  isLocked,
  isEditing,
  onAccept,
  onReject,
}: TrackedChangeBarProps) {
  return (
    <div
      role="group"
      aria-label={`Segment ${segmentIndex} değişikliği`}
      className="mt-0.5 pl-2.5"
      onClick={(e) => e.stopPropagation()}
    >
      {isEditing && (
        <p
          data-testid="tracked-change-preview"
          className="hm-text whitespace-pre-wrap break-words py-0.5 text-fg-secondary"
        >
          <TrackedText
            baseline={baseline}
            text={target}
            sourceText={sourceText}
            compactTags={compactTags}
            showInvisibles={showInvisibles}
          />
        </p>
      )}
      <div className="flex items-center gap-1 text-meta text-fg-muted">
        <PencilLine className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="mr-1">Değişti</span>
        <button
          type="button"
          onClick={onAccept}
          aria-label={`Segment ${segmentIndex} değişikliğini kabul et`}
          title="Yeni metin kalır, işaretler kalkar"
          className="hm-btn hm-btn-sm"
        >
          <Check className="text-success-icon" aria-hidden="true" />
          Kabul et
        </button>
        <button
          type="button"
          disabled={isLocked}
          onClick={onReject}
          aria-label={`Segment ${segmentIndex} değişikliğini reddet`}
          title={
            isLocked
              ? 'Segment kilitli. Reddetmek için önce kilidi açın'
              : 'Önceki metin ve çevirmen onayı geri gelir'
          }
          className="hm-btn hm-btn-sm"
        >
          <Undo2 className="text-danger-icon" aria-hidden="true" />
          Reddet
        </button>
      </div>
    </div>
  );
}
