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
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-drag-overlay p-6 backdrop-blur-sm">
          <div className="flex max-w-md flex-col items-center gap-3 rounded-modal border-2 border-dashed border-cyan-border bg-elevated px-8 py-10 text-center shadow-modal">
            <div className="flex h-14 w-14 items-center justify-center rounded-card bg-cyan-soft text-cyan-icon">
              <Upload className="h-7 w-7" />
            </div>
            <p className="font-heading text-lg font-bold text-fg">
              Dosyayı buraya bırakın
            </p>
            <p className="text-[13px] leading-relaxed text-fg-secondary">
              Desteklenen formatlar:{' '}
              <span className="font-mono text-xs text-cyan-fg">
                .docx, .xlsx, .txt, .md, .srt, .json, .yaml, .po, .xliff,
                .sdlxliff, .mqxliff
              </span>
            </p>
          </div>
        </div>
      )}

      {toastState && (
        <div
          role={toastState.variant === 'error' ? 'alert' : 'status'}
          className={`fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-2.5 rounded-card border bg-elevated px-4 py-3 text-[13px] font-medium shadow-popover backdrop-blur-md ${
            toastState.variant === 'error'
              ? 'border-danger-border text-danger-fg'
              : toastState.variant === 'info'
                ? 'border-accent-border text-accent-fg'
                : 'border-success-border text-success-fg'
          }`}
        >
          {toastState.variant === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-danger-icon" />
          ) : toastState.variant === 'info' ? (
            <Info className="h-4 w-4 shrink-0 text-accent-icon" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-success-icon" />
          )}
          <span className="leading-relaxed">{toastState.message}</span>
          {toastState.action && (
            <button
              type="button"
              onClick={() => {
                const fn = toastState.action?.onClick;
                onDismissToast();
                fn?.();
              }}
              className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-control border border-line bg-subtle px-2.5 py-1 text-xs font-semibold text-fg transition hover:border-accent-border hover:bg-accent-soft hover:text-accent-fg"
            >
              <Undo2 className="h-3 w-3" />
              <span>{toastState.action.label}</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}
