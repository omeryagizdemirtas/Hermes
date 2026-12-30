import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { saveExportedFile } from '../utils/downloadUtils';
import {
  exportShortcutConfigJson,
  formatComboKeys,
  getConflictsForAction,
  getShortcutActionMeta,
  getShortcutProfileMeta,
  importShortcutConfigJson,
  keyboardEventToCombo,
  SHORTCUT_ACTIONS,
  SHORTCUT_CATEGORY_LABELS,
  SHORTCUT_PRESETS,
  SHORTCUT_PROFILES,
  type ShortcutActionId,
  type ShortcutBindings,
  type ShortcutCategory,
  type ShortcutConfig,
  type ShortcutConflict,
  type ShortcutProfileId,
} from '../utils/shortcutProfiles';

interface ShortcutSettingsPanelProps {
  config: ShortcutConfig;
  bindings: ShortcutBindings;
  conflicts: ShortcutConflict[];
  hasCustomOverrides: boolean;
  onSelectProfile: (profileId: ShortcutProfileId) => void;
  onUpdateOverride: (actionId: ShortcutActionId, combo: string) => void;
  onResetOverrides: () => void;
  onImportConfig: (config: ShortcutConfig) => void;
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info') => void;
}

const CATEGORY_ORDER: ShortcutCategory[] = [
  'segment',
  'tm_glossary',
  'navigation',
  'workspace',
];

function KeyCapPill({ combo }: { combo: string }) {
  const keys = formatComboKeys(combo);
  if (keys.length === 0) {
    return (
      <span className="text-meta italic text-fg-subtle">Atanmamış</span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {keys.map((k, idx) => (
        <span key={idx} className="inline-flex items-center gap-1">
          {idx > 0 && <span className="text-micro text-fg-subtle">+</span>}
          <kbd className="hm-kbd">
            {k}
          </kbd>
        </span>
      ))}
    </span>
  );
}

export function ShortcutSettingsPanel({
  config,
  bindings,
  conflicts,
  hasCustomOverrides,
  onSelectProfile,
  onUpdateOverride,
  onResetOverrides,
  onImportConfig,
  onNotify,
}: ShortcutSettingsPanelProps) {
  const [query, setQuery] = useState('');
  const [recordingActionId, setRecordingActionId] =
    useState<ShortcutActionId | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const presetBindings = SHORTCUT_PRESETS[config.profileId];
  const activeProfileMeta = getShortcutProfileMeta(config.profileId);

  // Sync DOM capture flag & intercept keys cleanly while recording a new shortcut
  useEffect(() => {
    if (!recordingActionId) {
      delete document.body.dataset.shortcutCapture;
      return;
    }

    document.body.dataset.shortcutCapture = 'true';

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // Escape (unmodified) cancels recording
      if (
        e.key === 'Escape' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        setRecordingActionId(null);
        return;
      }

      // Unmodified Backspace / Delete unbinds the shortcut
      if (
        (e.key === 'Backspace' || e.key === 'Delete') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        const actionMeta = getShortcutActionMeta(recordingActionId);
        onUpdateOverride(recordingActionId, '');
        setRecordingActionId(null);
        onNotify(`"${actionMeta.label}" kısayolu temizlendi.`, 'info');
        return;
      }

      const combo = keyboardEventToCombo(e);
      if (!combo) {
        // Bare modifier press (Ctrl / Shift / Alt) or AltGr — keep waiting
        return;
      }

      const nextBindings: ShortcutBindings = {
        ...bindings,
        [recordingActionId]: combo,
      };
      const collidingIds = getConflictsForAction(
        nextBindings,
        recordingActionId
      );
      const actionMeta = getShortcutActionMeta(recordingActionId);

      onUpdateOverride(recordingActionId, combo);
      setRecordingActionId(null);

      if (collidingIds.length > 0) {
        const names = collidingIds
          .map((id) => `"${getShortcutActionMeta(id).label}"`)
          .join(', ');
        onNotify(
          `Çakışma uyarısı: ${combo} şu eylemle çakışıyor: ${names}.`,
          'error'
        );
      } else {
        onNotify(`"${actionMeta.label}" → ${combo} olarak güncellendi.`);
      }
    };

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-shortcut-recorder="true"]')) {
        setRecordingActionId(null);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      delete document.body.dataset.shortcutCapture;
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [recordingActionId, bindings, onUpdateOverride, onNotify]);

  const normalizedQuery = query.toLocaleLowerCase('tr-TR').trim();

  const groupedActions = useMemo(() => {
    return CATEGORY_ORDER.map((category) => {
      const items = SHORTCUT_ACTIONS.filter((action) => {
        if (action.category !== category) return false;
        if (!normalizedQuery) return true;
        const activeCombo = bindings[action.id] ?? '';
        return (
          action.label.toLocaleLowerCase('tr-TR').includes(normalizedQuery) ||
          action.description
            .toLocaleLowerCase('tr-TR')
            .includes(normalizedQuery) ||
          activeCombo.toLocaleLowerCase('tr-TR').includes(normalizedQuery)
        );
      });
      return { category, label: SHORTCUT_CATEGORY_LABELS[category], items };
    }).filter((g) => g.items.length > 0);
  }, [bindings, normalizedQuery]);

  const handleExportJson = async () => {
    try {
      const json = exportShortcutConfigJson(config);
      const filename = `hermes-kisayollar-${config.profileId}.json`;
      const res = await saveExportedFile(
        filename,
        json,
        'application/json;charset=utf-8'
      );
      if (res.saved) {
        onNotify(`Kısayol profili (${filename}) dışa aktarıldı.`);
      }
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Kısayol profili dışa aktarılamadı.',
        'error'
      );
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const raw = await file.text();
      const result = importShortcutConfigJson(raw);
      if (!result.ok) {
        onNotify(result.error, 'error');
        return;
      }
      onImportConfig(result.config);
      const meta = getShortcutProfileMeta(result.config.profileId);
      if (result.conflicts.length > 0) {
        onNotify(
          `${meta.shortName} profili yüklendi ancak ${result.conflicts.length} kısayol çakışması tespit edildi.`,
          'error'
        );
      } else {
        onNotify(`${meta.shortName} kısayol profili başarıyla içe aktarıldı.`);
      }
    } catch {
      onNotify('Kısayol JSON dosyası okunamadı.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Profile Preset Selector — Connected 3-Segment Radiogroup */}
      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="hm-section-title">
              Kısayol profili
            </h3>
          </div>
          <span className="text-meta text-fg-muted">
            Anında uygulanır · otomatik saklanır
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Kısayol profili seçimi"
          className="hm-choices sm:grid-cols-3"
        >
          {SHORTCUT_PROFILES.map((profile) => {
            const isSelected = config.profileId === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => {
                  setRecordingActionId(null);
                  if (config.profileId !== profile.id || hasCustomOverrides) {
                    onSelectProfile(profile.id);
                    onNotify(
                      `${profile.shortName} kısayol profili etkinleştirildi.`
                    );
                  }
                }}
                className="hm-choice justify-between"
              >
                <div className="min-w-0">
                  <span className="block text-ui font-semibold text-fg">
                    {profile.name}
                  </span>
                  <p className="mt-1 text-meta leading-relaxed text-fg-muted">
                    {profile.description}
                  </p>
                </div>
                {isSelected && (
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-icon" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Conflict Banner (if any) */}
      {conflicts.length > 0 && (
        <div
          role="alert"
          className="hm-note hm-note-danger"
        >
          <AlertTriangle aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">
              {conflicts.length} kısayol çakışması tespit edildi
            </p>
            <ul className="space-y-0.5">
              {conflicts.map((c) => (
                <li key={c.combo}>
                  <kbd className="hm-kbd">
                    {c.combo}
                  </kbd>{' '}
                  →{' '}
                  {c.actions
                    .map((id) => getShortcutActionMeta(id).label)
                    .join(' · ')}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* 3. Filter & Connected JSON Import / Export / Reset Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Eylem veya tuş kombinasyonu ara... (örn. F8, Terim, TM)"
            aria-label="Kısayollarda ara"
            className="hm-field w-full pl-8 pr-8"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Aramayı temizle"
              className="hm-btn hm-btn-icon hm-btn-sm absolute right-1 top-1/2 -translate-y-1/2"
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="inline-flex flex-wrap items-center gap-1">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
            aria-label="Kısayol profili JSON içe aktar"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="hm-btn"
          >
            <Upload aria-hidden="true" />
            <span>JSON İçe Aktar</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportJson()}
            className="hm-btn"
          >
            <Download aria-hidden="true" />
            <span>JSON Dışa Aktar</span>
          </button>

          <button
            type="button"
            disabled={!hasCustomOverrides}
            onClick={() => {
              setRecordingActionId(null);
              onResetOverrides();
              onNotify(
                `${activeProfileMeta.shortName} profili varsayılan kısayollarına sıfırlandı.`,
                'info'
              );
            }}
            className="hm-btn"
          >
            <RotateCcw aria-hidden="true" />
            <span>Varsayılana Sıfırla</span>
          </button>
        </div>
      </div>

      {/* 4. Hairline-Divided Interactive Actions Table */}
      <div className="space-y-6">
        {groupedActions.length === 0 ? (
          <div className="py-10 text-center text-ui text-fg-muted">
            &ldquo;{query}&rdquo; ile eşleşen kısayol eylemi bulunamadı.
          </div>
        ) : (
          groupedActions.map((group) => (
            <div key={group.category}>
              <div className="flex items-center justify-between pb-1">
                <span className="hm-section-title">
                  {group.label}
                </span>
                <span className="text-meta tabular-nums text-fg-muted">
                  {group.items.length} eylem
                </span>
              </div>

              <div className="divide-y divide-line-subtle">
                {group.items.map((action) => {
                  const activeCombo = bindings[action.id] ?? '';
                  const defaultCombo = presetBindings[action.id];
                  const isOverridden =
                    config.overrides[action.id] !== undefined &&
                    activeCombo !== defaultCombo;
                  const actionConflicts = getConflictsForAction(
                    bindings,
                    action.id
                  );
                  const hasConflict = actionConflicts.length > 0;
                  const isRecording = recordingActionId === action.id;

                  return (
                    <div
                      key={action.id}
                      className={`ui-transition flex flex-wrap items-center justify-between gap-3 px-1 py-2 ${
                        hasConflict
                          ? 'bg-danger-soft'
                          : isRecording
                            ? 'bg-accent-row'
                            : 'hover:bg-subtle'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-ui font-medium text-fg">
                            {action.label}
                          </span>
                          <span className="text-meta text-fg-subtle">
                            {action.scope}
                          </span>
                          {isOverridden && (
                            <span className="text-meta font-semibold text-accent-fg">
                              · Özel
                            </span>
                          )}
                          {hasConflict && (
                            <span
                              className="inline-flex items-center gap-1 text-meta font-semibold text-danger-fg"
                              title={`Çakıştığı eylem: ${actionConflicts
                                .map((id) => getShortcutActionMeta(id).label)
                                .join(', ')}`}
                            >
                              <AlertTriangle className="h-3 w-3" />
                              Çakışma
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-meta leading-snug text-fg-muted">
                          {action.description}
                        </p>
                      </div>

                      <div
                        className="flex shrink-0 items-center gap-1.5"
                        data-shortcut-recorder="true"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setRecordingActionId(isRecording ? null : action.id)
                          }
                          title={
                            isRecording
                              ? 'Yeni tuş kombinasyonuna basın (Esc: iptal, Backspace: temizle)'
                              : 'Kısayolu değiştirmek için tıklayın'
                          }
                          className={`hm-btn min-w-[138px] text-meta ${
                            isRecording
                              ? 'bg-accent-soft text-accent-fg ring-2 ring-accent-ring'
                              : 'hm-btn-tonal'
                          }`}
                        >
                          {isRecording ? (
                            <span>Tuşa basın… (Esc)</span>
                          ) : (
                            <KeyCapPill combo={activeCombo} />
                          )}
                        </button>

                        {isOverridden && (
                          <button
                            type="button"
                            onClick={() => {
                              setRecordingActionId(null);
                              onUpdateOverride(action.id, defaultCombo);
                              onNotify(
                                `"${action.label}" varsayılana (${defaultCombo}) döndürüldü.`,
                                'info'
                              );
                            }}
                            title={`Varsayılana döndür (${defaultCombo})`}
                            aria-label={`${action.label} kısayolunu varsayılana döndür`}
                            className="hm-btn hm-btn-icon"
                          >
                            <RotateCcw aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      <p className="text-meta leading-relaxed text-fg-subtle">
        İpucu: Bir eylemin kısayoluna tıkladıktan sonra istediğiniz tuş
        kombinasyonuna basarak anında atayabilirsiniz. <kbd className="hm-kbd">Esc</kbd>{' '}
        kaydı iptal eder, <kbd className="hm-kbd">Backspace</kbd>{' '}
        kısayolu kaldırır.
      </p>
    </div>
  );
}
