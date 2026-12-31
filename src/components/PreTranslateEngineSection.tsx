import { useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Languages, Loader2, Lock, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { getDeeplUsage } from '../services/deeplService';
import type { ApiKeyStatus, PreTranslateEngine } from '../types/qa';

interface PreTranslateEngineSectionProps {
  engine: PreTranslateEngine;
  onEngineChange: (engine: PreTranslateEngine) => void;
  keyStatus: ApiKeyStatus;
  keyDraft: string;
  onKeyDraftChange: (key: string) => void;
  /** Stores the draft in the keychain; answers whether it did. */
  onSaveKey: () => Promise<boolean>;
  onDeleteKey: () => Promise<void>;
}

const ENGINES = [
  {
    id: 'ai',
    label: 'Seçili AI sağlayıcı',
    description: 'Bellek, terimce ve üslup profilini dikkate alır.',
    icon: Sparkles,
  },
  {
    id: 'deepl',
    label: 'DeepL',
    description: 'Hızlı makine çevirisi. Belleğinizi ve terimcenizi kullanmaz.',
    icon: Languages,
  },
] as const;

/** DeepL reports this limit for plans without one. */
const NO_LIMIT = 1_000_000_000_000;
const count = (n: number) => n.toLocaleString('tr-TR');

/** Chooses what pre-translates, and holds the DeepL key. */
export function PreTranslateEngineSection({
  engine,
  onEngineChange,
  keyStatus,
  keyDraft,
  onKeyDraftChange,
  onSaveKey,
  onDeleteKey,
}: PreTranslateEngineSectionProps) {
  const [isReplacing, setIsReplacing] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [check, setCheck] = useState<{ ok: boolean; message: string } | null>(null);

  const run = async (work: () => Promise<unknown>) => {
    setIsBusy(true);
    setCheck(null);
    try {
      await work();
    } finally {
      setIsBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      if (keyDraft.trim() && (await onSaveKey())) setIsReplacing(false);
    });
  const test = () =>
    run(async () => {
      try {
        const { characterCount, characterLimit } = await getDeeplUsage();
        const limit = characterLimit >= NO_LIMIT ? '' : ` / ${count(characterLimit)}`;
        setCheck({
          ok: true,
          message: `DeepL bağlantısı çalışıyor. Bu dönem kullanılan: ${count(characterCount)}${limit} karakter.`,
        });
      } catch (err) {
        setCheck({
          ok: false,
          message: err instanceof Error ? err.message : 'DeepL bağlantısı denenemedi.',
        });
      }
    });

  return (
    <section className="space-y-4 py-5">
      <div>
        <h3 className="hm-section-title">Ön çeviri motoru</h3>
        <p className="mt-0.5 text-meta text-fg-muted">
          Yapay zekâ denetimi her zaman yukarıdaki AI sağlayıcıyla yapılır.
        </p>
      </div>
      <div
        role="radiogroup"
        aria-label="Ön çeviri motoru"
        className="hm-choices sm:grid-cols-2"
      >
        {ENGINES.map(({ id, label, description, icon: Icon }) => {
          const isSelected = engine === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onEngineChange(id)}
              className="hm-choice justify-between"
            >
              <span className="flex items-start gap-2.5">
                <Icon
                  aria-hidden="true"
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    isSelected ? 'text-accent-icon' : 'text-fg-muted'
                  }`}
                />
                <span>
                  <span className="block text-ui font-semibold text-fg">{label}</span>
                  <span className="mt-0.5 block text-meta leading-snug text-fg-muted">
                    {description}
                  </span>
                </span>
              </span>
              {isSelected && (
                <Check
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-accent-icon"
                />
              )}
            </button>
          );
        })}
      </div>

      {engine === 'deepl' && (
        <div className="space-y-2">
          {keyStatus.hasKey && !isReplacing ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto text-ui text-fg-secondary">
                DeepL API anahtarı kayıtlı{' '}
                <span className="font-mono text-meta">{keyStatus.maskedHint}</span>
              </span>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void test()}
                className="hm-btn hm-btn-tonal"
              >
                {isBusy ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw aria-hidden="true" />
                )}
                Bağlantıyı test et
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setIsReplacing(true)}
                className="hm-btn"
              >
                Değiştir
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void run(onDeleteKey)}
                className="hm-btn hm-btn-danger"
              >
                <Trash2 aria-hidden="true" />
                Sil
              </button>
            </div>
          ) : (
            <div>
              <label htmlFor="deepl-api-key" className="hm-label">
                DeepL API anahtarı
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="deepl-api-key"
                  type="password"
                  autoComplete="off"
                  value={keyDraft}
                  onChange={(e) => onKeyDraftChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    void save();
                  }}
                  className="hm-field min-w-[200px] flex-1 font-mono"
                />
                <button
                  type="button"
                  disabled={isBusy || !keyDraft.trim()}
                  onClick={() => void save()}
                  className="hm-btn hm-btn-tonal"
                >
                  <Lock aria-hidden="true" />
                  Kasaya kaydet
                </button>
                {isReplacing && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsReplacing(false);
                      onKeyDraftChange('');
                    }}
                    className="hm-btn"
                  >
                    İptal
                  </button>
                )}
              </div>
            </div>
          )}
          <p className="hm-help">
            Ücretsiz ve Pro API anahtarları çalışır. DeepL’e yalnızca çevrilen cümle ile
            önceki iki ve sonraki cümlenin kaynağı gider; NDA modundaki projelerde hiçbir
            şey gönderilmez. Ücretsiz planda DeepL metinleri kendi hizmetini geliştirmek
            için kullanabilir; gizli işlerden önce plan koşullarını kontrol edin.
          </p>
          {check && (
            <p
              role="status"
              className={`hm-note ${check.ok ? 'hm-note-success' : 'hm-note-danger'}`}
            >
              {check.ok ? (
                <CheckCircle2 aria-hidden="true" />
              ) : (
                <AlertCircle aria-hidden="true" />
              )}
              <span>{check.message}</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
