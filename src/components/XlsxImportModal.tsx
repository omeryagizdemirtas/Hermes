import { useEffect, useState } from 'react';
import { FileSpreadsheet, X } from 'lucide-react';
import type {
  XlsxImportOptions,
  XlsxWorkbookPreview,
} from '../utils/formats/xlsxFormat';

interface XlsxImportModalProps {
  preview: XlsxWorkbookPreview;
  onConfirm: (options: XlsxImportOptions) => void;
  onCancel: () => void;
}

/**
 * Fast column & worksheet selector shown when importing `.xlsx` Excel files.
 * Lets translators choose Source → Target columns (preserving formulas & styles)
 * or extract all non-formula text cells across selected worksheets.
 */
export function XlsxImportModal({
  preview,
  onConfirm,
  onCancel,
}: XlsxImportModalProps) {
  const [mode, setMode] = useState<'columns' | 'all-text'>('columns');
  const [sourceCol, setSourceCol] = useState(preview.suggestedSourceCol);
  const [targetCol, setTargetCol] = useState(preview.suggestedTargetCol);
  const [skipHeaderRow, setSkipHeaderRow] = useState(true);
  const [selectedPaths, setSelectedPaths] = useState<string[]>(() =>
    preview.sheets.map((s) => s.path)
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onCancel]);

  const allCols = Array.from(
    new Set([
      ...preview.sheets.flatMap((s) => s.columns),
      'A',
      'B',
      'C',
      'D',
      'E',
    ])
  ).sort((a, b) => a.length - b.length || a.localeCompare(b));

  const toggleSheet = (path: string) => {
    setSelectedPaths((prev) =>
      prev.includes(path)
        ? prev.length > 1
          ? prev.filter((p) => p !== path)
          : prev
        : [...prev, path]
    );
  };

  const firstSheet = preview.sheets[0];

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-overlay p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="xlsx-import-title"
        className="w-full max-w-xl overflow-hidden rounded-modal border border-line bg-elevated shadow-modal"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line-subtle px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-card bg-success-soft text-success-icon">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h3
                id="xlsx-import-title"
                className="font-heading text-[15px] font-semibold text-fg"
              >
                Excel (.xlsx) İçe Aktarma Seçenekleri
              </h3>
              <p className="text-xs text-fg-muted">
                {preview.fileName} • {preview.sheets.length} çalışma sayfası
                (formüller ve hücre stilleri korunur)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Kapat"
            className="rounded-badge p-1 text-fg-subtle hover:bg-subtle-hover hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {/* Import Mode — Connected 2-Option Toggle */}
          <div className="grid overflow-hidden rounded-control border border-line bg-surface grid-cols-2 divide-x divide-line-subtle">
            <button
              type="button"
              onClick={() => setMode('columns')}
              className={`ui-transition p-3 text-left ${
                mode === 'columns'
                  ? 'bg-accent-soft text-accent-fg'
                  : 'bg-surface text-fg-secondary hover:bg-subtle'
              }`}
            >
              <div className="text-xs font-semibold">
                Kaynak → Hedef Sütunu
              </div>
              <p className="mt-0.5 text-xs opacity-85">
                Bir sütunu kaynak olarak okur, çeviriyi seçilen hedef sütununa
                yazar.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('all-text')}
              className={`ui-transition p-3 text-left ${
                mode === 'all-text'
                  ? 'bg-accent-soft text-accent-fg'
                  : 'bg-surface text-fg-secondary hover:bg-subtle'
              }`}
            >
              <div className="text-xs font-semibold">
                Tüm Metin Hücreleri
              </div>
              <p className="mt-0.5 text-xs opacity-85">
                Formül ve sayı olmayan tüm metin hücrelerini yerinde çevirir.
              </p>
            </button>
          </div>

          {mode === 'columns' && (
            <div className="grid grid-cols-2 gap-3 rounded-card border border-line-subtle bg-subtle p-3">
              <label className="block text-xs">
                <span className="font-semibold text-fg-secondary">
                  Kaynak Sütunu
                </span>
                <select
                  value={sourceCol}
                  onChange={(e) => setSourceCol(e.target.value)}
                  className="mt-1 w-full rounded-control border border-line bg-input px-2.5 py-1.5 font-mono text-xs text-fg focus:border-accent focus:outline-none"
                >
                  {allCols.map((col) => (
                    <option key={col} value={col} className="bg-elevated text-fg">
                      Sütun {col}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs">
                <span className="font-semibold text-fg-secondary">
                  Hedef Sütunu
                </span>
                <select
                  value={targetCol}
                  onChange={(e) => setTargetCol(e.target.value)}
                  className="mt-1 w-full rounded-control border border-line bg-input px-2.5 py-1.5 font-mono text-xs text-fg focus:border-accent focus:outline-none"
                >
                  {allCols.map((col) => (
                    <option key={col} value={col} className="bg-elevated text-fg">
                      Sütun {col}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {/* Multi-Sheet Picker */}
          {preview.sheets.length > 1 && (
            <div>
              <div className="mb-1.5 text-xs font-semibold text-fg-secondary">
                Çalışma Sayfaları
              </div>
              <div className="flex flex-wrap gap-1.5">
                {preview.sheets.map((s) => {
                  const checked = selectedPaths.includes(s.path);
                  return (
                    <button
                      key={s.path}
                      type="button"
                      onClick={() => toggleSheet(s.path)}
                      className={`rounded-badge border px-2.5 py-1 text-xs font-medium transition ${
                        checked
                          ? 'border-success-border bg-success-soft text-success-fg'
                          : 'border-line bg-surface text-fg-muted hover:text-fg'
                      }`}
                    >
                      {s.name} ({s.rowCount} satır)
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-xs text-fg-secondary">
            <input
              type="checkbox"
              checked={skipHeaderRow}
              onChange={(e) => setSkipHeaderRow(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-accent"
            />
            <span>İlk satırı başlık satırı olarak atla</span>
          </label>

          {/* Compact Sample Preview */}
          {firstSheet && firstSheet.sampleRows.length > 0 && (
            <div className="overflow-x-auto rounded-control border border-line-subtle bg-surface">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line-subtle bg-subtle text-xs font-semibold text-fg-muted">
                    <th className="px-2 py-1.5">#</th>
                    {firstSheet.columns.slice(0, 5).map((col) => (
                      <th key={col} className="px-2 py-1.5">
                        {col}
                        {mode === 'columns' && col === sourceCol
                          ? ' (Kaynak)'
                          : mode === 'columns' && col === targetCol
                            ? ' (Hedef)'
                            : ''}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {firstSheet.sampleRows.map((r) => (
                    <tr key={r.rowNum}>
                      <td className="px-2 py-1 tabular-nums text-fg-subtle">
                        {r.rowNum}
                      </td>
                      {firstSheet.columns.slice(0, 5).map((col) => (
                        <td
                          key={col}
                          className="max-w-[140px] truncate px-2 py-1 text-fg-secondary"
                        >
                          {r.cells[col] ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line-subtle bg-subtle px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-control border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-fg-secondary hover:bg-subtle-hover"
          >
            İptal
          </button>
          <button
            type="button"
            onClick={() =>
              onConfirm({
                mode,
                sourceCol,
                targetCol,
                skipHeaderRow,
                selectedSheetPaths: selectedPaths,
              })
            }
            className="rounded-control bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
          >
            Excel&apos;i İçe Aktar
          </button>
        </div>
      </div>
    </div>
  );
}
