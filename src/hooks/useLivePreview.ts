import { useCallback, useEffect, useRef, useState } from 'react';
import {
  closePreviewWindow,
  connectPreviewChannel,
  openPreviewWindow,
  type PreviewChannel,
} from '../services/previewChannel';
import { isTauriRuntime } from '../services/tmService';
import type { Project, Segment } from '../types/qa';
import { fileOfSegment, hasSeveralFiles, segmentsOfFile } from '../utils/projectFiles';
import {
  diffPreview,
  toPreviewSegments,
  type PreviewDoc,
  type PreviewState,
} from '../utils/previewSync';
import type { NotifyFn } from './useAppSettings';

/** Fast enough to read as live, slow enough to join a burst of keystrokes. */
const SEND_INTERVAL_MS = 60;

interface UseLivePreviewOptions {
  project: Project;
  segments: Segment[];
  activeSegmentId: string | null;
  lang: string;
  theme: 'light' | 'dark';
  showToast: NotifyFn;
}

/** Editor side of the live preview window. Does no work while it is closed. */
export function useLivePreview(options: UseLivePreviewOptions) {
  const { project, segments, activeSegmentId, lang, theme, showToast } = options;
  const [isOpen, setIsOpen] = useState(false);
  const channelRef = useRef<PreviewChannel<'editor'> | null>(null);
  const sentRef = useRef<PreviewState | null>(null);
  const timerRef = useRef<number | null>(null);
  const latestRef = useRef(options);
  latestRef.current = options;

  const sendNow = useCallback(() => {
    timerRef.current = null;
    const now = latestRef.current;
    // One document at a time: the file being worked on
    const active = now.segments.find((s) => s.id === now.activeSegmentId);
    const file = fileOfSegment(now.project, active ?? now.segments[0]);
    const isPart = hasSeveralFiles(now.project) && file !== undefined;
    const doc: PreviewDoc = {
      projectId: isPart ? `${now.project.id}/${file.id}` : now.project.id,
      title: isPart ? file.info.fileName : now.project.name,
      lang: now.lang,
      theme: now.theme,
      mdTemplate: file?.info.mdTemplate,
      activeId: now.activeSegmentId,
      segments: toPreviewSegments(
        isPart ? segmentsOfFile(now.segments, file.id) : now.segments
      ),
    };
    const update = diffPreview(sentRef.current, doc);
    if (!update) return;
    sentRef.current = { rev: update.rev, doc };
    channelRef.current?.send(update);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void connectPreviewChannel('editor', (message) => {
      if (message.type === 'ready') {
        sentRef.current = null;
        sendNow();
        setIsOpen(true);
      } else {
        sentRef.current = null;
        setIsOpen(false);
      }
    })
      .then((channel) => {
        if (cancelled) {
          channel.close();
          return;
        }
        channelRef.current = channel;
        // A preview left open while this page reloaded reports back
        channel.send({ type: 'hello' });
      })
      .catch(() => {});

    // On the desktop Rust closes the preview together with the main window
    const onPageHide = () => {
      if (!isTauriRuntime()) channelRef.current?.send({ type: 'bye' });
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onPageHide);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
      channelRef.current?.close();
      channelRef.current = null;
    };
  }, [sendNow]);

  useEffect(() => {
    if (!isOpen || timerRef.current !== null) return;
    timerRef.current = window.setTimeout(sendNow, SEND_INTERVAL_MS);
  }, [isOpen, project, segments, activeSegmentId, lang, theme, sendNow]);

  const toggle = useCallback(() => {
    (isOpen ? closePreviewWindow() : openPreviewWindow()).catch((err: unknown) =>
      showToast(err instanceof Error ? err.message : String(err), 'error')
    );
  }, [isOpen, showToast]);

  return { isOpen, toggle };
}
