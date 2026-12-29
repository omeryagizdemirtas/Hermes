import { useMemo } from 'react';
import { Keyboard, Lock } from 'lucide-react';
import type { Segment } from '../../types/qa';
import {
  getShortcutProfileMeta,
  type ShortcutProfileId,
} from '../../utils/shortcutProfiles';
import { countTextCharsWithoutTags, evaluateCharLimit } from '../../utils/tagUtils';

interface StatusBarProps {
  segments: Segment[];
  confirmedSegmentIds: Record<string, boolean>;
  activeSegment: Segment | null;
  defaultMaxChars?: number;
  localOnlyPolicy?: boolean;
  onToggleLocalOnlyPolicy?: () => void;
  shortcutProfileId?: ShortcutProfileId;
  hasCustomShortcuts?: boolean;
  hasShortcutConflicts?: boolean;
  onOpenShortcutSettings?: () => void;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

/**
 * Compact 28px bottom cockpit status bar hosting project telemetry (progress %,
 * confirmed ratio, word counts, active segment character counter/limit) on the
 * left and NDA lock + active keyboard shortcut profile on the right.
 */
export function StatusBar({
  segments,
  confirmedSegmentIds,
  activeSegment,
  defaultMaxChars,
  localOnlyPolicy = false,
  onToggleLocalOnlyPolicy,
  shortcutProfileId = 'hermes',
  hasCustomShortcuts = false,
  hasShortcutConflicts = false,
  onOpenShortcutSettings,
}: StatusBarProps) {
  const progress = useMemo(() => {
    const totalSegments = segments.length;
    let confirmedCount = 0;
    let sourceWords = 0;
    let targetWords = 0;

    for (const s of segments) {
      if (confirmedSegmentIds[s.id]) confirmedCount++;
      sourceWords += countWords(s.source);
      targetWords += countWords(s.target);
    }

    const percentage =
      totalSegments > 0
        ? Math.round((confirmedCount / totalSegments) * 100)
        : 0;

    return {
      totalSegments,
      confirmedCount,
      percentage,
      sourceWords,
      targetWords,
    };
  }, [segments, confirmedSegmentIds]);

  const activeCharMetrics = useMemo(() => {
    if (!activeSegment) return null;
    const effectiveLimit = activeSegment.maxChars ?? defaultMaxChars;
    if (effectiveLimit !== undefined && effectiveLimit > 0) {
      const m = evaluateCharLimit(activeSegment.target, effectiveLimit);
      return {
        charCount: m.charCount,
        limit: effectiveLimit as number | null,
        status: m.status,
        overflow: m.overflow,
      };
    }
    return {
      charCount: countTextCharsWithoutTags(activeSegment.target),
      limit: null as number | null,
      status: 'neutral' as const,
      overflow: 0,
    };
  }, [activeSegment, defaultMaxChars]);

  const profileMeta = getShortcutProfileMeta(shortcutProfileId);

  return (
    <footer
      aria-label="Durum çubuğu"
      data-testid="cockpit-status-bar"
      className="sticky bottom-0 z-20 flex h-[var(--lg-statusbar-height)] shrink-0 flex-col border-t border-line-subtle bg-subtle"
    >
      {/* Ultra-slim 2px Progress Hairline along top of StatusBar */}
      <div
        className="h-[2px] w-full bg-line-subtle/70"
        role="progressbar"
        aria-valuenow={progress.percentage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Çeviri tamamlanma yüzdesi"
      >
        {progress.totalSegments > 0 && progress.percentage > 0 && (
          <div
            className={`ui-bar-transition h-full ${
              progress.percentage === 100 ? 'bg-success-bar' : 'bg-accent'
            }`}
            style={{ width: `${progress.percentage}%` }}
          />
        )}
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-between gap-3 px-3 text-micro tabular-nums text-fg-muted">
        {/* Left: Progress %, Confirmed Ratio, Word Count & Active Segment Char Counter */}
        <div
          className="flex min-w-0 items-center gap-2.5 overflow-hidden"
          aria-label="Çeviri ilerleme özeti"
        >
          <span
            data-testid="statusbar-progress"
            className="inline-flex shrink-0 items-center gap-1.5"
          >
            <span
              className={`font-semibold ${
                progress.totalSegments > 0 && progress.percentage === 100
                  ? 'text-success-fg'
                  : 'text-accent-fg'
              }`}
            >
              %{progress.percentage}
            </span>
            <span className="text-fg-subtle" aria-hidden="true">
              ·
            </span>
            <span className="font-medium text-fg-secondary">
              {progress.confirmedCount}/{progress.totalSegments}
            </span>
          </span>

          <span className="text-line-strong" aria-hidden="true">
            |
          </span>

          <span
            data-testid="statusbar-words"
            className="shrink-0 whitespace-nowrap text-fg-muted"
          >
            {progress.sourceWords}→{progress.targetWords} kelime
          </span>

          {activeSegment && activeCharMetrics && (
            <>
              <span
                className="hidden text-line-strong sm:inline"
                aria-hidden="true"
              >
                |
              </span>
              <span
                data-testid="statusbar-active-chars"
                className={`hidden shrink-0 whitespace-nowrap sm:inline ${
                  activeCharMetrics.status === 'exceeded'
                    ? 'font-semibold text-danger-fg'
                    : activeCharMetrics.status === 'warning'
                      ? 'font-semibold text-warning-fg'
                      : 'text-fg-muted'
                }`}
              >
                #{activeSegment.index}:{' '}
                {activeCharMetrics.limit
                  ? `${activeCharMetrics.charCount}/${activeCharMetrics.limit} krk`
                  : `${activeCharMetrics.charCount} krk`}
                {activeCharMetrics.overflow > 0
                  ? ` (+${activeCharMetrics.overflow})`
                  : ''}
              </span>
            </>
          )}
        </div>

        {/* Right: NDA Mode & Active Keyboard Shortcut Profile */}
        <div className="flex shrink-0 items-center gap-2">
          {onToggleLocalOnlyPolicy && (
            <button
              type="button"
              onClick={onToggleLocalOnlyPolicy}
              aria-pressed={localOnlyPolicy}
              title={
                localOnlyPolicy
                  ? 'NDA / Yalnızca Yerel Mod aktif — bulut AI çağrıları engellenir. Kapatmak için tıklayın.'
                  : 'Bu proje için NDA / Yalnızca Yerel Mod kilidini aç (bulut AI isteklerini engeller)'
              }
              className={`ui-transition inline-flex h-5 items-center gap-1 rounded-xs px-1.5 text-micro font-medium ${
                localOnlyPolicy
                  ? 'bg-warning-soft text-warning-fg hover:bg-warning-soft-hover'
                  : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
              }`}
            >
              <Lock
                aria-hidden="true"
                className={`h-3 w-3 ${
                  localOnlyPolicy ? 'text-warning-icon' : 'text-fg-subtle'
                }`}
              />
              <span>{localOnlyPolicy ? 'NDA: Yerel' : 'NDA Modu'}</span>
            </button>
          )}

          {onOpenShortcutSettings && (
            <button
              type="button"
              data-testid="statusbar-shortcut-profile"
              onClick={onOpenShortcutSettings}
              title={`Aktif klavye kısayol profili: ${profileMeta.shortName}${
                hasCustomShortcuts ? ' (özelleştirilmiş)' : ''
              }${
                hasShortcutConflicts ? ' — çakışma var' : ''
              }. Değiştirmek veya düzenlemek için tıklayın.`}
              className="ui-transition inline-flex h-5 items-center gap-1 rounded-xs border-l border-line-subtle pl-2 pr-1 text-micro font-medium text-fg-muted hover:bg-subtle-hover hover:text-fg"
            >
              <Keyboard
                className="h-3 w-3 text-fg-subtle"
                aria-hidden="true"
              />
              <span>{profileMeta.shortName}</span>
              {hasShortcutConflicts ? (
                <span
                  className="h-1.5 w-1.5 rounded-xs bg-danger-icon"
                  aria-label="Kısayol çakışması"
                />
              ) : hasCustomShortcuts ? (
                <span
                  className="h-1.5 w-1.5 rounded-xs bg-accent"
                  aria-label="Özelleştirilmiş kısayollar"
                />
              ) : null}
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
