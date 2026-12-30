import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Ban,
  Download,
  FileCode2,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { TermList } from '../hooks/useGlossary';
import { TERM_DOMAINS, type GlossaryTerm, type TermDomain } from '../types/qa';
import { parseGlossaryText } from '../utils/glossary';
import { normalizeForSearch } from '../utils/textNorm';
import { ConfirmDialog } from './ConfirmDialog';

type TermInput = Omit<GlossaryTerm, 'id'>;

interface TermListEditorProps {
  terms: GlossaryTerm[];
  /** Other projects may use the list as well. */
  isShared: boolean;
  moveTargets: TermList[];
  onAdd: (term: TermInput) => void;
  onEdit: (id: string, patch: Partial<TermInput>) => void;
  onDelete: (ids: string[]) => void;
  onAddMany: (terms: GlossaryTerm[]) => void;
  onMove: (ids: string[], toId: string) => void;
  onImport: (file: File, format: 'csv' | 'tbx') => void;
  onExport: (format: 'csv' | 'tbx') => void;
}

const PAGE_SIZE = 150;
const EMPTY_FORM = {
  source: '',
  target: '',
  domain: 'Genel' as TermDomain,
  note: '',
  forbidden: false,
};

export function TermListEditor({
  terms,
  isShared,
  moveTargets,
  onAdd,
  onEdit,
  onDelete,
  onAddMany,
  onMove,
  onImport,
  onExport,
}: TermListEditorProps) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showQuickText, setShowQuickText] = useState(false);
  const [quickText, setQuickText] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const sourceRef = useRef<HTMLInputElement | null>(null);
  const csvRef = useRef<HTMLInputElement | null>(null);
  const tbxRef = useRef<HTMLInputElement | null>(null);

  const set = (patch: Partial<typeof EMPTY_FORM>) =>
    setForm((prev) => ({ ...prev, ...patch }));
  const canSubmit =
    form.target.trim().length > 0 && (form.source.trim().length > 0 || form.forbidden);

  const found = useMemo(() => {
    const wanted = normalizeForSearch(query, 'tr');
    if (!wanted) return terms;
    return terms.filter((t) =>
      normalizeForSearch(`${t.source}\n${t.target}\n${t.note ?? ''}`, 'tr').includes(wanted)
    );
  }, [terms, query]);
  const visible = found.slice(0, limit);
  // What a search hides is never moved or deleted along
  const picked = found.filter((t) => checked.has(t.id)).map((t) => t.id);
  const areAllPicked = found.length > 0 && picked.length === found.length;

  const stopEditing = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const startEditing = (term: GlossaryTerm) => {
    setEditingId(term.id);
    setForm({
      source: term.source,
      target: term.target,
      domain: term.domain,
      note: term.note ?? '',
      forbidden: Boolean(term.forbidden),
    });
    sourceRef.current?.focus();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const term: TermInput = {
      source: form.source.trim(),
      target: form.target.trim(),
      domain: form.domain,
      note: form.note.trim() || undefined,
      forbidden: form.forbidden,
    };
    if (editingId !== null) {
      onEdit(editingId, term);
      stopEditing();
    } else {
      onAdd(term);
      setForm({ ...EMPTY_FORM, domain: form.domain });
      sourceRef.current?.focus();
    }
  };

  const handleQuickImport = () => {
    const parsed = parseGlossaryText(quickText).terms;
    if (parsed.length === 0) return;
    onAddMany(parsed.map((t) => ({ ...t, domain: form.domain })));
    setQuickText('');
    setShowQuickText(false);
  };

  const fileInput = (format: 'csv' | 'tbx') => (
    <input
      ref={format === 'csv' ? csvRef : tbxRef}
      type="file"
      accept={format === 'csv' ? '.csv' : '.tbx,.xml'}
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) onImport(file, format);
        e.target.value = '';
      }}
      className="hidden"
      aria-label={`${format.toUpperCase()} terimce dosyası içe aktar`}
    />
  );

  return (
    <div className="space-y-4">
      {fileInput('csv')}
      {fileInput('tbx')}
      <div className="-ml-2 flex flex-wrap items-center gap-1">
        <button type="button" onClick={() => csvRef.current?.click()} className="hm-btn hm-btn-sm">
          <Upload aria-hidden="true" />
          CSV İçe Aktar
        </button>
        <button type="button" onClick={() => tbxRef.current?.click()} className="hm-btn hm-btn-sm">
          <Upload aria-hidden="true" />
          TBX İçe Aktar
        </button>
        <button
          type="button"
          disabled={terms.length === 0}
          onClick={() => onExport('csv')}
          className="hm-btn hm-btn-sm"
        >
          <FileSpreadsheet aria-hidden="true" />
          CSV Dışa Aktar
        </button>
        <button
          type="button"
          disabled={terms.length === 0}
          onClick={() => onExport('tbx')}
          className="hm-btn hm-btn-sm"
        >
          <Download aria-hidden="true" />
          TBX Dışa Aktar
        </button>
        <button
          type="button"
          aria-expanded={showQuickText}
          onClick={() => setShowQuickText((v) => !v)}
          className="hm-btn hm-btn-sm"
        >
          <FileCode2 aria-hidden="true" />
          Toplu ekle (=)
        </button>
      </div>

      <form onSubmit={handleSubmit} className="grid gap-3 md:grid-cols-12">
        <div className="md:col-span-3">
          <label htmlFor="term-source-input" className="hm-label">
            Kaynak terim {form.forbidden ? '(isteğe bağlı)' : ''}
          </label>
          <input
            id="term-source-input"
            dir="auto"
            ref={sourceRef}
            value={form.source}
            onChange={(e) => set({ source: e.target.value })}
            placeholder="Örn. Dashboard"
            className="hm-field w-full"
          />
        </div>
        <div className="md:col-span-3">
          <label htmlFor="term-target-input" className="hm-label">
            {form.forbidden ? 'Yasaklı hedef ifade' : 'Hedef terim'}
          </label>
          <input
            id="term-target-input"
            dir="auto"
            value={form.target}
            onChange={(e) => set({ target: e.target.value })}
            placeholder={form.forbidden ? 'Örn. çalışma ortamı' : 'Örn. Kontrol Paneli'}
            className="hm-field w-full"
          />
        </div>
        <div className="md:col-span-2">
          <label htmlFor="term-domain-select" className="hm-label">
            Alan etiketi
          </label>
          <select
            id="term-domain-select"
            value={form.domain}
            onChange={(e) => set({ domain: e.target.value as TermDomain })}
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
          <label htmlFor="term-note-input" className="hm-label">
            Kullanım notu
          </label>
          <input
            id="term-note-input"
            value={form.note}
            onChange={(e) => set({ note: e.target.value })}
            placeholder="Örn. Yalnızca resmi başlıkta kullanılır"
            className="hm-field w-full"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-12">
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-ui text-fg-secondary">
            <input
              type="checkbox"
              checked={form.forbidden}
              onChange={(e) => set({ forbidden: e.target.checked })}
              className="hm-check accent-danger-solid"
            />
            <span>
              <strong className="font-medium text-fg">Yasaklı terim</strong> — hedefte
              geçerse kritik hata ver
            </span>
          </label>
          <div className="flex items-center gap-2">
            {editingId !== null && (
              <button type="button" onClick={stopEditing} className="hm-btn">
                Vazgeç
              </button>
            )}
            <button type="submit" disabled={!canSubmit} className="hm-btn hm-btn-primary">
              {editingId === null && <Plus aria-hidden="true" />}
              {editingId === null ? 'Terim Ekle' : 'Değişikliği kaydet'}
            </button>
          </div>
        </div>
      </form>

      {showQuickText && (
        <div>
          <label htmlFor="glossary-quick-textarea" className="hm-label">
            Toplu hızlı ekleme (her satıra{' '}
            <code className="text-accent-fg">kaynak = hedef</code>)
          </label>
          <textarea
            id="glossary-quick-textarea"
            rows={3}
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            placeholder={'Dashboard = Kontrol Paneli\nWorkspace = Çalışma Alanı'}
            className="hm-field w-full font-mono"
          />
          <div className="mt-2.5 flex justify-end">
            <button type="button" onClick={handleQuickImport} className="hm-btn hm-btn-primary">
              Satırları ekle
            </button>
          </div>
        </div>
      )}

      {terms.length === 0 ? (
        <p className="py-12 text-center text-ui text-fg-muted">
          Henüz terim yok. Yukarıdaki formdan ekleyebilir veya CSV / TBX dosyası içe
          aktarabilirsiniz.
        </p>
      ) : (
        <div>
          <div className="mb-2 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
            <div className="relative w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <input
                type="search"
                aria-label="Terimlerde ara"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(PAGE_SIZE);
                }}
                placeholder="Terimlerde ara"
                className="hm-field w-full pl-8"
              />
            </div>
            {picked.length === 0 ? (
              <span className="text-meta tabular-nums text-fg-muted">
                {found.length} terim
              </span>
            ) : (
              <div role="group" aria-label="Seçili terimler" className="flex flex-wrap items-center gap-2">
                <span className="text-meta tabular-nums text-fg-secondary">
                  {picked.length} seçili
                </span>
                {moveTargets.length > 0 && (
                  <select
                    aria-label="Seçili terimleri taşı"
                    value=""
                    onChange={(e) => {
                      onMove(picked, e.target.value);
                      setChecked(new Set());
                      stopEditing();
                    }}
                    className="hm-field hm-field-sm max-w-52"
                  >
                    <option value="" disabled>
                      Şuraya taşı…
                    </option>
                    {moveTargets.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => setIsConfirmingDelete(true)}
                  className="hm-btn hm-btn-sm hm-btn-danger"
                >
                  <Trash2 aria-hidden="true" />
                  Seçilenleri sil
                </button>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="hm-table">
              <thead>
                <tr>
                  <th className="w-8">
                    <input
                      type="checkbox"
                      aria-label="Tüm terimleri seç"
                      checked={areAllPicked}
                      onChange={() =>
                        setChecked(areAllPicked ? new Set() : new Set(found.map((t) => t.id)))
                      }
                      className="hm-check"
                    />
                  </th>
                  <th>Kaynak terim</th>
                  <th>Hedef karşılık</th>
                  <th className="w-28">Alan</th>
                  <th>Kullanım notu</th>
                  <th className="w-28 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((term) => (
                  <tr key={term.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${term.source || term.target} terimini seç`}
                        checked={checked.has(term.id)}
                        onChange={() =>
                          setChecked((prev) => {
                            const next = new Set(prev);
                            if (!next.delete(term.id)) next.add(term.id);
                            return next;
                          })
                        }
                        className="hm-check"
                      />
                    </td>
                    <td className="font-medium text-fg">
                      <div className="flex items-center gap-2">
                        <bdi>{term.source || '(Tüm segmentler)'}</bdi>
                        {term.forbidden && (
                          <span className="inline-flex items-center gap-1 text-meta font-medium text-danger-fg">
                            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                            Yasaklı
                          </span>
                        )}
                      </div>
                    </td>
                    <td className={term.forbidden ? 'text-danger-fg line-through' : 'text-fg'}>
                      <bdi>{term.target}</bdi>
                    </td>
                    <td>{term.domain}</td>
                    <td className="text-meta text-fg-muted">{term.note || '—'}</td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditing(term)}
                          aria-label="Terimi düzenle"
                          title="Terimi düzenle"
                          className="hm-btn hm-btn-icon hm-btn-sm"
                        >
                          <Pencil aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit(term.id, { forbidden: !term.forbidden })}
                          aria-label={
                            term.forbidden ? 'Onaylı terim yap' : 'Yasaklı terim olarak işaretle'
                          }
                          title={
                            term.forbidden ? 'Onaylı terim yap' : 'Yasaklı terim olarak işaretle'
                          }
                          className={`hm-btn hm-btn-icon hm-btn-sm ${
                            term.forbidden ? 'hm-btn-danger' : ''
                          }`}
                        >
                          <Ban aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDelete([term.id]);
                            if (editingId === term.id) stopEditing();
                          }}
                          aria-label="Terimi sil"
                          title="Terimi sil"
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
          {found.length > visible.length && (
            <button
              type="button"
              onClick={() => setLimit((n) => n + PAGE_SIZE)}
              className="hm-btn hm-btn-tonal mt-3 tabular-nums"
            >
              {found.length - visible.length} terim daha var — devamını göster
            </button>
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={isConfirmingDelete}
        title={`${picked.length} terim silinsin mi?`}
        description={
          isShared
            ? 'Bu terimceye bağlı bütün projelerden kalkar. Bu işlem geri alınamaz.'
            : 'Terimler bu projeden silinir. Bu işlem geri alınamaz.'
        }
        confirmLabel="Terimleri sil"
        onConfirm={() => {
          onDelete(picked);
          setChecked(new Set());
          setIsConfirmingDelete(false);
          stopEditing();
        }}
        onCancel={() => setIsConfirmingDelete(false)}
      />
    </div>
  );
}
