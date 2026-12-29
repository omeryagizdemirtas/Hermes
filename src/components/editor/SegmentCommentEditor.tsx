import { useState } from 'react';
import { MessageSquare, Trash2 } from 'lucide-react';

interface SegmentCommentEditorProps {
  segmentId: string;
  segmentIndex: number;
  comment: string;
  onSave: (segmentId: string, comment: string) => void;
  onClose: () => void;
}

/** Inline note editor; the draft lives only while the editor is open. */
export function SegmentCommentEditor({
  segmentId,
  segmentIndex,
  comment,
  onSave,
  onClose,
}: SegmentCommentEditorProps) {
  const [draft, setDraft] = useState(comment);

  const saveComment = () => {
    onSave(segmentId, draft);
    onClose();
  };

  const deleteComment = () => {
    onSave(segmentId, '');
    onClose();
  };

  return (
    <div
      className="rounded-control border border-ai-border bg-ai-soft p-3 md:ml-[58px]"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-ai-fg">
          <MessageSquare className="h-3.5 w-3.5" />
          Segment #{segmentIndex} Notu
        </span>
        <span className="hidden text-xs text-fg-subtle sm:inline">
          <kbd className="font-mono">Ctrl+Enter</kbd>: Kaydet •{' '}
          <kbd className="font-mono">Esc</kbd>: Kapat
        </span>
      </div>
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            saveComment();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
        rows={2}
        placeholder="Çevirmen / redaktör notu ekleyin (örn. terim teyidi, müşteri sorusu)..."
        className="w-full resize-y rounded-badge border border-line bg-input px-2.5 py-2 text-[13px] leading-relaxed text-fg placeholder:text-fg-subtle focus:border-ai-solid focus:outline-none focus:ring-2 focus:ring-ai-ring"
      />
      <div className="mt-2 flex items-center justify-end gap-1.5">
        {comment.trim().length > 0 && (
          <button
            type="button"
            onClick={deleteComment}
            className="mr-auto inline-flex items-center gap-1 rounded-badge border border-danger-border bg-danger-soft px-2.5 py-1 text-xs font-medium text-danger-fg transition hover:bg-danger-soft-hover"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Notu Sil
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="rounded-badge border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg-secondary transition hover:bg-subtle-hover"
        >
          İptal
        </button>
        <button
          type="button"
          disabled={draft.trim() === comment.trim()}
          onClick={saveComment}
          className="rounded-badge bg-ai-solid px-2.5 py-1 text-xs font-semibold text-ai-on-solid transition hover:bg-ai-solid-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          Kaydet
        </button>
      </div>
    </div>
  );
}
