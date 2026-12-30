import { useRef, useState } from 'react';
import {
  Ban,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  FileSpreadsheet,
  Plus,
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
    <section className={fullPage ? 'hm-page space-y-5' : 'border-b border-line-subtle bg-surface'}>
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
        <div className="hm-page-head">
          <div>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h2 className="hm-page-title">
                Sözlükçe
              </h2>
              <span className="text-ui font-medium tabular-nums text-fg-muted">
                {terms.length} terim
                {forbiddenCount > 0 && (
                  <span className="ml-1 text-danger-fg">
                    · {forbiddenCount} yasaklı
                  </span>
                )}
              </span>
            </div>
            <p className="hm-page-desc">
              Editörde vurgulanan ve QA denetiminde aranan onaylı ve yasaklı
              terimler.
            </p>
          </div>

          <div className="-mx-2.5 flex flex-wrap items-center gap-1">
            <div className="inline-flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="hm-btn"
              >
                <Upload aria-hidden="true" />
                CSV İçe Aktar
              </button>
              <button
                type="button"
                disabled={terms.length === 0}
                onClick={onExportCsv}
                className="hm-btn"
              >
                <FileSpreadsheet aria-hidden="true" />
                CSV Dışa Aktar
              </button>
              <button
                type="button"
                onClick={() => tbxInputRef.current?.click()}
                className="hm-btn"
              >
                <Upload aria-hidden="true" />
                TBX İçe Aktar
              </button>
              <button
                type="button"
                disabled={terms.length === 0}
                onClick={onExportTbx}
                className="hm-btn"
              >
                <Download aria-hidden="true" />
                TBX Dışa Aktar
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowQuickText((v) => !v)}
              className="hm-btn"
            >
              <FileCode2 aria-hidden="true" />
              {showQuickText ? 'Toplu metni gizle' : 'Toplu ekle (=)'}
            </button>

            {terms.length > 0 && (
              <button
                type="button"
                onClick={onClearTerms}
                className="hm-btn hm-btn-danger"
              >
                <Trash2 aria-hidden="true" />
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
            <span className="text-[15px] font-semibold text-fg">
              Gelişmiş Terimce (Termbase)
            </span>
            <span className="text-meta font-medium tabular-nums text-fg-muted">
              {terms.length} terim
            </span>
            {forbiddenCount > 0 && (
              <span className="inline-flex items-center gap-1 text-meta font-semibold tabular-nums text-danger-fg">
                <Ban aria-hidden="true" />
                {forbiddenCount} yasaklı
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-meta text-fg-muted">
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
        <div className={fullPage ? 'space-y-5' : 'space-y-5 border-t border-line-subtle p-5'}>
          {!fullPage && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="hm-btn"
                >
                  <Upload aria-hidden="true" />
                  CSV İçe Aktar
                </button>
                <button
                  type="button"
                  disabled={terms.length === 0}
                  onClick={onExportCsv}
                  className="hm-btn"
                >
                  <FileSpreadsheet aria-hidden="true" />
                  CSV Dışa Aktar
                </button>
                <button
                  type="button"
                  onClick={() => tbxInputRef.current?.click()}
                  className="hm-btn"
                >
                  <Upload aria-hidden="true" />
                  TBX İçe Aktar
                </button>
                <button
                  type="button"
                  disabled={terms.length === 0}
                  onClick={onExportTbx}
                  className="hm-btn"
                >
                  <Download aria-hidden="true" />
                  TBX Dışa Aktar
                </button>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowQuickText((v) => !v)}
                  className="hm-btn"
                >
                  <FileCode2 aria-hidden="true" />
                  {showQuickText ? 'Toplu metni gizle' : 'Toplu ekle (=)'}
                </button>
                {terms.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearTerms}
                    className="hm-btn hm-btn-danger"
                  >
                    <Trash2 aria-hidden="true" />
                    Tümünü sil
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Add New Term Form — Clean Hairline-Separated Row */}
          <form
            onSubmit={handleSubmit}
            className="grid gap-3 pb-1 md:grid-cols-12"
          >
            <div className="md:col-span-3">
              <label
                htmlFor="term-source-input"
                className="hm-label"
              >
                Kaynak terim {forbiddenInput ? '(Opsiyonel)' : '*'}
              </label>
              <input
                id="term-source-input"
                type="text"
                value={sourceInput}
                onChange={(e) => setSourceInput(e.target.value)}
                placeholder="Örn. Dashboard"
                className="hm-field w-full"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="term-target-input"
                className="hm-label"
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
                className="hm-field w-full"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="term-domain-select"
                className="hm-label"
              >
                Alan etiketi
              </label>
              <select
                id="term-domain-select"
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value as TermDomain)}
                className="hm-field w-full"
              >
                {TERM_DOMAINS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="term-note-input"
                className="hm-label"
              >
                Kullanım notu
              </label>
              <input
                id="term-note-input"
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Örn. Yalnızca resmi başlıkta kullanılır..."
                className="hm-field w-full"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 md:col-span-12">
              <label className="inline-flex cursor-pointer select-none items-center gap-2 text-ui text-fg-secondary">
                <input
                  type="checkbox"
                  checked={forbiddenInput}
                  onChange={(e) => setForbiddenInput(e.target.checked)}
                  className="hm-check accent-danger-solid"
                />
                <span>
                  <strong className="font-medium text-fg">Yasaklı terim</strong>{' '}
                  — hedefte geçerse kritik hata ver
                </span>
              </label>

              <button
                type="submit"
                disabled={!targetInput.trim() || (!sourceInput.trim() && !forbiddenInput)}
                className="hm-btn hm-btn-primary"
              >
                <Plus aria-hidden="true" />
                Terim Ekle
              </button>
            </div>
          </form>

          {/* Optional Quick Bulk Text Paste */}
          {showQuickText && (
            <div>
              <label
                htmlFor="glossary-quick-textarea"
                className="hm-label"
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
                className="hm-field w-full font-mono"
              />
              <div className="mt-2.5 flex justify-end">
                <button
                  type="button"
                  onClick={handleQuickImport}
                  className="hm-btn hm-btn-primary"
                >
                  Satırları Terimceye Ekle
                </button>
              </div>
            </div>
          )}

          {/* Termbase Entries Table (Hairline Divided — Zero Card Grid) */}
          {terms.length === 0 ? (
            <p className="py-12 text-center text-ui text-fg-muted">
              Henüz terim tanımlanmadı. Yukarıdaki formdan terim ekleyebilir
              veya CSV / TBX dosyası içe aktarabilirsiniz.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="hm-table">
                <thead>
                  <tr>
                    <th>Kaynak terim</th>
                    <th>Hedef karşılık</th>
                    <th className="w-28">Alan</th>
                    <th>Kullanım notu</th>
                    <th className="w-24 text-right">
                      İşlem
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {terms.map((term) => (
                    <tr
                      key={term.id}
                      className="group"
                    >
                      <td className="font-medium text-fg">
                        <div className="flex items-center gap-2">
                          <span>{term.source || '(Tüm segmentler)'}</span>
                          {term.forbidden && (
                            <span className="inline-flex items-center gap-1 text-meta font-medium text-danger-fg">
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                              Yasaklı
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span
                          className={
                            term.forbidden
                              ? 'text-danger-fg line-through'
                              : 'text-fg'
                          }
                        >
                          {term.target}
                        </span>
                      </td>
                      <td>
                        {term.domain}
                      </td>
                      <td className="text-meta text-fg-muted">
                        {term.note || '—'}
                      </td>
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onToggleForbidden(term.id)}
                            title={
                              term.forbidden
                                ? 'Onaylı terim yap'
                                : 'Yasaklı terim olarak işaretle'
                            }
                            className={`hm-btn hm-btn-icon hm-btn-sm ${
                              term.forbidden ? 'hm-btn-danger' : ''
                            }`}
                          >
                            <Ban aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTerm(term.id)}
                            aria-label="Terimi sil"
                            className="hm-btn hm-btn-icon hm-btn-sm hover:bg-danger-soft hover:text-danger-fg"
                          >
                            <Trash2 aria-hidden="true" />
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
