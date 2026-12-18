import { useRef, useState } from 'react';
import {
  ArrowRight,
  Ban,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  FileSpreadsheet,
  Plus,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  TERM_DOMAINS,
  type GlossaryTerm,
  type TermDomain,
} from '../types/qa';
import { parseGlossaryText } from '../utils/glossary';

interface GlossaryPanelProps {
  isOpen?: boolean;
  onToggle?: () => void;
  fullPage?: boolean;
  terms: GlossaryTerm[];
  onAddTerm: (term: Omit<GlossaryTerm, 'id'>) => void;
  onDeleteTerm: (id: string) => void;
  onToggleForbidden: (id: string) => void;
  onClearTerms: () => void;
  onBulkAddTerms: (terms: GlossaryTerm[]) => void;
  onImportCsv: (file: File) => void;
  onExportCsv: () => void;
  onImportTbx: (file: File) => void;
  onExportTbx: () => void;
}

const DOMAIN_BADGE_CLASSES: Record<TermDomain, string> = {
  Genel: 'border-line bg-subtle text-fg-secondary',
  Hukuk: 'border-warning-border bg-warning-soft text-warning-fg',
  Teknik: 'border-cyan-border bg-cyan-soft text-cyan-fg',
  Oyun: 'border-fuchsia-border bg-fuchsia-soft text-fuchsia-fg',
  Akademik: 'border-accent-border bg-accent-soft text-accent-fg',
  Tıp: 'border-success-border bg-success-soft text-success-fg',
};

export function GlossaryPanel({
  isOpen = true,
  onToggle,
  fullPage = false,
  terms,
  onAddTerm,
  onDeleteTerm,
  onToggleForbidden,
  onClearTerms,
  onBulkAddTerms,
  onImportCsv,
  onExportCsv,
  onImportTbx,
  onExportTbx,
}: GlossaryPanelProps) {
  const [sourceInput, setSourceInput] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [domainInput, setDomainInput] = useState<TermDomain>('Genel');
  const [noteInput, setNoteInput] = useState('');
  const [forbiddenInput, setForbiddenInput] = useState(false);

  const [showQuickText, setShowQuickText] = useState(false);
  const [quickRawText, setQuickRawText] = useState('');

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const tbxInputRef = useRef<HTMLInputElement | null>(null);

  const forbiddenCount = terms.filter((t) => t.forbidden).length;
  const expanded = fullPage || isOpen;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const src = sourceInput.trim();
    const tgt = targetInput.trim();
    if (!tgt || (!src && !forbiddenInput)) return;

    onAddTerm({
      source: src,
      target: tgt,
      domain: domainInput,
      note: noteInput.trim() || undefined,
      forbidden: forbiddenInput,
    });

    setSourceInput('');
    setTargetInput('');
    setNoteInput('');
    setForbiddenInput(false);
  };

  const handleQuickImport = () => {
    const parsed = parseGlossaryText(quickRawText);
    if (parsed.terms.length > 0) {
      onBulkAddTerms(
        parsed.terms.map((t, idx) => ({
          ...t,
          id: `quick-${Date.now()}-${idx}`,
          domain: domainInput,
        }))
      );
      setQuickRawText('');
      setShowQuickText(false);
    }
  };

  return (
    <section className={fullPage ? 'space-y-6' : 'border-b border-line-subtle bg-surface'}>
      {/* Hidden File Inputs for CSV & TBX */}
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportCsv(f);
          e.target.value = '';
        }}
        className="hidden"
        aria-label="CSV terimce dosyası içe aktar"
      />
      <input
        ref={tbxInputRef}
        type="file"
        accept=".tbx,.xml"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportTbx(f);
          e.target.value = '';
        }}
        className="hidden"
        aria-label="TBX terimce dosyası içe aktar"
      />

      {/* Header */}
      {fullPage ? (
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line-subtle pb-4">
          <div>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h2 className="font-heading text-xl font-bold text-fg">
                Gelişmiş Terimce (Termbase)
              </h2>
              <span className="text-[13px] font-medium tabular-nums text-fg-muted">
                {terms.length} terim
                {forbiddenCount > 0 && (
                  <span className="ml-2 font-semibold text-danger-fg">
                    · {forbiddenCount} yasaklı
                  </span>
                )}
              </span>
            </div>
            <p className="mt-1 text-[13px] text-fg-muted">
              Alan etiketi, kullanım notu, yasaklı terim koruması ve CSV / TBX
              içe ve dışa aktarma
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle text-xs">
              <button
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-fg-secondary hover:bg-subtle hover:text-fg"
              >
                <Upload className="h-3.5 w-3.5 text-accent-icon" />
                CSV İçe Aktar
              </button>
              <button
                type="button"
                disabled={terms.length === 0}
                onClick={onExportCsv}
                className="ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-fg-secondary hover:bg-subtle hover:text-fg disabled:opacity-40"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-fg-muted" />
                CSV Dışa Aktar
              </button>
              <button
                type="button"
                onClick={() => tbxInputRef.current?.click()}
                className="ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-fg-secondary hover:bg-subtle hover:text-fg"
              >
                <Upload className="h-3.5 w-3.5 text-accent-icon" />
                TBX İçe Aktar
              </button>
              <button
                type="button"
                disabled={terms.length === 0}
                onClick={onExportTbx}
                className="ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-fg-secondary hover:bg-subtle hover:text-fg disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5 text-fg-muted" />
                TBX Dışa Aktar
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowQuickText((v) => !v)}
              className="ui-transition inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-secondary hover:bg-subtle hover:text-fg"
            >
              <FileCode2 className="h-3.5 w-3.5 text-accent-icon" />
              {showQuickText ? 'Toplu metni gizle' : 'Toplu ekle (=)'}
            </button>

            {terms.length > 0 && (
              <button
                type="button"
                onClick={onClearTerms}
                className="ui-transition inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-fg-muted hover:text-danger-fg"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Tümünü sil
              </button>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={onToggle}
          className="ui-transition flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-subtle"
          aria-expanded={expanded}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <BookOpen className="h-4 w-4 text-accent-icon" />
            <span className="font-heading text-[15px] font-semibold text-fg">
              Gelişmiş Terimce (Termbase)
            </span>
            <span className="text-xs font-medium tabular-nums text-fg-muted">
              {terms.length} terim
            </span>
            {forbiddenCount > 0 && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-danger-fg">
                <Ban className="h-3 w-3" />
                {forbiddenCount} yasaklı
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-fg-muted">
            <span>{expanded ? 'Gizle' : 'Yönet'}</span>
            {expanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </div>
        </button>
      )}

      {/* Expandable Body */}
      {expanded && (
        <div className={fullPage ? 'space-y-6' : 'space-y-5 border-t border-line-subtle p-5'}>
          {!fullPage && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex overflow-hidden rounded-control border border-line bg-surface divide-x divide-line-subtle text-xs">
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-fg-secondary hover:bg-subtle"
                >
                  <Upload className="h-3.5 w-3.5 text-accent-icon" />
                  CSV İçe Aktar
                </button>
                <button
                  type="button"
                  disabled={terms.length === 0}
                  onClick={onExportCsv}
                  className="ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-fg-secondary hover:bg-subtle disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-fg-muted" />
                  CSV Dışa Aktar
                </button>
                <button
                  type="button"
                  onClick={() => tbxInputRef.current?.click()}
                  className="ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-fg-secondary hover:bg-subtle"
                >
                  <Upload className="h-3.5 w-3.5 text-accent-icon" />
                  TBX İçe Aktar
                </button>
                <button
                  type="button"
                  disabled={terms.length === 0}
                  onClick={onExportTbx}
                  className="ui-transition inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-fg-secondary hover:bg-subtle disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5 text-fg-muted" />
                  TBX Dışa Aktar
                </button>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowQuickText((v) => !v)}
                  className="ui-transition inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-secondary hover:bg-subtle"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-accent-icon" />
                  {showQuickText ? 'Toplu metni gizle' : 'Toplu ekle (=)'}
                </button>
                {terms.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearTerms}
                    className="ui-transition inline-flex items-center gap-1 text-xs font-medium text-fg-muted hover:text-danger-fg"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Tümünü sil
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Add New Term Form — Clean Hairline-Separated Row */}
          <form
            onSubmit={handleSubmit}
            className="grid gap-3 border-b border-line-subtle pb-5 md:grid-cols-12"
          >
            <div className="md:col-span-3">
              <label
                htmlFor="term-source-input"
                className="mb-1 block text-xs font-medium text-fg-muted"
              >
                Kaynak terim {forbiddenInput ? '(Opsiyonel)' : '*'}
              </label>
              <input
                id="term-source-input"
                type="text"
                value={sourceInput}
                onChange={(e) => setSourceInput(e.target.value)}
                placeholder="Örn. Dashboard"
                className="w-full rounded-control border border-line bg-input px-2.5 py-2 text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="term-target-input"
                className="mb-1 block text-xs font-medium text-fg-muted"
              >
                {forbiddenInput ? 'Yasaklı hedef ifade *' : 'Hedef terim *'}
              </label>
              <input
                id="term-target-input"
                type="text"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder={
                  forbiddenInput ? 'Örn. çalışma ortamı' : 'Örn. Kontrol Paneli'
                }
                className={`w-full rounded-control border bg-input px-2.5 py-2 text-[13px] text-fg placeholder:text-fg-subtle focus:outline-none focus:ring-2 ${
                  forbiddenInput
                    ? 'border-danger-border focus:border-danger-solid focus:ring-danger-ring'
                    : 'border-line focus:border-accent focus:ring-accent-ring'
                }`}
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="term-domain-select"
                className="mb-1 block text-xs font-medium text-fg-muted"
              >
                Alan etiketi
              </label>
              <select
                id="term-domain-select"
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value as TermDomain)}
                className="w-full rounded-control border border-line bg-input px-2.5 py-2 text-[13px] text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
              >
                {TERM_DOMAINS.map((d) => (
                  <option key={d} value={d} className="bg-elevated text-fg">
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="term-note-input"
                className="mb-1 block text-xs font-medium text-fg-muted"
              >
                Kullanım notu
              </label>
              <input
                id="term-note-input"
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Örn. Yalnızca resmi başlıkta kullanılır..."
                className="w-full rounded-control border border-line bg-input px-2.5 py-2 text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 md:col-span-12">
              <label className="inline-flex cursor-pointer select-none items-center gap-2 text-[13px] text-fg-secondary">
                <input
                  type="checkbox"
                  checked={forbiddenInput}
                  onChange={(e) => setForbiddenInput(e.target.checked)}
                  className="h-3.5 w-3.5 rounded-xs border-line bg-input accent-danger-solid"
                />
                <ShieldAlert className="h-3.5 w-3.5 text-danger-icon" />
                <span>
                  <strong className="font-semibold text-danger-fg">Yasaklı Terim (Forbidden)</strong>{' '}
                  — hedef metinde geçerse Kritik hata ver
                </span>
              </label>

              <button
                type="submit"
                disabled={!targetInput.trim() || (!sourceInput.trim() && !forbiddenInput)}
                className="ui-transition inline-flex items-center gap-1.5 rounded-control bg-accent px-4 py-1.5 text-[13px] font-semibold text-on-accent hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Terim Ekle
              </button>
            </div>
          </form>

          {/* Optional Quick Bulk Text Paste */}
          {showQuickText && (
            <div className="border-b border-line-subtle pb-5">
              <label
                htmlFor="glossary-quick-textarea"
                className="mb-1.5 block text-[13px] font-medium text-fg-secondary"
              >
                Toplu hızlı ekleme (Her satıra{' '}
                <code className="text-accent-fg">kaynak = hedef</code>)
              </label>
              <textarea
                id="glossary-quick-textarea"
                rows={3}
                value={quickRawText}
                onChange={(e) => setQuickRawText(e.target.value)}
                placeholder={`Dashboard = Kontrol Paneli\nWorkspace = Çalışma Alanı`}
                className="w-full rounded-control border border-line bg-input p-2.5 font-mono text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring"
              />
              <div className="mt-2.5 flex justify-end">
                <button
                  type="button"
                  onClick={handleQuickImport}
                  className="ui-transition rounded-control bg-accent px-3.5 py-1.5 text-[13px] font-semibold text-on-accent hover:bg-accent-hover"
                >
                  Satırları Terimceye Ekle
                </button>
              </div>
            </div>
          )}

          {/* Termbase Entries Table (Hairline Divided — Zero Card Grid) */}
          {terms.length === 0 ? (
            <p className="py-12 text-center text-[13px] text-fg-muted">
              Henüz terim tanımlanmadı. Yukarıdaki formdan terim ekleyebilir
              veya CSV / TBX dosyası içe aktarabilirsiniz.
            </p>
          ) : (
            <div className="overflow-x-auto border-y border-line-subtle bg-surface">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-subtle/60 text-xs font-semibold text-fg-muted">
                    <th className="px-4 py-3 font-semibold">Kaynak terim</th>
                    <th className="px-4 py-3 font-semibold">Hedef karşılık</th>
                    <th className="w-28 px-3 py-3 font-semibold">Alan</th>
                    <th className="px-4 py-3 font-semibold">Kullanım notu</th>
                    <th className="w-24 px-3 py-3 text-right font-semibold">
                      İşlem
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {terms.map((term) => (
                    <tr
                      key={term.id}
                      className={`ui-transition ${
                        term.forbidden
                          ? 'bg-danger-soft/45 hover:bg-danger-soft/65'
                          : 'hover:bg-subtle/60'
                      }`}
                    >
                      <td className="px-4 py-3 font-semibold text-fg">
                        <div className="flex items-center gap-2">
                          <span>{term.source || '(Tüm segmentler)'}</span>
                          {term.forbidden && (
                            <span className="inline-flex items-center gap-1 rounded-xs bg-danger-soft px-1.5 py-0.5 text-xs font-semibold text-danger-fg">
                              <Ban className="h-3 w-3" />
                              Yasaklı
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          <ArrowRight className="h-3.5 w-3.5 text-fg-subtle" />
                          <span
                            className={`font-semibold ${
                              term.forbidden
                                ? 'text-danger-fg line-through'
                                : 'text-success-fg'
                            }`}
                          >
                            {term.target}
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex rounded-xs border px-1.5 py-0.5 text-xs font-medium ${DOMAIN_BADGE_CLASSES[term.domain]}`}
                        >
                          {term.domain}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-fg-muted">
                        {term.note || '—'}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onToggleForbidden(term.id)}
                            title={
                              term.forbidden
                                ? 'Onaylı terim yap'
                                : 'Yasaklı terim olarak işaretle'
                            }
                            className={`ui-transition rounded-xs p-1.5 ${
                              term.forbidden
                                ? 'text-danger-fg hover:bg-danger-soft-hover'
                                : 'text-fg-subtle hover:bg-subtle-hover hover:text-danger-fg'
                            }`}
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTerm(term.id)}
                            aria-label="Terimi sil"
                            className="ui-transition rounded-xs p-1.5 text-fg-subtle hover:bg-danger-soft hover:text-danger-fg"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
