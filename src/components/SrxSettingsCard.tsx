import { useRef, useState } from 'react';
import { CheckCircle2, FileCode2, Trash2, Upload } from 'lucide-react';
import {
  BUILT_IN_SRX_RULESET,
  loadStoredSrxState,
  parseSrxXml,
  saveStoredSrxState,
  type StoredSrxState,
} from '../utils/srxSegmentation';

interface SrxSettingsCardProps {
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info') => void;
}

/**
 * Self-contained SRX 2.0 Segmentation settings card allowing users to switch
 * between Hermes's built-in Turkish/English abbreviation rules and their own
 * imported `.srx` (SRX 2.0 XML) ruleset.
 */
export function SrxSettingsCard({ onNotify }: SrxSettingsCardProps) {
  const [srxState, setSrxState] = useState<StoredSrxState>(() =>
    loadStoredSrxState()
  );
  const inputRef = useRef<HTMLInputElement | null>(null);

  const persist = (next: StoredSrxState) => {
    setSrxState(next);
    saveStoredSrxState(next);
  };

  const handleImportSrxFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const xml = await file.text();
      const parsed = parseSrxXml(xml, file.name);
      const totalRules = parsed.languageRules.reduce(
        (sum, lr) => sum + lr.rules.length,
        0
      );
      persist({ activeMode: 'custom', customRuleset: parsed });
      onNotify(
        `SRX 2.0 kuralları yüklendi: "${file.name}" (${parsed.languageRules.length} dil grubu, ${totalRules} kural).`
      );
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'SRX 2.0 dosyası ayrıştırılamadı.',
        'error'
      );
    }
  };

  const handleClearCustom = () => {
    persist({ activeMode: 'builtin', customRuleset: null });
    onNotify('Özel SRX kuralları kaldırıldı; yerleşik TR+EN kuralları aktif.', 'info');
  };

  const customRuleCount = srxState.customRuleset
    ? srxState.customRuleset.languageRules.reduce(
        (sum, lr) => sum + lr.rules.length,
        0
      )
    : 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="hm-section-title">
              SRX 2.0 cümle segmentasyon motoru
            </h3>
          </div>
          <p className="mt-1 text-meta leading-relaxed text-fg-muted">
            <code>.txt</code>, <code>.docx</code> ve <code>.md</code> içe
            aktarımlarında cümle bölme kurallarını yönetir. Yerleşik kural seti
            Türkçe/İngilizce kısaltmaları (<code>Dr.</code>, <code>Prof.</code>,{' '}
            <code>Doç.</code>, <code>Av.</code>, <code>vb.</code>,{' '}
            <code>örn.</code>, <code>e.g.</code>, <code>Fig.</code>) ve ondalık
            sayıları (<code>3.14</code>) bölmez.
          </p>
        </div>

        <div>
          <input
            ref={inputRef}
            type="file"
            accept=".srx,.xml"
            onChange={(e) => void handleImportSrxFile(e)}
            className="hidden"
            aria-label="SRX 2.0 XML dosyası yükle"
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="hm-btn hm-btn-tonal hm-btn-sm"
          >
            <Upload aria-hidden="true" />
            .srx Dosyası Yükle
          </button>
        </div>
      </div>

      <div className="hm-choices sm:grid-cols-2">
        <button
          type="button"
          onClick={() => persist({ ...srxState, activeMode: 'builtin' })}
          aria-pressed={srxState.activeMode === 'builtin'}
          className="hm-choice"
        >
          <CheckCircle2
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              srxState.activeMode === 'builtin'
                ? 'text-accent-icon'
                : 'text-fg-subtle'
            }`}
          />
          <div className="min-w-0">
            <div className="text-ui font-semibold text-fg">
              {BUILT_IN_SRX_RULESET.name}
            </div>
            <p className="mt-0.5 text-meta text-fg-muted">
              Türkçe + İngilizce kısaltma istisnaları ve sayı koruması
            </p>
          </div>
        </button>

        {srxState.customRuleset ? (
          <div
            className={`hm-choice justify-between ${
              srxState.activeMode === 'custom'
                ? 'bg-accent-soft ring-[1.5px] ring-inset ring-accent-icon'
                : ''
            }`}
          >
            <button
              type="button"
              onClick={() => persist({ ...srxState, activeMode: 'custom' })}
              aria-pressed={srxState.activeMode === 'custom'}
              className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
            >
              <FileCode2
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  srxState.activeMode === 'custom'
                    ? 'text-accent-icon'
                    : 'text-fg-subtle'
                }`}
              />
              <div className="min-w-0">
                <div className="truncate text-ui font-semibold text-fg">
                  {srxState.customRuleset.fileName ?? srxState.customRuleset.name}
                </div>
                <p className="mt-0.5 text-meta tabular-nums text-fg-muted">
                  Özel SRX 2.0 · {srxState.customRuleset.languageRules.length} dil
                  grubu, {customRuleCount} kural
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={handleClearCustom}
              title="Özel SRX dosyasını kaldır"
              aria-label="Özel SRX dosyasını kaldır"
              className="hm-btn hm-btn-icon hm-btn-sm hover:bg-danger-soft hover:text-danger-fg"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center px-3 text-meta text-fg-subtle">
            Özel SRX 2.0 XML dosyası yüklendiğinde buradan varsayılan kural seti
            olarak seçilebilir.
          </div>
        )}
      </div>
    </div>
  );
}
