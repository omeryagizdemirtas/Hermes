import { AlertCircle, CheckCircle2, Info, Undo2 } from 'lucide-react';
import type { ToastState } from '../hooks/useQaAndAi';

interface AppOverlaysProps {
  dragging: 'file' | 'image' | null;
  toastState: ToastState | null;
  onDismissToast: () => void;
}

/**
 * Full-window drag-and-drop overlay and global floating toast banner.
 */
export function AppOverlays({
  dragging,
  toastState,
  onDismissToast,
}: AppOverlaysProps) {
  return (
    <>
      {dragging === 'image' && (
        <div className="hm-menu pointer-events-none fixed left-1/2 top-16 z-50 -translate-x-1/2 px-3 py-2 text-ui text-fg">
          Ekran görüntüsünü ait olduğu segmentin üzerine bırakın
        </div>
      )}

      {dragging === 'file' && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-drag-overlay p-4">
          <div className="flex max-w-md flex-col items-center gap-2 rounded-modal border-2 border-dashed border-accent-icon bg-elevated px-8 py-10 text-center shadow-modal">
            <p className="text-page font-semibold text-fg">
              Dosyayı buraya bırakın
            </p>
            <p className="text-ui leading-relaxed text-fg-muted">
              docx, xlsx, pptx, resx, txt, md, srt, json, yaml, po, xliff,
              sdlxliff, mqxliff, sdlppx
            </p>
          </div>
        </div>
      )}

      {toastState && (
        <div
          role={toastState.variant === 'error' ? 'alert' : 'status'}
          className="hm-menu fixed bottom-9 right-3 z-[60] flex max-w-md items-center gap-2 px-3 py-2 text-ui text-fg"
        >
          {toastState.variant === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-danger-icon" aria-hidden="true" />
          ) : toastState.variant === 'info' ? (
            <Info className="h-4 w-4 shrink-0 text-info-icon" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-success-icon" aria-hidden="true" />
          )}
          <span className="leading-snug">{toastState.message}</span>
          {toastState.action && (
            <button
              type="button"
              onClick={() => {
                const fn = toastState.action?.onClick;
                onDismissToast();
                fn?.();
              }}
              className="hm-btn hm-btn-accent hm-btn-sm ml-1"
            >
              <Undo2 aria-hidden="true" />
              <span>{toastState.action.label}</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}
