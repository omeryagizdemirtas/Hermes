import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { SameForAll } from './ImportDialogs';
import type {
  XlsxImportOptions,
  XlsxWorkbookPreview,
} from '../utils/formats/xlsxFormat';

interface XlsxImportModalProps {
  preview: XlsxWorkbookPreview;
  onConfirm: (options: XlsxImportOptions, forAll: boolean) => void;
  /** Files of the same type that would ask the same question next. */
  remaining: number;
  onCancel: () => void;
}

/**
 * Fast column & worksheet selector shown when importing `.xlsx` Excel files.
 * Lets translators choose Source → Target columns (preserving formulas & styles)
 * or extract all non-formula text cells across selected worksheets.
 */
export function XlsxImportModal({
  preview,
  remaining,
  onConfirm,
  onCancel,
}: XlsxImportModalProps) {
  const [mode, setMode] = useState<'columns' | 'all-text'>('columns');
  const [sourceCol, setSourceCol] = useState(preview.suggestedSourceCol);
  const [targetCol, setTargetCol] = useState(preview.suggestedTargetCol);
  const [forAll, setForAll] = useState(true);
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
      className="hm-scrim z-[60]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="xlsx-import-title"
        className="hm-dialog max-w-xl"
      >
        <div className="hm-dialog-head">
          <div className="flex items-center gap-2.5">
            <div>
              <h3
                id="xlsx-import-title"
                className="hm-dialog-title"
              >
                Excel dosyasını içe aktar
              </h3>
              <p className="hm-help">
                {preview.fileName} · {preview.sheets.length} çalışma sayfası
                (formüller ve hücre stilleri korunur)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Kapat"
            className="hm-btn hm-btn-icon"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        <div className="hm-dialog-body space-y-4">
          {/* Import Mode — Connected 2-Option Toggle */}
          <div className="hm-choices grid-cols-2">
            <button
              type="button"
              onClick={() => setMode('columns')}
              aria-pressed={mode === 'columns'}
              className="hm-choice flex-col !gap-0"
            >
              <div className="text-ui font-semibold text-fg">
                Kaynak → Hedef Sütunu
              </div>
              <p className="mt-0.5 text-meta text-fg-muted">
                Bir sütunu kaynak olarak okur, çeviriyi seçilen hedef sütununa
                yazar.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('all-text')}
              aria-pressed={mode === 'all-text'}
              className="hm-choice flex-col !gap-0"
            >
              <div className="text-ui font-semibold text-fg">
                Tüm Metin Hücreleri
              </div>
              <p className="mt-0.5 text-meta text-fg-muted">
                Formül ve sayı olmayan tüm metin hücrelerini yerinde çevirir.
              </p>
            </button>
          </div>

          {mode === 'columns' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-meta">
                <span className="font-medium text-fg-secondary">
                  Kaynak Sütunu
                </span>
                <select
                  value={sourceCol}
                  onChange={(e) => setSourceCol(e.target.value)}
                  className="hm-field mt-1 w-full font-mono"
                >
                  {allCols.map((col) => (
                    <option key={col} value={col}>
                      Sütun {col}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-meta">
                <span className="font-medium text-fg-secondary">
                  Hedef Sütunu
                </span>
                <select
                  value={targetCol}
                  onChange={(e) => setTargetCol(e.target.value)}
                  className="hm-field mt-1 w-full font-mono"
                >
                  {allCols.map((col) => (
                    <option key={col} value={col}>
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
              <div className="hm-label">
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
                      aria-pressed={checked}
                      className="hm-btn hm-btn-tonal hm-btn-sm tabular-nums"
                    >
                      {s.name} ({s.rowCount} satır)
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-meta text-fg-secondary">
            <input
              type="checkbox"
              checked={skipHeaderRow}
              onChange={(e) => setSkipHeaderRow(e.target.checked)}
              className="hm-check"
            />
            <span>İlk satırı başlık satırı olarak atla</span>
          </label>

          {remaining > 0 && (
            <SameForAll
              label={`Sıradaki ${remaining} Excel dosyasına da uygula (bütün sayfalarıyla)`}
              checked={forAll}
              onChange={setForAll}
            />
          )}

          {/* Compact Sample Preview */}
          {firstSheet && firstSheet.sampleRows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="hm-table">
                <thead>
                  <tr>
                    <th>#</th>
                    {firstSheet.columns.slice(0, 5).map((col) => (
                      <th key={col}>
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
                <tbody>
                  {firstSheet.sampleRows.map((r) => (
                    <tr key={r.rowNum}>
                      <td className="tabular-nums text-fg-subtle">
                        {r.rowNum}
                      </td>
                      {firstSheet.columns.slice(0, 5).map((col) => (
                        <td
                          key={col}
                          title={r.cells[col] || undefined}
                          className="max-w-[140px] truncate text-fg-secondary"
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

        <div className="hm-dialog-foot">
          <button
            type="button"
            onClick={onCancel}
            className="hm-btn hm-btn-lg hm-btn-tonal"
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
              }, forAll)
            }
            className="hm-btn hm-btn-lg hm-btn-primary"
          >
            Excel&apos;i İçe Aktar
          </button>
        </div>
      </div>
    </div>
  );
}
