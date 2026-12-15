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
    <section className="overflow-hidden rounded-card border border-line-subtle bg-surface shadow-card">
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
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-card bg-ai-soft text-ai-icon">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-lg font-bold text-fg">
                  Gelişmiş Terimce (Termbase)
                </h2>
                <span className="rounded-badge border border-line-subtle bg-subtle px-2.5 py-0.5 text-xs font-medium tabular-nums text-fg-secondary">
                  {terms.length} terim
                </span>
                {forbiddenCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-badge border border-danger-border bg-danger-soft px-2 py-0.5 text-xs font-medium tabular-nums text-danger-fg">
                    <Ban className="h-3 w-3" />
                    {forbiddenCount} yasaklı
                  </span>
                )}
              </div>
              <p className="text-[13px] text-fg-muted">
                Alan etiketi, kullanım notu, yasaklı terim koruması ve CSV / TBX
                içe–dışa aktarma
              </p>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={onToggle}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-subtle"
          aria-expanded={expanded}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-control bg-ai-soft text-ai-icon">
              <BookOpen className="h-4 w-4" />
            </div>
            <span className="font-heading text-[15px] font-semibold text-fg">
              Gelişmiş Terimce (Termbase)
            </span>
            <span className="rounded-badge border border-line-subtle bg-subtle px-2.5 py-0.5 text-xs font-medium tabular-nums text-fg-secondary">
              {terms.length} terim
            </span>
            {forbiddenCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-badge border border-danger-border bg-danger-soft px-2 py-0.5 text-xs font-medium tabular-nums text-danger-fg">
                <Ban className="h-3 w-3" />
                {forbiddenCount} yasaklı
              </span>
            )}
            <span className="hidden text-xs text-fg-subtle lg:inline">
              Alan etiketi, kullanım notu, yasaklı terim koruması ve CSV/TBX desteği
            </span>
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
        <div className="space-y-4 border-t border-line-subtle bg-subtle p-5">
          {/* Import / Export / Quick-Paste Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-secondary transition hover:border-warning-border hover:bg-subtle-hover"
              >
                <Upload className="h-3.5 w-3.5 text-warning-icon" />
                CSV İçe Aktar
              </button>
              <button
                type="button"
                disabled={terms.length === 0}
                onClick={onExportCsv}
                className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-secondary transition hover:border-warning-border hover:bg-subtle-hover disabled:opacity-40"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-warning-icon" />
                CSV Dışa Aktar
              </button>
              <button
                type="button"
                onClick={() => tbxInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-secondary transition hover:border-ai-border hover:bg-subtle-hover"
              >
                <Upload className="h-3.5 w-3.5 text-ai-icon" />
                TBX İçe Aktar
              </button>
              <button
                type="button"
                disabled={terms.length === 0}
                onClick={onExportTbx}
                className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-secondary transition hover:border-ai-border hover:bg-subtle-hover disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5 text-ai-icon" />
                TBX Dışa Aktar
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowQuickText((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-secondary transition hover:bg-subtle-hover"
              >
                <FileCode2 className="h-3.5 w-3.5 text-accent-icon" />
                {showQuickText ? 'Toplu Metni Gizle' : 'Toplu Ekle (=)'}
              </button>
              {terms.length > 0 && (
                <button
                  type="button"
                  onClick={onClearTerms}
                  className="inline-flex items-center gap-1 text-xs font-medium text-fg-muted transition hover:text-danger-fg"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Tümünü Sil
                </button>
              )}
            </div>
          </div>

          {/* Add New Term Form */}
          <form
            onSubmit={handleSubmit}
            className="grid gap-3 rounded-card border border-line-subtle bg-surface p-4 shadow-xs md:grid-cols-12"
          >
            <div className="md:col-span-3">
              <label
                htmlFor="term-source-input"
                className="mb-1 block text-xs font-medium text-fg-muted"
              >
                Kaynak Terim {forbiddenInput ? '(Opsiyonel)' : '*'}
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
                {forbiddenInput ? 'Yasaklı Hedef İfade *' : 'Hedef Terim *'}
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
                Alan Etiketi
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
                Kullanım Notu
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
                className="inline-flex items-center gap-1.5 rounded-control bg-accent px-3.5 py-1.5 text-[13px] font-semibold text-on-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Terim Ekle
              </button>
            </div>
          </form>

          {/* Optional Quick Bulk Text Paste ("kaynak = hedef") */}
          {showQuickText && (
            <div className="rounded-card border border-line-subtle bg-surface p-4 shadow-xs">
              <label
                htmlFor="glossary-quick-textarea"
                className="mb-1.5 block text-[13px] font-medium text-fg-secondary"
              >
                Toplu Hızlı Ekleme (Her satıra{' '}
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
                  className="rounded-control bg-ai-solid px-3.5 py-1.5 text-[13px] font-semibold text-ai-on-solid transition hover:bg-ai-solid-hover"
                >
                  Satırları Terimceye Ekle
                </button>
              </div>
            </div>
          )}

          {/* Termbase Entries List */}
          {terms.length === 0 ? (
            <p className="rounded-control border border-line-subtle bg-surface p-6 text-center text-[13px] text-fg-muted">
              Henüz terim tanımlanmadı. Yukarıdaki formdan terim ekleyebilir
              veya CSV / TBX dosyası içe aktarabilirsiniz.
            </p>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {terms.map((term) => (
                <div
                  key={term.id}
                  className={`flex flex-col justify-between gap-2 rounded-card border p-3.5 text-[13px] transition ${
                    term.forbidden
                      ? 'border-danger-border bg-danger-soft'
                      : 'border-line-subtle bg-surface shadow-xs hover:border-line'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-xs border px-1.5 py-0.5 text-xs font-semibold ${DOMAIN_BADGE_CLASSES[term.domain]}`}
                        >
                          {term.domain}
                        </span>
                        {term.forbidden && (
                          <span className="inline-flex items-center gap-1 rounded-xs border border-danger-border bg-danger-soft-hover px-1.5 py-0.5 text-xs font-bold text-danger-fg">
                            <Ban className="h-3 w-3" />
                            YASAKLI
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleForbidden(term.id)}
                          title={
                            term.forbidden
                              ? 'Onaylı terim yap'
                              : 'Yasaklı terim olarak işaretle'
                          }
                          className={`rounded-xs p-1 transition ${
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
                          className="rounded-xs p-1 text-fg-subtle transition hover:bg-danger-soft hover:text-danger-fg"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-sm">
                      <span className="font-semibold text-fg">
                        {term.source || '(Tüm segmentler)'}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-accent-icon" />
                      <span
                        className={`font-semibold ${
                          term.forbidden
                            ? 'text-danger-fg line-through'
                            : 'text-success-fg'
                        }`}
                      >
                        {term.target}
                      </span>
                    </div>

                    {term.note && (
                      <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">
                        {term.note}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
