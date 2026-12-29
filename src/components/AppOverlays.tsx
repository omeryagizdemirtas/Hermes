import {
  AlertCircle,
  CheckCircle2,
  Info,
  Undo2,
  Upload,
} from 'lucide-react';
import type { ToastState } from '../hooks/useQaAndAi';

interface AppOverlaysProps {
  isDraggingFile: boolean;
  toastState: ToastState | null;
  onDismissToast: () => void;
}

/**
 * Full-window drag-and-drop overlay and global floating toast banner.
 */
export function AppOverlays({
  isDraggingFile,
  toastState,
  onDismissToast,
}: AppOverlaysProps) {
  return (
    <>
      {isDraggingFile && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-drag-overlay p-4">
          <div className="flex max-w-md flex-col items-center gap-2.5 rounded-modal border-2 border-dashed border-accent-border-strong bg-elevated px-6 py-8 text-center shadow-modal">
            <div className="flex h-11 w-11 items-center justify-center rounded-card bg-accent-soft text-accent-icon">
              <Upload className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="font-heading text-page font-semibold text-fg">
              Dosyayı buraya bırakın
            </p>
            <p className="text-ui leading-snug text-fg-secondary">
              Desteklenen formatlar:{' '}
              <span className="font-mono text-meta text-accent-fg">
                .docx, .xlsx, .pptx, .resx, .txt, .md, .srt, .json, .yaml, .po,
                .xliff, .sdlxliff, .mqxliff
              </span>
            </p>
          </div>
        </div>
      )}

      {toastState && (
        <div
          role={toastState.variant === 'error' ? 'alert' : 'status'}
          className={`fixed bottom-4 right-4 z-[60] flex max-w-md items-center gap-2 rounded-card border bg-elevated px-3 py-2 text-ui font-medium shadow-popover ${
            toastState.variant === 'error'
              ? 'border-danger-border text-danger-fg'
              : toastState.variant === 'info'
                ? 'border-accent-border text-accent-fg'
                : 'border-success-border text-success-fg'
          }`}
        >
          {toastState.variant === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-danger-icon" aria-hidden="true" />
          ) : toastState.variant === 'info' ? (
            <Info className="h-4 w-4 shrink-0 text-accent-icon" aria-hidden="true" />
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
              className="ui-transition ml-1 inline-flex h-6 shrink-0 items-center gap-1 rounded-control border border-line bg-subtle px-2 text-meta font-semibold text-fg hover:border-accent-border hover:bg-accent-soft hover:text-accent-fg"
            >
              <Undo2 className="h-3 w-3" aria-hidden="true" />
              <span>{toastState.action.label}</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}
