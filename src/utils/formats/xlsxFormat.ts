import JSZip from 'jszip';
import { isTauriRuntime } from '../../services/tmService';
import type { Project, Segment } from '../../types/qa';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  saveExportedFile,
  type SaveFileResult,
} from '../downloadUtils';
import type {
  ExportFormatOptions,
  ImportedProjectPayload,
} from './shared';
import {
  getDocxBinaryBuffer,
  loadProjectBlob,
  setDocxBinaryBuffer,
} from '../projectStorage';

const SPREADSHEET_NS =
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

export interface XlsxSheetPreview {
  name: string;
  path: string;
  columns: string[];
  rowCount: number;
  sampleRows: Array<{ rowNum: number; cells: Record<string, string> }>;
}

export interface XlsxWorkbookPreview {
  fileName: string;
  sheets: XlsxSheetPreview[];
  suggestedSourceCol: string;
  suggestedTargetCol: string;
}

export interface XlsxImportOptions {
  mode: 'columns' | 'all-text';
  sourceCol?: string;
  targetCol?: string;
  skipHeaderRow?: boolean;
  selectedSheetPaths?: string[];
}

function getElementsByLocal(
  root: Document | Element,
  localName: string
): Element[] {
  const byNs = Array.from(root.getElementsByTagNameNS('*', localName));
  if (byNs.length > 0) return byNs;
  return Array.from(root.getElementsByTagName(localName));
}

function getDirectChildLocal(
  parent: Element,
  localName: string
): Element | undefined {
  for (const child of Array.from(parent.childNodes)) {
    if (
      child.nodeType === Node.ELEMENT_NODE &&
      (child as Element).localName === localName
    ) {
      return child as Element;
    }
  }
  return undefined;
}

function colLettersToIndex(col: string): number {
  let num = 0;
  const upper = col.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    num = num * 26 + (upper.charCodeAt(i) - 64);
  }
  return num;
}

function parseCellRef(ref: string): { col: string; row: number } | null {
  const m = ref.trim().match(/^([A-Za-z]+)(\d+)$/);
  if (!m) return null;
  return { col: m[1].toUpperCase(), row: Number.parseInt(m[2], 10) };
}

function resolveSheetPath(target: string): string {
  const cleaned = target.replace(/^\/+/, '');
  if (cleaned.startsWith('xl/')) return cleaned;
  return `xl/${cleaned}`;
}

async function readSharedStrings(zip: JSZip): Promise<string[]> {
  const sstFile = zip.file('xl/sharedStrings.xml');
  if (!sstFile) return [];
  const xml = await sstFile.async('string');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return [];

  const strings: string[] = [];
  for (const si of getElementsByLocal(doc, 'si')) {
    const tEls = getElementsByLocal(si, 't');
    strings.push(tEls.map((t) => t.textContent ?? '').join(''));
  }
  return strings;
}

function isFormulaCell(cEl: Element): boolean {
  return Boolean(getDirectChildLocal(cEl, 'f'));
}

/**
 * Extracts text ONLY from non-formula string cells (`t="s"`, `t="inlineStr"`, `t="str"`).
 * Numeric, date, boolean, and formula cells return `null` so they are never corrupted.
 */
function readTranslatableCellText(
  cEl: Element,
  sharedStrings: readonly string[]
): string | null {
  if (isFormulaCell(cEl)) return null;

  const cellType = cEl.getAttribute('t') ?? '';
  if (cellType === 's') {
    const vEl = getDirectChildLocal(cEl, 'v');
    const idx = Number.parseInt((vEl?.textContent ?? '').trim(), 10);
    if (!Number.isFinite(idx) || idx < 0 || idx >= sharedStrings.length) {
      return null;
    }
    return sharedStrings[idx];
  }
  if (cellType === 'inlineStr') {
    const isEl = getDirectChildLocal(cEl, 'is');
    if (!isEl) return null;
    const tEls = getElementsByLocal(isEl, 't');
    return tEls.map((t) => t.textContent ?? '').join('');
  }
  if (cellType === 'str') {
    const vEl = getDirectChildLocal(cEl, 'v');
    return vEl?.textContent ?? '';
  }

  // Numbers (`t=""` or `t="n"`), booleans (`t="b"`), errors (`t="e"`) are NOT translatable text
  return null;
}

async function listWorkbookSheets(
  zip: JSZip
): Promise<Array<{ name: string; path: string }>> {
  const wbFile = zip.file('xl/workbook.xml');
  if (!wbFile) {
    throw new Error(
      'Geçersiz .xlsx dosyası: arşiv içinde xl/workbook.xml bulunamadı.'
    );
  }
  const wbXml = await wbFile.async('string');
  const wbDoc = new DOMParser().parseFromString(wbXml, 'application/xml');
  if (wbDoc.querySelector('parsererror')) {
    throw new Error('Geçersiz .xlsx dosyası: xl/workbook.xml ayrıştırılamadı.');
  }

  const relsMap = new Map<string, string>();
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (relsFile) {
    const relsXml = await relsFile.async('string');
    const relsDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
    for (const rel of getElementsByLocal(relsDoc, 'Relationship')) {
      const id = rel.getAttribute('Id');
      const target = rel.getAttribute('Target');
      if (id && target) {
        relsMap.set(id, resolveSheetPath(target));
      }
    }
  }

  const sheets: Array<{ name: string; path: string }> = [];
  const sheetEls = getElementsByLocal(wbDoc, 'sheet');
  sheetEls.forEach((sEl, idx) => {
    const name = sEl.getAttribute('name') ?? `Sayfa${idx + 1}`;
    let rId: string | null = null;
    for (const attr of Array.from(sEl.attributes)) {
      if (attr.localName === 'id' || attr.name === 'r:id') {
        rId = attr.value;
        break;
      }
    }
    const path =
      (rId && relsMap.get(rId)) || `xl/worksheets/sheet${idx + 1}.xml`;
    if (zip.file(path)) {
      sheets.push({ name, path });
    }
  });

  if (sheets.length === 0) {
    throw new Error('.xlsx dosyasında okunabilir çalışma sayfası bulunamadı.');
  }
  return sheets;
}

/**
 * Inspects an `.xlsx` workbook so the import dialog can offer fast column
 * selection (Source column → Target column or All text cells) and sheet previews.
 */
export async function inspectXlsxFile(file: File): Promise<XlsxWorkbookPreview> {
  const buffer = await file.arrayBuffer();
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error(
      'Bozuk veya şifreli .xlsx dosyası: Excel arşivi okunamadı.'
    );
  }

  const sharedStrings = await readSharedStrings(zip);
  const sheetEntries = await listWorkbookSheets(zip);
  const parser = new DOMParser();
  const sheets: XlsxSheetPreview[] = [];

  for (const sheet of sheetEntries) {
    const sheetFile = zip.file(sheet.path);
    if (!sheetFile) continue;
    const sheetXml = await sheetFile.async('string');
    const sheetDoc = parser.parseFromString(sheetXml, 'application/xml');

    const colSet = new Set<string>();
    const sampleRows: Array<{ rowNum: number; cells: Record<string, string> }> =
      [];
    const rowEls = getElementsByLocal(sheetDoc, 'row');

    for (const rowEl of rowEls) {
      const rowNum = Number.parseInt(rowEl.getAttribute('r') ?? '0', 10);
      const rowCells: Record<string, string> = {};

      for (const cEl of getElementsByLocal(rowEl, 'c')) {
        const ref = cEl.getAttribute('r') ?? '';
        const parsed = parseCellRef(ref);
        if (!parsed) continue;
        colSet.add(parsed.col);
        const text = readTranslatableCellText(cEl, sharedStrings);
        if (text !== null && text.trim().length > 0) {
          rowCells[parsed.col] = text;
        }
      }

      if (sampleRows.length < 4 && Object.keys(rowCells).length > 0) {
        sampleRows.push({ rowNum, cells: rowCells });
      }
    }

    const columns = Array.from(colSet).sort(
      (a, b) => colLettersToIndex(a) - colLettersToIndex(b)
    );
    sheets.push({
      name: sheet.name,
      path: sheet.path,
      columns,
      rowCount: rowEls.length,
      sampleRows,
    });
  }

  const firstCols = sheets[0]?.columns ?? ['A', 'B'];
  const suggestedSourceCol = firstCols[0] ?? 'A';
  const suggestedTargetCol =
    firstCols[1] ??
    String.fromCharCode(suggestedSourceCol.charCodeAt(0) + 1);

  return {
    fileName: file.name,
    sheets,
    suggestedSourceCol,
    suggestedTargetCol,
  };
}

export async function importXlsxFile(
  file: File,
  options?: XlsxImportOptions
): Promise<ImportedProjectPayload> {
  const buffer = await file.arrayBuffer();
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error(
      'Bozuk veya şifreli .xlsx dosyası: Excel arşivi okunamadı.'
    );
  }

  const sharedStrings = await readSharedStrings(zip);
  const allSheets = await listWorkbookSheets(zip);
  const selectedSet =
    options?.selectedSheetPaths && options.selectedSheetPaths.length > 0
      ? new Set(options.selectedSheetPaths)
      : null;
  const targetSheets = selectedSet
    ? allSheets.filter((s) => selectedSet.has(s.path))
    : allSheets;

  const mode = options?.mode ?? 'columns';
  const sourceCol = (options?.sourceCol ?? 'A').toUpperCase();
  const targetCol = (options?.targetCol ?? 'B').toUpperCase();
  const skipHeaderRow = options?.skipHeaderRow ?? false;

  const parser = new DOMParser();
  const segments: Segment[] = [];
  let segIndex = 1;

  for (const sheet of targetSheets) {
    const sheetFile = zip.file(sheet.path);
    if (!sheetFile) continue;
    const sheetXml = await sheetFile.async('string');
    const sheetDoc = parser.parseFromString(sheetXml, 'application/xml');
    if (sheetDoc.querySelector('parsererror')) continue;

    const rowEls = getElementsByLocal(sheetDoc, 'row');
    rowEls.forEach((rowEl, rowIdx) => {
      if (skipHeaderRow && rowIdx === 0) return;
      const rowNum =
        Number.parseInt(rowEl.getAttribute('r') ?? '', 10) || rowIdx + 1;

      const cellEls = getElementsByLocal(rowEl, 'c');

      if (mode === 'all-text') {
        for (const cEl of cellEls) {
          const ref = cEl.getAttribute('r') ?? '';
          const parsed = parseCellRef(ref);
          if (!parsed) continue;
          const text = readTranslatableCellText(cEl, sharedStrings);
          if (!text || !text.trim()) continue;

          segments.push({
            id: `seg-${segIndex}`,
            index: segIndex,
            lineGroup: segIndex - 1,
            source: text,
            target: '',
            meta: {
              keyPath: `${sheet.name}!${ref}`,
              xlsxSheetPath: sheet.path,
              xlsxSheetName: sheet.name,
              xlsxRow: rowNum,
              xlsxSourceCol: parsed.col,
              xlsxTargetCol: parsed.col,
              xlsxTargetCellRef: ref,
            },
          });
          segIndex++;
        }
        return;
      }

      // Columns mode: sourceCol -> targetCol
      const cellByCol = new Map<string, Element>();
      for (const cEl of cellEls) {
        const ref = cEl.getAttribute('r') ?? '';
        const parsed = parseCellRef(ref);
        if (parsed) cellByCol.set(parsed.col, cEl);
      }

      const srcCell = cellByCol.get(sourceCol);
      if (!srcCell) return;
      const srcText = readTranslatableCellText(srcCell, sharedStrings);
      if (!srcText || !srcText.trim()) return;

      const tgtCell = cellByCol.get(targetCol);
      // Never target a formula cell
      if (tgtCell && isFormulaCell(tgtCell)) return;

      const existingTarget =
        tgtCell && targetCol !== sourceCol
          ? (readTranslatableCellText(tgtCell, sharedStrings) ?? '')
          : '';
      const targetCellRef = `${targetCol}${rowNum}`;

      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: srcText,
        target: existingTarget,
        meta: {
          keyPath: `${sheet.name}!${targetCellRef}`,
          xlsxSheetPath: sheet.path,
          xlsxSheetName: sheet.name,
          xlsxRow: rowNum,
          xlsxSourceCol: sourceCol,
          xlsxTargetCol: targetCol,
          xlsxTargetCellRef: targetCellRef,
        },
      });
      segIndex++;
    });
  }

  if (segments.length === 0) {
    throw new Error(
      '.xlsx dosyasında seçili ayarlara uyan çevrilebilir metin hücresi bulunamadı.'
    );
  }

  const assetKey = `xlsx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  setDocxBinaryBuffer(assetKey, buffer);

  const originalPayload = isTauriRuntime()
    ? undefined
    : buffer.byteLength <= 1_500_000
      ? arrayBufferToBase64(buffer)
      : undefined;

  return {
    projectName: file.name,
    importedFile: {
      format: 'xlsx',
      fileName: file.name,
      originalPayload,
      docxAssetKey: assetKey,
      xlsxAssetKey: assetKey,
      xlsxMode: mode,
      xlsxSourceCol: sourceCol,
      xlsxTargetCol: targetCol,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

function writeCellText(
  sheetDoc: Document,
  cEl: Element,
  text: string,
  appendSharedString: ((val: string) => number) | null
): void {
  // Never touch formula cells
  if (isFormulaCell(cEl)) return;

  // Clear existing value children (<v>, <is>) while preserving `r`, `s` (style), etc.
  for (const child of Array.from(cEl.childNodes)) {
    if (
      child.nodeType === Node.ELEMENT_NODE &&
      ((child as Element).localName === 'v' ||
        (child as Element).localName === 'is')
    ) {
      cEl.removeChild(child);
    }
  }

  if (text.length === 0) {
    cEl.removeAttribute('t');
    return;
  }

  const ns = sheetDoc.documentElement?.namespaceURI || SPREADSHEET_NS;

  if (appendSharedString) {
    const sstIdx = appendSharedString(text);
    cEl.setAttribute('t', 's');
    const vEl = sheetDoc.createElementNS(ns, 'v');
    vEl.textContent = String(sstIdx);
    cEl.appendChild(vEl);
  } else {
    cEl.setAttribute('t', 'inlineStr');
    const isEl = sheetDoc.createElementNS(ns, 'is');
    const tEl = sheetDoc.createElementNS(ns, 't');
    tEl.setAttributeNS(XML_NS, 'xml:space', 'preserve');
    tEl.textContent = text;
    isEl.appendChild(tEl);
    cEl.appendChild(isEl);
  }
}

function findOrCreateCellInRow(
  sheetDoc: Document,
  rowEl: Element,
  cellRef: string
): Element {
  const existing = getElementsByLocal(rowEl, 'c').find(
    (c) => (c.getAttribute('r') ?? '').toUpperCase() === cellRef.toUpperCase()
  );
  if (existing) return existing;

  const ns = sheetDoc.documentElement?.namespaceURI || SPREADSHEET_NS;
  const newCell = sheetDoc.createElementNS(ns, 'c');
  newCell.setAttribute('r', cellRef.toUpperCase());

  const targetParsed = parseCellRef(cellRef);
  const targetColNum = targetParsed ? colLettersToIndex(targetParsed.col) : 9999;

  // Insert in ascending Excel column order to keep OOXML strictly valid
  for (const sibling of getElementsByLocal(rowEl, 'c')) {
    const sibRef = sibling.getAttribute('r') ?? '';
    const sibParsed = parseCellRef(sibRef);
    if (sibParsed && colLettersToIndex(sibParsed.col) > targetColNum) {
      rowEl.insertBefore(newCell, sibling);
      return newCell;
    }
  }

  rowEl.appendChild(newCell);
  return newCell;
}

export async function exportXlsxProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'xlsx') {
    throw new Error('Bu proje .xlsx olarak içe aktarılmamış.');
  }

  const assetKey = info.xlsxAssetKey ?? info.docxAssetKey;
  let buffer: ArrayBuffer | undefined;
  if (assetKey) buffer = getDocxBinaryBuffer(assetKey);
  if (!buffer && info.originalPayload) {
    buffer = base64ToArrayBuffer(info.originalPayload);
  }
  if (!buffer && isTauriRuntime()) {
    const persisted = await loadProjectBlob(project.id, info.storedFileId);
    if (persisted) {
      buffer = persisted;
      if (assetKey) setDocxBinaryBuffer(assetKey, persisted);
    }
  }
  if (!buffer) {
    throw new Error(
      'Orijinal .xlsx arşivi bulunamadı. Lütfen Excel dosyasını yeniden içe aktarın.'
    );
  }

  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  // Prepare sharedStrings.xml appender if workbook uses sharedStrings
  let sstDoc: Document | null = null;
  let sstCount = 0;
  let appendSharedString: ((val: string) => number) | null = null;
  const sstFile = zip.file('xl/sharedStrings.xml');
  if (sstFile) {
    const sstXml = await sstFile.async('string');
    const parsedSst = parser.parseFromString(sstXml, 'application/xml');
    if (!parsedSst.querySelector('parsererror') && parsedSst.documentElement) {
      sstDoc = parsedSst;
      sstCount = getElementsByLocal(sstDoc, 'si').length;
      const sstNs = sstDoc.documentElement.namespaceURI || SPREADSHEET_NS;
      appendSharedString = (val: string) => {
        const siEl = sstDoc!.createElementNS(sstNs, 'si');
        const tEl = sstDoc!.createElementNS(sstNs, 't');
        tEl.setAttributeNS(XML_NS, 'xml:space', 'preserve');
        tEl.textContent = val;
        siEl.appendChild(tEl);
        sstDoc!.documentElement.appendChild(siEl);
        const idx = sstCount;
        sstCount++;
        sstDoc!.documentElement.setAttribute('uniqueCount', String(sstCount));
        sstDoc!.documentElement.setAttribute('count', String(sstCount));
        return idx;
      };
    }
  }

  // Group segments by worksheet path -> target cell ref
  const bySheet = new Map<
    string,
    Map<string, { row: number; segments: Segment[] }>
  >();
  for (const seg of segments) {
    const sheetPath = seg.meta?.xlsxSheetPath;
    const cellRef = seg.meta?.xlsxTargetCellRef;
    const row = seg.meta?.xlsxRow;
    if (!sheetPath || !cellRef || !row) continue;

    let sheetMap = bySheet.get(sheetPath);
    if (!sheetMap) {
      sheetMap = new Map();
      bySheet.set(sheetPath, sheetMap);
    }
    const existing = sheetMap.get(cellRef);
    if (existing) existing.segments.push(seg);
    else sheetMap.set(cellRef, { row, segments: [seg] });
  }

  for (const [sheetPath, cellMap] of bySheet.entries()) {
    const sheetFile = zip.file(sheetPath);
    if (!sheetFile) continue;
    const sheetXml = await sheetFile.async('string');
    const sheetDoc = parser.parseFromString(sheetXml, 'application/xml');
    if (sheetDoc.querySelector('parsererror')) continue;

    const rowsByNum = new Map<number, Element>();
    for (const rowEl of getElementsByLocal(sheetDoc, 'row')) {
      const rNum = Number.parseInt(rowEl.getAttribute('r') ?? '0', 10);
      if (rNum > 0) rowsByNum.set(rNum, rowEl);
    }

    for (const [cellRef, { row, segments: group }] of cellMap.entries()) {
      const rowEl = rowsByNum.get(row);
      if (!rowEl) continue;

      const isUntranslated = group.every((s) => s.target.trim().length === 0);
      const finalText = isUntranslated
        ? emptySegmentPolicy === 'keep-empty'
          ? ''
          : group.map((s) => s.source).join(' ')
        : group
            .map((s) =>
              s.target.trim().length > 0
                ? s.target
                : emptySegmentPolicy === 'keep-empty'
                  ? ''
                  : s.source
            )
            .filter(Boolean)
            .join(' ');

      const cEl = findOrCreateCellInRow(sheetDoc, rowEl, cellRef);
      writeCellText(sheetDoc, cEl, finalText, appendSharedString);
    }

    zip.file(sheetPath, serializer.serializeToString(sheetDoc));
  }

  if (sstDoc) {
    zip.file('xl/sharedStrings.xml', serializer.serializeToString(sstDoc));
  }

  const outBytes = await zip.generateAsync({
    type: 'uint8array',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  const dotIdx = info.fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? info.fileName.slice(0, dotIdx) : info.fileName;

  return (options?.save ?? saveExportedFile)(
    `${base}-ceviri.xlsx`,
    outBytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
}
