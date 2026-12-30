import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Eye, Unplug } from 'lucide-react';
import {
  connectPreviewChannel,
  type PreviewChannel,
} from '../../services/previewChannel';
import { groupIntoParagraphs, joinBetween, readingParts } from '../../utils/documentFlow';
import { textDir } from '../../utils/scripts';
import {
  applyPreviewUpdate,
  type PreviewSegment,
  type PreviewState,
} from '../../utils/previewSync';

/** Nothing heard for this long after asking: the editor is gone. */
const CONNECT_TIMEOUT_MS = 3000;

function Sentence({ segment, isActive }: { segment: PreviewSegment; isActive: boolean }) {
  return (
    <span
      data-preview-id={segment.id}
      aria-current={isActive || undefined}
      className={`ui-transition whitespace-pre-wrap rounded-xs ${
        isActive ? 'bg-accent-soft shadow-[0_0_0_3px_var(--hm-accent-soft)] underline decoration-accent-border decoration-2 underline-offset-4' : ''
      }`}
    >
      {segment.target.trim() ? (
        readingParts(segment.target).map((part) => (
          <span key={part.start} className={part.isTag ? 'hermes-cm-tag' : undefined}>
            {part.text}
          </span>
        ))
      ) : (
        <span className="rounded-xs bg-warning-soft px-1 text-ui text-warning-fg">
          Çeviri yok: #{segment.index}
        </span>
      )}
    </span>
  );
}

const Paragraph = memo(
  function Paragraph({
    segments,
    activeId,
  }: {
    segments: PreviewSegment[];
    activeId: string | null;
  }) {
    return (
      <p className="hm-preview-paragraph py-2">
        {segments.map((segment, i) => (
          <span key={segment.id}>
            {i > 0 && joinBetween(segments[i - 1], segment)}
            <Sentence segment={segment} isActive={segment.id === activeId} />
          </span>
        ))}
      </p>
    );
  },
  (a, b) =>
    a.activeId === b.activeId &&
    a.segments.length === b.segments.length &&
    a.segments.every((s, i) => s === b.segments[i])
);

function scrollToSegment(id: string): void {
  const find = () =>
    document.querySelector(`[data-preview-id="${CSS.escape(id)}"]`);
  const el = find();
  if (!el) return;
  const distance = Math.abs(el.getBoundingClientRect().top - window.innerHeight / 2);
  const isFar = distance > window.innerHeight * 2;
  const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ block: 'center', behavior: isFar || isStill ? 'auto' : 'smooth' });
  // Paragraphs far away have estimated heights until they are drawn
  if (isFar) requestAnimationFrame(() => find()?.scrollIntoView({ block: 'center' }));
}

/** The live preview window: the target document, read-only, following the editor. */
export function PreviewApp() {
  const [state, setState] = useState<PreviewState | null>(null);
  const [isLost, setIsLost] = useState(false);
  const stateRef = useRef<PreviewState | null>(null);

  useEffect(() => {
    let channel: PreviewChannel<'preview'> | null = null;
    let cancelled = false;
    const lostTimer = window.setTimeout(() => {
      if (!stateRef.current) setIsLost(true);
    }, CONNECT_TIMEOUT_MS);

    void connectPreviewChannel('preview', (message) => {
      if (message.type === 'bye') {
        window.close();
        return;
      }
      if (message.type === 'hello') {
        channel?.send({ type: 'ready' });
        return;
      }
      const next = applyPreviewUpdate(stateRef.current, message);
      if (next === 'resync') {
        channel?.send({ type: 'ready' });
        return;
      }
      stateRef.current = next;
      setState(next);
      setIsLost(false);
    })
      .then((connected) => {
        if (cancelled) {
          connected.close();
          return;
        }
        channel = connected;
        connected.send({ type: 'ready' });
      })
      .catch(() => setIsLost(true));

    const onPageHide = () => channel?.send({ type: 'closed' });
    window.addEventListener('pagehide', onPageHide);
    return () => {
      cancelled = true;
      window.clearTimeout(lostTimer);
      window.removeEventListener('pagehide', onPageHide);
      channel?.close();
    };
  }, []);

  const doc = state?.doc;
  const theme = doc?.theme;
  useLayoutEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    document.title = doc ? `${doc.title} · Önizleme` : 'Hermes · Önizleme';
  }, [doc?.title]);

  const activeId = doc?.activeId ?? null;
  useEffect(() => {
    if (activeId) scrollToSegment(activeId);
  }, [activeId, doc?.projectId]);

  const paragraphs = useMemo(
    () => (doc ? groupIntoParagraphs(doc.segments, doc.mdTemplate) : []),
    [doc?.segments, doc?.mdTemplate]
  );
  const activeIndex = doc?.segments.find((s) => s.id === activeId)?.index;

  return (
    <div className="min-h-screen bg-surface text-fg">
      <header className="sticky top-0 z-10 flex h-9 items-center justify-between gap-3 border-b border-line-subtle bg-subtle px-4 text-meta text-fg-muted">
        <h1 className="truncate font-medium text-fg-secondary">
          {doc?.title ?? 'Canlı önizleme'}
        </h1>
        <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
          {isLost ? (
            <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {isLost
            ? 'Editöre bağlanılamadı'
            : activeIndex
              ? // Numbers run on through the files of a project
                doc?.segments[0].index === 1
                ? `Segment ${activeIndex} / ${doc.segments.length}`
                : `Segment ${activeIndex}`
              : 'Salt okunur'}
        </span>
      </header>

      {doc && doc.segments.length > 0 ? (
        <main lang={doc.lang} dir={textDir(doc.lang)} className="hm-doc mx-auto w-full max-w-[72ch] px-6 pb-[50vh] pt-6">
          {paragraphs.map((segments) => (
            <Paragraph
              key={segments[0].id}
              segments={segments}
              activeId={segments.some((s) => s.id === activeId) ? activeId : null}
            />
          ))}
        </main>
      ) : (
        <p className="px-6 py-16 text-center text-ui text-fg-muted">
          {isLost
            ? 'Bu pencere Hermes editöründen açılır. Editör kapalıysa bu pencereyi kapatabilirsiniz.'
            : doc
              ? 'Projede henüz metin yok.'
              : 'Belge yükleniyor…'}
        </p>
      )}
    </div>
  );
}
