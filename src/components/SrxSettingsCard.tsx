import { useRef, useState } from 'react';
import { CheckCircle2, FileCode2, Scissors, Trash2, Upload } from 'lucide-react';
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
    <div className="rounded-card border border-line-subtle bg-subtle p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Scissors className="h-4 w-4 text-accent-icon" />
            <span className="font-heading text-sm font-semibold text-fg">
              SRX 2.0 Cümle Segmentasyon Motoru
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-fg-muted">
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
            className="inline-flex items-center gap-1.5 rounded-control border border-accent-border bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent-fg transition hover:bg-accent-soft-hover"
          >
            <Upload className="h-3.5 w-3.5" />
            .srx Dosyası Yükle
          </button>
        </div>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => persist({ ...srxState, activeMode: 'builtin' })}
          className={`flex items-start gap-2.5 rounded-control border p-3 text-left transition ${
            srxState.activeMode === 'builtin'
              ? 'border-accent-border bg-surface ring-1 ring-accent-border'
              : 'border-line-subtle bg-surface/60 opacity-80 hover:opacity-100'
          }`}
        >
          <CheckCircle2
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              srxState.activeMode === 'builtin'
                ? 'text-accent-icon'
                : 'text-fg-subtle'
            }`}
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-fg">
              {BUILT_IN_SRX_RULESET.name}
            </div>
            <p className="mt-0.5 text-[11px] text-fg-muted">
              Türkçe + İngilizce kısaltma istisnaları ve sayı koruması
            </p>
          </div>
        </button>

        {srxState.customRuleset ? (
          <div
            className={`flex items-start justify-between gap-2 rounded-control border p-3 transition ${
              srxState.activeMode === 'custom'
                ? 'border-accent-border bg-surface ring-1 ring-accent-border'
                : 'border-line-subtle bg-surface/60 opacity-80 hover:opacity-100'
            }`}
          >
            <button
              type="button"
              onClick={() => persist({ ...srxState, activeMode: 'custom' })}
              className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
            >
              <FileCode2
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  srxState.activeMode === 'custom'
                    ? 'text-success-icon'
                    : 'text-fg-subtle'
                }`}
              />
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-fg">
                  {srxState.customRuleset.fileName ?? srxState.customRuleset.name}
                </div>
                <p className="mt-0.5 text-[11px] text-fg-muted">
                  Özel SRX 2.0 • {srxState.customRuleset.languageRules.length} dil
                  grubu, {customRuleCount} kural
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={handleClearCustom}
              title="Özel SRX dosyasını kaldır"
              aria-label="Özel SRX dosyasını kaldır"
              className="rounded-xs p-1 text-fg-muted hover:bg-danger-soft hover:text-danger-fg"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center rounded-control border border-dashed border-line bg-surface/40 px-3 py-2.5 text-xs text-fg-subtle">
            Özel SRX 2.0 XML dosyası yüklendiğinde buradan varsayılan kural seti
            olarak seçilebilir.
          </div>
        )}
      </div>
    </div>
  );
}
