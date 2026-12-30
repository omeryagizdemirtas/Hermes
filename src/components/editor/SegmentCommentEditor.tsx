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
      className="mt-1 pb-2 md:ml-[50px]"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mb-1 flex items-center justify-between gap-2 text-meta">
        <span className="inline-flex items-center gap-1.5 font-medium text-fg-secondary">
          <MessageSquare className="h-3.5 w-3.5" />
          Segment #{segmentIndex} Notu
        </span>
        <span className="hidden text-meta text-fg-subtle sm:inline">
          <kbd className="hm-kbd">Ctrl+Enter</kbd> kaydeder ·{' '}
          <kbd className="hm-kbd">Esc</kbd> kapatır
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
        className="hm-field w-full resize-y"
      />
      <div className="mt-2 flex items-center justify-end gap-1.5">
        {comment.trim().length > 0 && (
          <button
            type="button"
            onClick={deleteComment}
            className="hm-btn hm-btn-danger hm-btn-sm mr-auto"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Notu Sil
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="hm-btn hm-btn-tonal hm-btn-sm"
        >
          İptal
        </button>
        <button
          type="button"
          disabled={draft.trim() === comment.trim()}
          onClick={saveComment}
          className="hm-btn hm-btn-primary hm-btn-sm"
        >
          Kaydet
        </button>
      </div>
    </div>
  );
}
