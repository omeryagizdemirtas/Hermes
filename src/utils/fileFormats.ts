import JSZip from 'jszip';
import { isTauriRuntime } from '../services/tmService';
import type {
  ImportedFileFormat,
  ImportedFileInfo,
  Project,
  Segment,
  TxtSegmentationMode,
} from '../types/qa';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  saveExportedFile,
  type SaveFileResult,
} from './downloadUtils';
import {
  getDocxBinaryBuffer,
  loadProjectBlob,
  setDocxBinaryBuffer,
} from './projectStorage';
import { splitLineIntoSentences } from './segmenter';
import {
  exportMqXliffProject,
  exportSdlXliffProject,
  importMqXliffFile,
  importSdlXliffFile,
} from './formats/agencyXliff';
import {
  exportMarkdownProject,
  importMarkdownFile,
} from './formats/markdownFormat';
import { exportPoProject, importPoFile } from './formats/poFormat';
import {
  exportXlsxProject,
  importXlsxFile,
  type XlsxImportOptions,
} from './formats/xlsxFormat';
import { exportYamlProject, importYamlFile } from './formats/yamlFormat';

export interface ImportedProjectPayload {
  projectName: string;
  importedFile: ImportedFileInfo;
  segments: Segment[];
  confirmedSegmentIds?: Record<string, boolean>;
  sourceText: string;
  targetText: string;
}

export type EmptySegmentPolicy = 'keep-empty' | 'fallback-source';

export interface ExportFormatOptions {
  emptySegmentPolicy?: EmptySegmentPolicy;
}

const WORD_NS =
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

const DOCX_INLINE_CONTAINERS = new Set([
  'hyperlink',
  'smartTag',
  'fldSimple',
  'ins',
  'moveTo',
]);

const DOCX_SKIPPED_CONTAINERS = new Set([
  'p',
  'tbl',
  'del',
  'moveFrom',
  'pPr',
]);

/**
 * OOXML elements inside a `<w:r>` that carry structural, visual, reference, or
 * field semantics and must NEVER be deleted when updating paragraph text.
 */
const DOCX_PROTECTED_RUN_ELEMENTS = new Set([
  'footnoteReference',
  'endnoteReference',
  'drawing',
  'pict',
  'object',
  'fldChar',
  'instrText',
  'delInstrText',
  'commentReference',
  'footnoteRef',
  'endnoteRef',
  'sym',
  'ptab',
  'pgNum',
  'separator',
  'continuationSeparator',
]);

/**
 * Direct paragraph children that carry structural/annotation semantics and
 * must NEVER be removed from `<w:p>` (even when clearing text).
 */
const DOCX_PROTECTED_PARAGRAPH_NODES = new Set([
  'pPr',
  'sectPr',
  'bookmarkStart',
  'bookmarkEnd',
  'commentRangeStart',
  'commentRangeEnd',
  'hyperlink',
  'fldSimple',
]);

const DOCX_TEXT_RUN_CHILDREN = new Set(['t', 'tab', 'br', 'cr']);

function buildTranslatedFileName(originalName: string, ext: string): string {
  const dotIdx = originalName.lastIndexOf('.');
  const base = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  return `${base}-ceviri.${ext}`;
}

export function detectFileFormat(fileName: string): ImportedFileFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.sdlxliff')) return 'sdlxliff';
  if (lower.endsWith('.mqxliff')) return 'mqxliff';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  if (lower.endsWith('.txt')) return 'txt';
  if (lower.endsWith('.srt')) return 'srt';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.xliff') || lower.endsWith('.xlf')) return 'xliff';
  if (lower.endsWith('.po') || lower.endsWith('.pot')) return 'po';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'md';
  return null;
}

function assertNonBinaryText(raw: string, formatLabel: string): void {
  if (raw.includes('\u0000')) {
    throw new Error(
      `Geçersiz ${formatLabel} dosyası: İkili (binary) veri tespit edildi. Lütfen UTF-8 metin tabanlı geçerli bir ${formatLabel} dosyası yükleyin.`
    );
  }
}

function getElementsByLocalName(
  root: Document | Element,
  localName: string
): Element[] {
  const byNs = Array.from(root.getElementsByTagNameNS('*', localName));
  if (byNs.length > 0) return byNs;
  return Array.from(root.getElementsByTagName(localName));
}

function getFirstChildByLocalName(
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
  return getElementsByLocalName(parent, localName)[0];
}

function getEffectiveSegmentText(
  seg: Segment,
  emptySegmentPolicy: EmptySegmentPolicy = 'fallback-source'
): string {
  if (seg.target.trim().length > 0) return seg.target;
  return emptySegmentPolicy === 'keep-empty' ? '' : seg.source;
}

function smartAppendExportPart(
  acc: string,
  nextPart: string,
  sep: ' ' | '\n'
): string {
  if (!acc.trim()) return nextPart;
  if (!nextPart.trim()) return acc;
  if (sep === '\n' || /\r?\n[ \t]*$/.test(acc) || /^[ \t]*\r?\n/.test(nextPart)) {
    return `${acc.trimEnd()}\n${nextPart.trimStart()}`;
  }
  return `${acc.trimEnd()} ${nextPart.trimStart()}`;
}

function combineGroupSegmentTexts(
  group: Segment[],
  defaultSep: ' ' | '\n' = ' ',
  emptySegmentPolicy: EmptySegmentPolicy = 'fallback-source'
): string {
  if (group.length === 0) return '';
  if (group.length === 1) {
    return getEffectiveSegmentText(group[0], emptySegmentPolicy);
  }

  let combined = getEffectiveSegmentText(group[0], emptySegmentPolicy);
  for (let i = 1; i < group.length; i++) {
    const seg = group[i];
    const sep = seg.meta?.joinWithPrev ?? defaultSep;
    combined = smartAppendExportPart(
      combined,
      getEffectiveSegmentText(seg, emptySegmentPolicy),
      sep
    );
  }
  return combined;
}

export function countUntranslatedSegments(segments: Segment[]): number {
  let count = 0;
  for (const seg of segments) {
    if (seg.source.trim().length > 0 && seg.target.trim().length === 0) {
      count++;
    }
  }
  return count;
}

/* ==========================================================================
   1. DOCX (Microsoft Word) — Import & Style-Preserving Round-Trip Export
   ========================================================================== */

function getRunFormattingKey(rEl: Element, serializer: XMLSerializer): string {
  const rPr = rEl.getElementsByTagNameNS(WORD_NS, 'rPr')[0];
  if (!rPr) return '';
  return serializer.serializeToString(rPr);
}

function hasInlineFormatting(rPrEl: Element | undefined): boolean {
  if (!rPrEl) return false;
  const notable = [
    'b',
    'i',
    'u',
    'strike',
    'highlight',
    'color',
    'vertAlign',
    'shd',
  ];
  return notable.some(
    (tag) => rPrEl.getElementsByTagNameNS(WORD_NS, tag).length > 0
  );
}

function runHasProtectedElement(rEl: Element): boolean {
  const stack: Element[] = [rEl];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const child of Array.from(current.childNodes)) {
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      if (DOCX_PROTECTED_RUN_ELEMENTS.has(el.localName)) {
        return true;
      }
      if (el.localName !== 'rPr') {
        stack.push(el);
      }
    }
  }
  return false;
}

function paragraphHasProtectedNodes(pEl: Element): boolean {
  for (const child of Array.from(pEl.childNodes)) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const local = el.localName;
    if (local === 'pPr') continue;
    if (DOCX_PROTECTED_PARAGRAPH_NODES.has(local)) {
      return true;
    }
    if (local === 'r' && runHasProtectedElement(el)) {
      return true;
    }
    if (DOCX_INLINE_CONTAINERS.has(local) && paragraphHasProtectedNodes(el)) {
      return true;
    }
  }
  return false;
}

function getRunVisibleText(rEl: Element): string {
  let out = '';
  for (const child of Array.from(rEl.childNodes)) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const local = el.localName;
    if (local === 't') {
      out += el.textContent ?? '';
    } else if (local === 'tab') {
      out += '\t';
    } else if (local === 'br') {
      out += '\n';
    }
  }
  return out;
}

function containerHasVisibleText(container: Element): boolean {
  for (const node of Array.from(container.childNodes)) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as Element;
    const local = el.localName;
    if (DOCX_SKIPPED_CONTAINERS.has(local)) continue;
    if (local === 'r' && getRunVisibleText(el).length > 0) {
      return true;
    }
    if (DOCX_INLINE_CONTAINERS.has(local) && containerHasVisibleText(el)) {
      return true;
    }
  }
  return false;
}

function collectParagraphTextRuns(pEl: Element): Element[] {
  const runs: Element[] = [];

  const visitChildren = (container: Element) => {
    for (const node of Array.from(container.childNodes)) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;
      const local = el.localName;
      if (DOCX_SKIPPED_CONTAINERS.has(local)) {
        continue;
      }
      if (local === 'r') {
        if (getRunVisibleText(el).length > 0) {
          runs.push(el);
        }
      } else if (DOCX_INLINE_CONTAINERS.has(local)) {
        visitChildren(el);
      }
    }
  };

  visitChildren(pEl);
  return runs;
}

/**
 * Surgically strips ONLY text-carrying `<w:t>` / `<w:tab>` / `<w:br>` nodes
 * (and plain text `<w:r>` runs that become empty afterward) while NEVER
 * deleting footnotes, endnotes, drawings, objects, fields, comments,
 * bookmarks, or `<w:hyperlink>` nodes.
 */
function removeParagraphTextNodes(container: Element): void {
  for (const child of Array.from(container.childNodes)) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const local = el.localName;

    if (DOCX_SKIPPED_CONTAINERS.has(local)) {
      continue;
    }

    if (
      local === 'bookmarkStart' ||
      local === 'bookmarkEnd' ||
      local === 'commentRangeStart' ||
      local === 'commentRangeEnd' ||
      local === 'sectPr'
    ) {
      continue;
    }

    if (local === 'r') {
      const isProtectedRun = runHasProtectedElement(el);

      // Remove only text-carrying children inside this run
      for (const rChild of Array.from(el.childNodes)) {
        if (rChild.nodeType !== Node.ELEMENT_NODE) continue;
        const rChildEl = rChild as Element;
        if (DOCX_TEXT_RUN_CHILDREN.has(rChildEl.localName)) {
          el.removeChild(rChildEl);
        }
      }

      // Never delete a protected run; only delete a plain run if no non-rPr elements remain
      if (!isProtectedRun) {
        const hasRemainingContent = Array.from(el.childNodes).some(
          (n) =>
            n.nodeType === Node.ELEMENT_NODE &&
            (n as Element).localName !== 'rPr'
        );
        if (!hasRemainingContent) {
          container.removeChild(el);
        }
      }
      continue;
    }

    if (local === 'hyperlink' || local === 'fldSimple') {
      // Never remove <w:hyperlink> or <w:fldSimple>; only strip plain text inside them
      removeParagraphTextNodes(el);
      continue;
    }

    if (DOCX_INLINE_CONTAINERS.has(local)) {
      removeParagraphTextNodes(el);
      const hasRemainingElements = Array.from(el.childNodes).some(
        (n) => n.nodeType === Node.ELEMENT_NODE
      );
      if (!hasRemainingElements) {
        container.removeChild(el);
      }
    }
  }
}

/**
 * Places a temporary DOM comment anchor at the exact location where translated
 * runs should be inserted — preserving relative order with footnotes, bookmarks,
 * comments, and keeping single-hyperlink paragraphs clickable inside `<w:hyperlink>`.
 */
function placeDocxInsertionAnchor(doc: Document, pEl: Element): Comment {
  const anchor = doc.createComment('hermes-text-anchor');

  // If all text runs in this paragraph reside inside a single <w:hyperlink>,
  // insert translated runs directly inside that <w:hyperlink> so the link stays live.
  const directTextChildren = Array.from(pEl.childNodes).filter((n) => {
    if (n.nodeType !== Node.ELEMENT_NODE) return false;
    const el = n as Element;
    if (el.localName === 'r') return getRunVisibleText(el).length > 0;
    if (DOCX_INLINE_CONTAINERS.has(el.localName)) {
      return containerHasVisibleText(el);
    }
    return false;
  }) as Element[];

  if (
    directTextChildren.length === 1 &&
    directTextChildren[0].localName === 'hyperlink'
  ) {
    const hyperlinkEl = directTextChildren[0];
    const firstHyperlinkRun = Array.from(hyperlinkEl.childNodes).find(
      (n) =>
        n.nodeType === Node.ELEMENT_NODE &&
        (n as Element).localName === 'r' &&
        getRunVisibleText(n as Element).length > 0
    );
    if (firstHyperlinkRun) {
      hyperlinkEl.insertBefore(anchor, firstHyperlinkRun);
    } else {
      hyperlinkEl.appendChild(anchor);
    }
    return anchor;
  }

  if (directTextChildren.length > 0) {
    pEl.insertBefore(anchor, directTextChildren[0]);
    return anchor;
  }

  // Fallback: place after <w:pPr> (or at end)
  const pPr = Array.from(pEl.childNodes).find(
    (n) => n.nodeType === Node.ELEMENT_NODE && (n as Element).localName === 'pPr'
  );
  if (pPr && pPr.nextSibling) {
    pEl.insertBefore(anchor, pPr.nextSibling);
  } else {
    pEl.appendChild(anchor);
  }
  return anchor;
}

async function importDocxFile(
  file: File,
  sourceLang = 'auto'
): Promise<ImportedProjectPayload> {
  const buffer = await file.arrayBuffer();
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message.toLowerCase() : '';
    if (rawMsg.includes('encrypted')) {
      throw new Error(
        'Şifreli veya parola korumalı .docx dosyaları açılamaz. Lütfen şifresiz bir Word belgesi yükleyin.'
      );
    }
    throw new Error(
      'Bozuk veya geçersiz .docx dosyası: Word ZIP arşivi okunamadı (eski .doc biçimi veya hasarlı dosya olabilir).'
    );
  }

  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error(
      'Geçersiz .docx dosyası: arşiv içinde word/document.xml bulunamadı.'
    );
  }

  let xmlText: string;
  try {
    xmlText = await docFile.async('string');
  } catch {
    throw new Error(
      'Bozuk .docx dosyası: word/document.xml sıkıştırılmış içeriği okunamadı.'
    );
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error(
      'Bozuk .docx dosyası: Word belge XML içeriği ayrıştırılamadı.'
    );
  }

  const serializer = new XMLSerializer();
  const paragraphs = Array.from(doc.getElementsByTagNameNS(WORD_NS, 'p'));
  const segments: Segment[] = [];
  let segIndex = 1;

  paragraphs.forEach((pEl, pIdx) => {
    const runs = collectParagraphTextRuns(pEl);
    if (runs.length === 0) return;

    const runInfos = runs
      .map((rEl) => {
        const text = getRunVisibleText(rEl);
        const rPrEl = rEl.getElementsByTagNameNS(WORD_NS, 'rPr')[0];
        const rPrXml = getRunFormattingKey(rEl, serializer);
        return { text, rPrEl, rPrXml };
      })
      .filter((info) => info.text.length > 0);

    if (runInfos.length === 0) return;

    // Determine whether paragraph has mixed inline styles (e.g. bold/italic spans)
    const distinctKeys = new Set(runInfos.map((r) => r.rPrXml));
    const hasMixedFormatting =
      distinctKeys.size > 1 &&
      runInfos.some((r) => hasInlineFormatting(r.rPrEl));

    // Merge consecutive runs sharing the same formatting key
    const merged: Array<{ text: string; rPrXml: string; isStyled: boolean }> =
      [];
    for (const info of runInfos) {
      const prev = merged[merged.length - 1];
      if (prev && prev.rPrXml === info.rPrXml) {
        prev.text += info.text;
      } else {
        merged.push({
          text: info.text,
          rPrXml: info.rPrXml,
          isStyled: hasInlineFormatting(info.rPrEl),
        });
      }
    }

    let sourceStr = '';
    const docxTags: Record<string, string> = {};

    if (!hasMixedFormatting) {
      sourceStr = merged.map((m) => m.text).join('');
    } else {
      const baseKey =
        merged.find((m) => !m.isStyled)?.rPrXml ?? merged[0].rPrXml;
      let tagNum = 1;
      for (const span of merged) {
        if (span.rPrXml !== baseKey && span.text.trim().length > 0) {
          const id = String(tagNum++);
          docxTags[id] = span.rPrXml;
          sourceStr += `[${id}]${span.text}[/${id}]`;
        } else {
          sourceStr += span.text;
        }
      }
    }

    const trimmed = sourceStr.trim();
    if (!trimmed) return;

    const hasInlineDocxTags = Object.keys(docxTags).length > 0;
    const sentences = hasInlineDocxTags
      ? [trimmed]
      : splitLineIntoSentences(trimmed, sourceLang);
    const parts = sentences.length > 0 ? sentences : [trimmed];
    const groupId = parts.length > 1 ? `docx-p-${pIdx}` : undefined;

    parts.forEach((sentence, sIdx) => {
      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: sentence,
        target: '',
        meta: {
          paragraphIndex: pIdx,
          ...(groupId ? { exportGroupId: groupId } : {}),
          ...(sIdx > 0 ? { joinWithPrev: ' ' as const } : {}),
          docxTags: hasInlineDocxTags ? docxTags : undefined,
        },
      });
      segIndex++;
    });
  });

  if (segments.length === 0) {
    throw new Error(
      '.docx dosyasında çevrilebilir metin paragrafı bulunamadı (belge boş veya yalnızca görsel içeriyor olabilir).'
    );
  }

  const assetKey = `docx-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  setDocxBinaryBuffer(assetKey, buffer);

  // Tauri/SQLite persists the full binary buffer into `project_blobs` with no size cap.
  // Only the browser localStorage fallback needs an inline base64 payload (capped at 1.2 MB).
  const originalPayload = isTauriRuntime()
    ? undefined
    : buffer.byteLength <= 1_200_000
      ? arrayBufferToBase64(buffer)
      : undefined;

  return {
    projectName: file.name,
    importedFile: {
      format: 'docx',
      fileName: file.name,
      originalPayload,
      docxAssetKey: assetKey,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

function buildDocxRun(
  doc: Document,
  text: string,
  rPrXml: string | null
): Element {
  const rEl = doc.createElementNS(WORD_NS, 'w:r');
  if (rPrXml) {
    const parser = new DOMParser();
    const rPrDoc = parser.parseFromString(rPrXml, 'application/xml');
    if (rPrDoc.documentElement && !rPrDoc.querySelector('parsererror')) {
      rEl.appendChild(doc.importNode(rPrDoc.documentElement, true));
    }
  }

  const lines = text.split('\n');
  lines.forEach((line, idx) => {
    if (idx > 0) {
      rEl.appendChild(doc.createElementNS(WORD_NS, 'w:br'));
    }
    const tEl = doc.createElementNS(WORD_NS, 'w:t');
    tEl.setAttributeNS(XML_NS, 'xml:space', 'preserve');
    tEl.textContent = line;
    rEl.appendChild(tEl);
  });

  return rEl;
}

async function exportDocxProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'docx') {
    throw new Error('Bu proje .docx olarak içe aktarılmamış.');
  }

  let buffer: ArrayBuffer | undefined;
  if (info.docxAssetKey) {
    buffer = getDocxBinaryBuffer(info.docxAssetKey);
  }
  if (!buffer && info.originalPayload) {
    try {
      buffer = base64ToArrayBuffer(info.originalPayload);
    } catch {
      throw new Error(
        'Kaydedilmiş .docx arşiv verisi bozuk. Lütfen orijinal Word dosyasını yeniden içe aktarın.'
      );
    }
  }
  if (!buffer && isTauriRuntime()) {
    const persisted = await loadProjectBlob(project.id);
    if (persisted) {
      buffer = persisted;
      if (info.docxAssetKey) {
        setDocxBinaryBuffer(info.docxAssetKey, persisted);
      }
    }
  }

  if (!buffer) {
    throw new Error(
      isTauriRuntime()
        ? 'Orijinal .docx arşivi veritabanında bulunamadı. Lütfen orijinal Word dosyasını yeniden içe aktarın.'
        : 'Orijinal .docx arşivi bellekte bulunamadı (tarayıcı modunda 1.2 MB üzeri Word dosyaları yeniden açılışta tekrar içe aktarılmalıdır).'
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Orijinal .docx arşivi okunamadı.');
  }

  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('word/document.xml bulunamadı.');
  }

  const xmlText = await docFile.async('string');
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Word XML şablonu ayrıştırılamadı.');
  }

  const serializer = new XMLSerializer();
  const paragraphs = Array.from(doc.getElementsByTagNameNS(WORD_NS, 'p'));

  // Group split sub-segments belonging to the same original DOCX paragraph
  // and collect paragraphs absorbed via cross-paragraph merges.
  const groupedByParagraph = new Map<number, Segment[]>();
  const consumedParagraphIndices = new Set<number>();

  for (const seg of segments) {
    const pIdx = seg.meta?.paragraphIndex;
    if (pIdx !== undefined && paragraphs[pIdx]) {
      const list = groupedByParagraph.get(pIdx);
      if (list) {
        list.push(seg);
      } else {
        groupedByParagraph.set(pIdx, [seg]);
      }
    }
    if (Array.isArray(seg.meta?.consumedParagraphIndices)) {
      for (const cIdx of seg.meta.consumedParagraphIndices) {
        consumedParagraphIndices.add(cIdx);
      }
    }
  }

  for (const [pIdx, group] of groupedByParagraph.entries()) {
    const pEl = paragraphs[pIdx];
    if (!pEl) continue;

    const finalText = combineGroupSegmentTexts(group, ' ', emptySegmentPolicy);
    let mergedDocxTags: Record<string, string> | undefined;
    for (const seg of group) {
      if (seg.meta?.docxTags) {
        mergedDocxTags = { ...(mergedDocxTags ?? {}), ...seg.meta.docxTags };
      }
    }

    const existingRuns = collectParagraphTextRuns(pEl);
    if (existingRuns.length === 0) continue;

    // Preserve base rPr from the first non-styled text run (or first text run)
    const baseRun =
      existingRuns.find(
        (r) =>
          !hasInlineFormatting(r.getElementsByTagNameNS(WORD_NS, 'rPr')[0])
      ) ?? existingRuns[0];
    const baseRPrXml = getRunFormattingKey(baseRun, serializer) || null;

    // Anchor insertion point before stripping plain text runs so footnotes,
    // endnotes, bookmarks, comments, drawings, fields, and hyperlinks stay in order.
    const anchor = placeDocxInsertionAnchor(doc, pEl);
    removeParagraphTextNodes(pEl);

    const insertRun = (runEl: Element) => {
      if (anchor.parentNode) {
        anchor.parentNode.insertBefore(runEl, anchor);
      } else {
        pEl.appendChild(runEl);
      }
    };

    if (finalText.length > 0) {
      if (!mergedDocxTags || Object.keys(mergedDocxTags).length === 0) {
        const cleanText = finalText.replace(/\[\/?\d+\]/g, '');
        if (cleanText.length > 0) {
          insertRun(buildDocxRun(doc, cleanText, baseRPrXml));
        }
      } else {
        const tagRegex = /\[(\d+)\]([\s\S]*?)\[\/\1\]/g;
        let lastIdx = 0;
        for (const m of finalText.matchAll(tagRegex)) {
          const start = m.index ?? 0;
          if (start > lastIdx) {
            const plain = finalText.slice(lastIdx, start);
            insertRun(buildDocxRun(doc, plain, baseRPrXml));
          }
          const tagId = m[1];
          const innerText = m[2];
          const rPrXml = mergedDocxTags[tagId] ?? baseRPrXml;
          insertRun(buildDocxRun(doc, innerText, rPrXml));
          lastIdx = start + m[0].length;
        }
        if (lastIdx < finalText.length) {
          const tail = finalText.slice(lastIdx).replace(/\[\/?\d+\]/g, '');
          if (tail.length > 0) {
            insertRun(buildDocxRun(doc, tail, baseRPrXml));
          }
        }
      }
    }

    if (anchor.parentNode) {
      anchor.parentNode.removeChild(anchor);
    }
  }

  // Cleanly remove or clear paragraphs consumed by consecutive DOCX paragraph merges.
  // Preserves OOXML validity (never removes a paragraph holding <w:sectPr>, footnotes,
  // endnotes, drawings, bookmarks, comments, hyperlinks, fields, or the sole <w:p> inside <w:tc>).
  for (const cIdx of consumedParagraphIndices) {
    if (groupedByParagraph.has(cIdx)) continue;
    const consumedPEl = paragraphs[cIdx];
    if (!consumedPEl) continue;

    const hasSectPr =
      consumedPEl.getElementsByTagNameNS(WORD_NS, 'sectPr').length > 0;
    const hasProtected = paragraphHasProtectedNodes(consumedPEl);
    const parentEl = consumedPEl.parentElement;
    const isSoleParagraphInTableCell =
      parentEl?.localName === 'tc' &&
      Array.from(parentEl.childNodes).filter(
        (n) =>
          n.nodeType === Node.ELEMENT_NODE &&
          (n as Element).localName === 'p'
      ).length <= 1;

    if (
      !hasSectPr &&
      !hasProtected &&
      !isSoleParagraphInTableCell &&
      consumedPEl.parentNode
    ) {
      consumedPEl.parentNode.removeChild(consumedPEl);
    } else {
      removeParagraphTextNodes(consumedPEl);
    }
  }

  const updatedXml = serializer.serializeToString(doc);
  zip.file('word/document.xml', updatedXml);
  const outBytes = await zip.generateAsync({
    type: 'uint8array',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });

  return saveExportedFile(
    buildTranslatedFileName(info.fileName, 'docx'),
    outBytes,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

/* ==========================================================================
   2. SRT (SubRip Subtitles) — Import & Timecode-Preserving Export
   ========================================================================== */

const SRT_TIMECODE_RE = /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/;
const SRT_TIMELINE_RE =
  /^(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})(?:\s+.*)?$/;

export function parseSrtTimeToMs(timeStr: string): number | null {
  const m = timeStr.trim().match(SRT_TIMECODE_RE);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const ss = Number(m[3]);
  if (mm > 59 || ss > 59) return null;
  const ms = Number(m[4].padEnd(3, '0'));
  return ((hh * 60 + mm) * 60 + ss) * 1000 + ms;
}

export function computeSrtDurationSec(
  startTime?: string,
  endTime?: string
): number | undefined {
  if (!startTime || !endTime) return undefined;
  const startMs = parseSrtTimeToMs(startTime);
  const endMs = parseSrtTimeToMs(endTime);
  if (startMs === null || endMs === null) return undefined;
  return Number(Math.max(0.1, (endMs - startMs) / 1000).toFixed(2));
}

function splitSrtIntoCueBlocks(raw: string): string[] {
  const lines = raw.split(/\r?\n/);
  const blocks: string[] = [];
  let current: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      if (current.length > 0) {
        blocks.push(current.join('\n'));
        current = [];
      }
      continue;
    }

    // Handle malformed SRTs missing a blank line before the next numbered cue
    const nextTrimmed = (lines[i + 1] ?? '').trim();
    if (
      current.length >= 2 &&
      /^\d+$/.test(trimmed) &&
      SRT_TIMELINE_RE.test(nextTrimmed)
    ) {
      blocks.push(current.join('\n'));
      current = [line];
      continue;
    }

    // Handle malformed SRTs missing both a blank line and cue index before the next timecode line
    if (
      current.length >= 2 &&
      current.some((l) => SRT_TIMELINE_RE.test(l.trim())) &&
      SRT_TIMELINE_RE.test(trimmed)
    ) {
      blocks.push(current.join('\n'));
      current = [line];
      continue;
    }

    current.push(line);
  }

  if (current.length > 0) {
    blocks.push(current.join('\n'));
  }

  return blocks;
}

async function importSrtFile(file: File): Promise<ImportedProjectPayload> {
  const raw = (await file.text()).replace(/^\uFEFF/, '');
  assertNonBinaryText(raw, '.srt');

  if (!raw.trim()) {
    throw new Error('Yüklenen .srt altyazı dosyası boş.');
  }

  const blocks = splitSrtIntoCueBlocks(raw.trim());
  const segments: Segment[] = [];
  let segIndex = 1;

  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const timeLineIdx = lines.findIndex((l) => SRT_TIMELINE_RE.test(l.trim()));
    if (timeLineIdx === -1) continue;

    const match = lines[timeLineIdx].trim().match(SRT_TIMELINE_RE);
    if (!match) continue;

    const startTime = match[1];
    const endTime = match[2];
    const startMs = parseSrtTimeToMs(startTime);
    const endMs = parseSrtTimeToMs(endTime);
    if (startMs === null || endMs === null) continue;

    const srtIndex =
      timeLineIdx > 0 && /^\d+$/.test(lines[timeLineIdx - 1].trim())
        ? Number(lines[timeLineIdx - 1].trim())
        : segIndex;

    const durationSec = Math.max(0.1, (endMs - startMs) / 1000);

    const textBody = lines
      .slice(timeLineIdx + 1)
      .join('\n')
      .trim();
    if (!textBody) continue;

    segments.push({
      id: `seg-${segIndex}`,
      index: segIndex,
      lineGroup: segIndex - 1,
      source: textBody,
      target: '',
      meta: {
        srtIndex,
        startTime,
        endTime,
        durationSec: Number(durationSec.toFixed(2)),
      },
    });
    segIndex++;
  }

  if (segments.length === 0) {
    throw new Error(
      "Geçersiz .srt dosyası: '00:00:01,000 --> 00:00:04,000' biçiminde geçerli zaman kodlu ve metin içeren altyazı bloğu bulunamadı."
    );
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'srt',
      fileName: file.name,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

async function exportSrtProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'srt') {
    throw new Error('Bu proje .srt olarak içe aktarılmamış.');
  }

  // Recombine sub-segments split from the same SRT cue while keeping merged cues sequential (1..N)
  const cueGroups: Segment[][] = [];
  const groupIndexById = new Map<string, number>();

  for (const seg of segments) {
    const groupId = seg.meta?.exportGroupId;
    if (groupId && groupIndexById.has(groupId)) {
      cueGroups[groupIndexById.get(groupId)!].push(seg);
    } else {
      if (groupId) {
        groupIndexById.set(groupId, cueGroups.length);
      }
      cueGroups.push([seg]);
    }
  }

  const blocks = cueGroups.map((group, idx) => {
    const num = idx + 1;
    const first = group[0];
    const last = group[group.length - 1];
    const start = first.meta?.startTime ?? '00:00:00,000';
    const end = last.meta?.endTime ?? first.meta?.endTime ?? '00:00:02,000';
    const text = combineGroupSegmentTexts(group, ' ', emptySegmentPolicy).trim();
    return `${num}\r\n${start} --> ${end}\r\n${text}`;
  });

  const content = blocks.join('\r\n\r\n') + '\r\n';
  return saveExportedFile(
    buildTranslatedFileName(info.fileName, 'srt'),
    content,
    'text/plain;charset=utf-8'
  );
}

/* ==========================================================================
   3. JSON (Localization Key-Value Files) — Import & Structure-Preserving Export
   ========================================================================== */

type JsonPathPart = string | number;

function formatJsonPath(parts: JsonPathPart[]): string {
  return parts.reduce<string>((acc, part) => {
    if (typeof part === 'number') {
      return `${acc}[${part}]`;
    }
    if (!acc) return part;
    return part.includes('.') ? `${acc}["${part}"]` : `${acc}.${part}`;
  }, '');
}

function parseLegacyJsonPath(path: string): JsonPathPart[] {
  const parts: JsonPathPart[] = [];
  const tokenRe = /\["([^"]+)"\]|([^.[\]]+)|\[(\d+)\]/g;
  for (const m of path.matchAll(tokenRe)) {
    if (m[1] !== undefined) parts.push(m[1]);
    else if (m[2] !== undefined) parts.push(m[2]);
    else if (m[3] !== undefined) parts.push(Number(m[3]));
  }
  return parts;
}

function setAtJsonPathParts(
  root: unknown,
  parts: JsonPathPart[],
  value: string
): void {
  if (parts.length === 0 || root === null || typeof root !== 'object') return;
  let current: Record<string | number, unknown> = root as Record<
    string | number,
    unknown
  >;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const next = current[key];
    if (next === undefined || next === null || typeof next !== 'object') return;
    current = next as Record<string | number, unknown>;
  }
  current[parts[parts.length - 1]] = value;
}

function setAtLegacyKeyPath(root: unknown, path: string, value: string): void {
  if (!path || root === null || typeof root !== 'object') return;
  const rootObj = root as Record<string, unknown>;
  // Backwards compatibility for flat JSON keys containing dots (e.g. {"auth.login.title": "..."})
  if (Object.prototype.hasOwnProperty.call(rootObj, path)) {
    rootObj[path] = value;
    return;
  }
  setAtJsonPathParts(root, parseLegacyJsonPath(path), value);
}

async function importJsonFile(file: File): Promise<ImportedProjectPayload> {
  const raw = (await file.text()).replace(/^\uFEFF/, '');
  assertNonBinaryText(raw, '.json');

  if (!raw.trim()) {
    throw new Error('Yüklenen JSON dosyası boş.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      'Geçersiz JSON dosyası: Söz dizimi (syntax) hatası nedeniyle dosya ayrıştırılamadı.'
    );
  }

  if (parsed === null || typeof parsed !== 'object') {
    throw new Error(
      'Geçersiz JSON yapısı: Yerelleştirme dosyasının kök elemanı bir nesne ({...}) veya dizi ([...]) olmalıdır.'
    );
  }

  const segments: Segment[] = [];
  let segIndex = 1;

  const walk = (node: unknown, path: JsonPathPart[]) => {
    if (typeof node === 'string') {
      if (node.trim().length === 0) return;
      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: node,
        target: '',
        meta: {
          keyPath: formatJsonPath(path),
          jsonPath: path,
        },
      });
      segIndex++;
    } else if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, [...path, idx]));
    } else if (node !== null && typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        walk(v, [...path, k]);
      }
    }
  };

  walk(parsed, []);

  if (segments.length === 0) {
    throw new Error(
      'JSON dosyasında çevrilebilir metin (string) değeri bulunamadı.'
    );
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'json',
      fileName: file.name,
      originalPayload: raw,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

async function exportJsonProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'json' || !info.originalPayload) {
    throw new Error('Orijinal JSON yapısı bulunamadı.');
  }

  let clone: unknown;
  try {
    clone = JSON.parse(info.originalPayload) as unknown;
  } catch {
    throw new Error('Orijinal JSON şablonu ayrıştırılamadı.');
  }

  // Group split sub-segments targeting the same JSON key/path so they recombine cleanly
  const jsonGroups = new Map<string, Segment[]>();
  for (const seg of segments) {
    const hasJsonPath =
      Array.isArray(seg.meta?.jsonPath) && seg.meta.jsonPath.length > 0;
    const slotKey = hasJsonPath
      ? `jp:${JSON.stringify(seg.meta!.jsonPath)}`
      : seg.meta?.keyPath
        ? `kp:${seg.meta.keyPath}`
        : null;
    if (!slotKey) continue;
    const list = jsonGroups.get(slotKey);
    if (list) {
      list.push(seg);
    } else {
      jsonGroups.set(slotKey, [seg]);
    }
  }

  for (const group of jsonGroups.values()) {
    const first = group[0];
    const finalText = combineGroupSegmentTexts(group, ' ', emptySegmentPolicy);
    if (Array.isArray(first.meta?.jsonPath) && first.meta.jsonPath.length > 0) {
      setAtJsonPathParts(clone, first.meta.jsonPath, finalText);
    } else if (first.meta?.keyPath) {
      setAtLegacyKeyPath(clone, first.meta.keyPath, finalText);
    }
  }

  const outJson = JSON.stringify(clone, null, 2) + '\n';
  return saveExportedFile(
    buildTranslatedFileName(info.fileName, 'json'),
    outJson,
    'application/json;charset=utf-8'
  );
}

/* ==========================================================================
   4. XLIFF (.xliff / .xlf) — Import (1.2 & 2.0) & Lossless XML Export
   ========================================================================== */

const XML_LIKE_TAG_RE = /<\/?[a-zA-Z_][\w:.-]*(?:\s[^<>]*)?\/?>/;
const XML_ENTITY_RE = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/;
const CDATA_RE = /<!\[CDATA\[[\s\S]*?\]\]>/;

function escapeXmlAttrValue(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlTextForInline(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serializeXliffNode(
  node: Node,
  inheritedDefaultNs: string | null
): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeXmlTextForInline(node.nodeValue ?? '');
  }
  if (node.nodeType === Node.CDATA_SECTION_NODE) {
    return `<![CDATA[${node.nodeValue ?? ''}]]>`;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }

  const el = node as Element;
  const tagName = el.tagName;
  const attrs: string[] = [];
  let nextDefaultNs = inheritedDefaultNs;

  for (const attr of Array.from(el.attributes)) {
    if (attr.name === 'xmlns') {
      if (attr.value === inheritedDefaultNs) {
        // Omit redundant default namespace inherited from <xliff>
        continue;
      }
      nextDefaultNs = attr.value;
    }
    attrs.push(`${attr.name}="${escapeXmlAttrValue(attr.value)}"`);
  }

  const attrPart = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
  if (el.childNodes.length === 0) {
    return `<${tagName}${attrPart}/>`;
  }

  let inner = '';
  for (const child of Array.from(el.childNodes)) {
    inner += serializeXliffNode(child, nextDefaultNs);
  }
  return `<${tagName}${attrPart}>${inner}</${tagName}>`;
}

/**
 * Extracts `<source>` / `<target>` content preserving XLIFF 1.2 / 2.0 inline
 * tags (`<g>`, `<x/>`, `<ph>`, `<bpt>`, `<ept>`, `<it>`, `<mrk>`, `<pc>`, `<sc/>`, `<ec/>`),
 * CDATA blocks, and escaped XML entities (`&lt;`, `&gt;`, `&amp;`) losslessly.
 */
function extractXliffElementContent(
  el: Element | undefined,
  rootNs: string | null
): string {
  if (!el) return '';
  let out = '';
  for (const child of Array.from(el.childNodes)) {
    out += serializeXliffNode(child, rootNs);
  }
  return out.trim();
}

function buildRootXmlnsDecls(rootEl: Element): string {
  const decls: string[] = [];
  let hasDefaultXmlns = false;

  for (const attr of Array.from(rootEl.attributes)) {
    if (attr.name === 'xmlns' || attr.name.startsWith('xmlns:')) {
      if (attr.name === 'xmlns') hasDefaultXmlns = true;
      decls.push(`${attr.name}="${escapeXmlAttrValue(attr.value)}"`);
    }
  }
  if (!hasDefaultXmlns && rootEl.namespaceURI && !rootEl.prefix) {
    decls.push(`xmlns="${escapeXmlAttrValue(rootEl.namespaceURI)}"`);
  }
  return decls.length > 0 ? ` ${decls.join(' ')}` : '';
}

function sanitizeBareAmpersands(xmlFragment: string): string {
  return xmlFragment.replace(
    /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g,
    '&amp;'
  );
}

/**
 * Writes translated text into an XLIFF `<target>` element, parsing valid inline
 * XML tags (`<g>`, `<x/>`, `<ph>`, `<bpt>`, `<ept>`, `<it>`, `<mrk>`, `<pc>`, `<sc/>`, `<ec/>`)
 * into real DOM XML nodes in the document's namespace.
 * If a translator accidentally breaks a tag (malformed XML), safely falls back
 * to escaped plain text instead of crashing and flags `fallbackUsed: true`.
 */
function populateXliffTargetElement(
  doc: Document,
  targetEl: Element,
  text: string,
  parser: DOMParser,
  rootXmlnsDecls: string
): { fallbackUsed: boolean } {
  while (targetEl.firstChild) {
    targetEl.removeChild(targetEl.firstChild);
  }

  if (text.length === 0) {
    return { fallbackUsed: false };
  }

  const hasTags = XML_LIKE_TAG_RE.test(text);
  const hasCdata = CDATA_RE.test(text);
  const hasEntities = XML_ENTITY_RE.test(text);

  if (!hasTags && !hasCdata && !hasEntities) {
    targetEl.textContent = text;
    return { fallbackUsed: false };
  }

  let fragment = sanitizeBareAmpersands(text);
  if (!hasTags && !hasCdata) {
    fragment = fragment.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  const wrapperXml = `<__hermes_target__${rootXmlnsDecls}>${fragment}</__hermes_target__>`;
  const fragDoc = parser.parseFromString(wrapperXml, 'application/xml');
  const hasError =
    fragDoc.querySelector('parsererror') !== null ||
    fragDoc.getElementsByTagName('parsererror').length > 0 ||
    fragDoc.documentElement?.localName !== '__hermes_target__';

  if (hasError || !fragDoc.documentElement) {
    // Graceful fallback: keep output XML valid instead of crashing
    targetEl.textContent = text;
    return { fallbackUsed: true };
  }

  for (const child of Array.from(fragDoc.documentElement.childNodes)) {
    targetEl.appendChild(doc.importNode(child, true));
  }
  return { fallbackUsed: false };
}

function parseXliffMaxChars(el: Element | null | undefined): number | undefined {
  if (!el) return undefined;

  const maxWidthRaw = el.getAttribute('maxwidth')?.trim();
  const sizeUnitRaw = el.getAttribute('size-unit')?.trim().toLowerCase();
  if (maxWidthRaw) {
    const isCharUnit =
      !sizeUnitRaw ||
      sizeUnitRaw === 'char' ||
      sizeUnitRaw === 'chars' ||
      sizeUnitRaw === 'character' ||
      sizeUnitRaw === 'characters' ||
      sizeUnitRaw === 'glyph';
    if (isCharUnit && /^\d+$/.test(maxWidthRaw)) {
      const parsed = Number.parseInt(maxWidthRaw, 10);
      if (parsed > 0 && parsed <= 100_000) return parsed;
    }
  }

  for (const attr of Array.from(el.attributes)) {
    const local = (attr.localName || attr.name).toLowerCase();
    if (local === 'sizerestriction' || local.endsWith(':sizerestriction')) {
      const val = attr.value.trim();
      const parts = val.split(',').map((p) => p.trim());
      const maxPart = parts.length === 2 ? parts[1] : parts[0];
      if (/^\d+$/.test(maxPart)) {
        const parsed = Number.parseInt(maxPart, 10);
        if (parsed > 0 && parsed <= 100_000) return parsed;
      }
    }
  }

  return undefined;
}

async function importXliffFile(file: File): Promise<ImportedProjectPayload> {
  const raw = (await file.text()).replace(/^\uFEFF/, '');
  assertNonBinaryText(raw, 'XLIFF');

  if (!raw.trim()) {
    throw new Error('Yüklenen XLIFF dosyası boş.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(raw, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement) {
    throw new Error(
      'Geçersiz XLIFF / XML dosyası: XML yapısı bozuk olduğu için ayrıştırılamadı.'
    );
  }

  const rootLocal = (
    doc.documentElement.localName || doc.documentElement.nodeName
  ).toLowerCase();
  if (!rootLocal.endsWith('xliff')) {
    throw new Error(
      `Geçersiz XLIFF dosyası: Kök <xliff> etiketi yerine <${doc.documentElement.nodeName}> bulundu.`
    );
  }

  const rootNs = doc.documentElement.namespaceURI;
  const segments: Segment[] = [];
  let segIndex = 1;

  // Try XLIFF 1.2 <trans-unit> first (namespace-aware)
  const transUnits = getElementsByLocalName(doc, 'trans-unit');
  if (transUnits.length > 0) {
    transUnits.forEach((tu, idx) => {
      const srcEl = getFirstChildByLocalName(tu, 'source');
      const tgtEl = getFirstChildByLocalName(tu, 'target');
      const src = extractXliffElementContent(srcEl, rootNs);
      const tgt = extractXliffElementContent(tgtEl, rootNs);
      if (!src && !tgt) return;

      const maxChars =
        parseXliffMaxChars(tu) ?? parseXliffMaxChars(tgtEl);

      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: src,
        target: tgt,
        ...(maxChars !== undefined ? { maxChars } : {}),
        meta: {
          unitId: tu.getAttribute('id') ?? String(idx + 1),
          xliffVersion: '1.2',
          xliffOrderIndex: idx,
        },
      });
      segIndex++;
    });
  } else {
    // Fallback to XLIFF 2.0 <unit> / <segment>
    const xliffSegments = getElementsByLocalName(doc, 'segment');
    xliffSegments.forEach((segEl, idx) => {
      const srcEl = getFirstChildByLocalName(segEl, 'source');
      const tgtEl = getFirstChildByLocalName(segEl, 'target');
      const src = extractXliffElementContent(srcEl, rootNs);
      const tgt = extractXliffElementContent(tgtEl, rootNs);
      if (!src && !tgt) return;

      const parentUnitId =
        segEl.parentElement?.getAttribute('id') ?? String(idx + 1);
      const maxChars =
        parseXliffMaxChars(segEl) ??
        parseXliffMaxChars(segEl.parentElement) ??
        parseXliffMaxChars(tgtEl);
      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: src,
        target: tgt,
        ...(maxChars !== undefined ? { maxChars } : {}),
        meta: {
          unitId: `${parentUnitId}:${idx}`,
          xliffVersion: '2.0',
          xliffOrderIndex: idx,
        },
      });
      segIndex++;
    });
  }

  if (segments.length === 0) {
    throw new Error(
      'XLIFF dosyasında çevrilebilir <source> segmenti bulunamadı.'
    );
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'xliff',
      fileName: file.name,
      originalPayload: raw,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

async function exportXliffProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'xliff' || !info.originalPayload) {
    throw new Error('Orijinal XLIFF içeriği bulunamadı.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(info.originalPayload, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement) {
    throw new Error('Orijinal XLIFF XML şablonu ayrıştırılamadı.');
  }

  const ns = doc.documentElement.namespaceURI;
  const prefix = doc.documentElement.prefix;
  const targetTagName = prefix ? `${prefix}:target` : 'target';
  const rootXmlnsDecls = buildRootXmlnsDecls(doc.documentElement);
  const malformedSegmentIndices: number[] = [];

  const createEmptyTargetEl = () =>
    ns ? doc.createElementNS(ns, targetTagName) : doc.createElement('target');

  const transUnits = getElementsByLocalName(doc, 'trans-unit');
  if (transUnits.length > 0) {
    const byIdFallback = new Map<string, Element>();
    transUnits.forEach((tu, idx) => {
      const id = tu.getAttribute('id') ?? String(idx + 1);
      if (!byIdFallback.has(id)) {
        byIdFallback.set(id, tu);
      }
    });

    const groupsByTu = new Map<Element, Segment[]>();
    for (const seg of segments) {
      const orderIdx = seg.meta?.xliffOrderIndex;
      const tu =
        orderIdx !== undefined && transUnits[orderIdx]
          ? transUnits[orderIdx]
          : seg.meta?.unitId
            ? byIdFallback.get(seg.meta.unitId)
            : undefined;
      if (!tu) continue;
      const list = groupsByTu.get(tu);
      if (list) list.push(seg);
      else groupsByTu.set(tu, [seg]);
    }

    for (const [tu, group] of groupsByTu.entries()) {
      const isUntranslatedGroup = group.every(
        (s) => s.target.trim().length === 0
      );
      const finalText = combineGroupSegmentTexts(
        group,
        ' ',
        emptySegmentPolicy
      );

      let targetEl = getFirstChildByLocalName(tu, 'target');
      if (!targetEl) {
        targetEl = createEmptyTargetEl();
        const srcEl = getFirstChildByLocalName(tu, 'source');
        if (srcEl && srcEl.nextSibling) {
          tu.insertBefore(targetEl, srcEl.nextSibling);
        } else {
          tu.appendChild(targetEl);
        }
      }

      if (isUntranslatedGroup && emptySegmentPolicy === 'keep-empty') {
        populateXliffTargetElement(doc, targetEl, '', parser, rootXmlnsDecls);
        targetEl.setAttribute('state', 'new');
      } else {
        const { fallbackUsed } = populateXliffTargetElement(
          doc,
          targetEl,
          finalText,
          parser,
          rootXmlnsDecls
        );
        if (fallbackUsed) {
          malformedSegmentIndices.push(group[0].index);
        }
      }
    }
  } else {
    const xliffSegments = getElementsByLocalName(doc, 'segment');
    const groupsBySegEl = new Map<Element, Segment[]>();
    for (const seg of segments) {
      const orderIdx = seg.meta?.xliffOrderIndex;
      const segEl =
        orderIdx !== undefined && xliffSegments[orderIdx]
          ? xliffSegments[orderIdx]
          : xliffSegments.find((el, idx) => {
              const parentId =
                el.parentElement?.getAttribute('id') ?? String(idx + 1);
              return seg.meta?.unitId === `${parentId}:${idx}`;
            });
      if (!segEl) continue;
      const list = groupsBySegEl.get(segEl);
      if (list) list.push(seg);
      else groupsBySegEl.set(segEl, [seg]);
    }

    for (const [segEl, group] of groupsBySegEl.entries()) {
      const isUntranslatedGroup = group.every(
        (s) => s.target.trim().length === 0
      );
      const finalText = combineGroupSegmentTexts(
        group,
        ' ',
        emptySegmentPolicy
      );

      let targetEl = getFirstChildByLocalName(segEl, 'target');
      if (!targetEl) {
        targetEl = createEmptyTargetEl();
        segEl.appendChild(targetEl);
      }

      if (isUntranslatedGroup && emptySegmentPolicy === 'keep-empty') {
        populateXliffTargetElement(doc, targetEl, '', parser, rootXmlnsDecls);
        if (!segEl.getAttribute('state')) {
          segEl.setAttribute('state', 'initial');
        }
      } else {
        const { fallbackUsed } = populateXliffTargetElement(
          doc,
          targetEl,
          finalText,
          parser,
          rootXmlnsDecls
        );
        if (fallbackUsed) {
          malformedSegmentIndices.push(group[0].index);
        }
      }
    }
  }

  const serializer = new XMLSerializer();
  const outXml = serializer.serializeToString(doc);
  const ext = info.fileName.toLowerCase().endsWith('.xlf') ? 'xlf' : 'xliff';
  const result = await saveExportedFile(
    buildTranslatedFileName(info.fileName, ext),
    outXml,
    'application/xml;charset=utf-8'
  );

  if (malformedSegmentIndices.length > 0) {
    const refs = malformedSegmentIndices.map((idx) => `#${idx}`).join(', ');
    return {
      ...result,
      warnings: [
        `Bozuk XML etiketi içeren segment(ler) (${refs}) dışa aktarma güvenliği için düz metin olarak kaydedildi. Etiketleri kontrol etmeniz önerilir.`,
      ],
    };
  }

  return result;
}

/* ==========================================================================
   5. TXT (Plain Text) — Paragraph/Sentence Import & Structure-Preserving Export
   ========================================================================== */

export interface ParsedTxtResult {
  segments: Segment[];
  leadingWhitespace: string;
  trailingNewline: string;
}

export function parseTxtContent(
  raw: string,
  mode: TxtSegmentationMode = 'paragraph',
  sourceLang = 'auto'
): ParsedTxtResult {
  const withoutBom = raw.replace(/^\uFEFF/, '');
  assertNonBinaryText(withoutBom, '.txt');

  const normalized = withoutBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) {
    throw new Error('Yüklenen .txt dosyası boş.');
  }

  const lines = normalized.split('\n');
  const firstIdx = lines.findIndex((l) => l.trim().length > 0);
  let lastIdx = lines.length - 1;
  while (lastIdx > firstIdx && lines[lastIdx].trim().length === 0) {
    lastIdx--;
  }

  const leadingWhitespace =
    firstIdx > 0 ? `${lines.slice(0, firstIdx).join('\n')}\n` : '';
  const trailingNewline =
    lastIdx < lines.length - 1
      ? `\n${lines.slice(lastIdx + 1).join('\n')}`
      : '';

  const segments: Segment[] = [];
  let blankLineCount = 0;
  let paragraphIdx = 0;
  let segIndex = 1;

  for (let i = firstIdx; i <= lastIdx; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      blankLineCount++;
      continue;
    }

    const separatorBefore =
      paragraphIdx === 0 ? '' : '\n'.repeat(blankLineCount + 1);
    blankLineCount = 0;

    const groupId = `txt-p-${paragraphIdx}`;

    if (mode === 'sentence') {
      const sentenceParts = splitLineIntoSentences(trimmed, sourceLang);
      const parts = sentenceParts.length > 0 ? sentenceParts : [trimmed];
      parts.forEach((sentence, sIdx) => {
        segments.push({
          id: `seg-${segIndex}`,
          index: segIndex,
          lineGroup: paragraphIdx,
          source: sentence,
          target: '',
          meta: {
            exportGroupId: groupId,
            txtParagraphIndex: paragraphIdx,
            ...(sIdx === 0
              ? { txtLeadingNewlines: separatorBefore }
              : { joinWithPrev: ' ' }),
          },
        });
        segIndex++;
      });
    } else {
      segments.push({
        id: `seg-${segIndex}`,
        index: segIndex,
        lineGroup: paragraphIdx,
        source: trimmed,
        target: '',
        meta: {
          exportGroupId: groupId,
          txtParagraphIndex: paragraphIdx,
          txtLeadingNewlines: separatorBefore,
        },
      });
      segIndex++;
    }

    paragraphIdx++;
  }

  if (segments.length === 0) {
    throw new Error('Yüklenen .txt dosyasında çevrilebilir metin bulunamadı.');
  }

  return { segments, leadingWhitespace, trailingNewline };
}

export function buildTxtExportContent(
  project: Project,
  segments: Segment[],
  emptySegmentPolicy: EmptySegmentPolicy = 'fallback-source'
): string {
  const info = project.importedFile;
  const groups: Segment[][] = [];

  for (const seg of segments) {
    const groupId = seg.meta?.exportGroupId;
    const prevGroup = groups[groups.length - 1];
    if (
      groupId &&
      prevGroup &&
      prevGroup[0].meta?.exportGroupId === groupId
    ) {
      prevGroup.push(seg);
    } else {
      groups.push([seg]);
    }
  }

  let out = info?.txtLeadingWhitespace ?? '';
  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const group = groups[gIdx];
    const text = combineGroupSegmentTexts(group, ' ', emptySegmentPolicy);
    if (gIdx > 0) {
      out += group[0].meta?.txtLeadingNewlines ?? '\n';
    }
    out += text;
  }
  out += info?.txtTrailingNewline ?? '';
  return out;
}

async function importTxtFile(
  file: File,
  mode: TxtSegmentationMode = 'paragraph',
  sourceLang = 'auto'
): Promise<ImportedProjectPayload> {
  const raw = await file.text();
  const parsed = parseTxtContent(raw, mode, sourceLang);

  return {
    projectName: file.name,
    importedFile: {
      format: 'txt',
      fileName: file.name,
      txtSegmentationMode: mode,
      txtLeadingWhitespace: parsed.leadingWhitespace,
      txtTrailingNewline: parsed.trailingNewline,
    },
    segments: parsed.segments,
    sourceText: parsed.segments.map((s) => s.source).join('\n'),
    targetText: parsed.segments.map((s) => s.target).join('\n'),
  };
}

async function exportTxtProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'txt') {
    throw new Error('Bu proje .txt olarak içe aktarılmamış.');
  }

  const content = buildTxtExportContent(project, segments, emptySegmentPolicy);
  return saveExportedFile(
    buildTranslatedFileName(info.fileName, 'txt'),
    content,
    'text/plain;charset=utf-8'
  );
}

/* ==========================================================================
   Unified Entrypoints
   ========================================================================== */

export interface ImportTranslationOptions {
  txtMode?: TxtSegmentationMode;
  sourceLang?: string;
  xlsxOptions?: XlsxImportOptions;
}

export async function importTranslationFile(
  file: File,
  options?: ImportTranslationOptions
): Promise<ImportedProjectPayload> {
  if (!file) {
    throw new Error('İçe aktarılacak dosya seçilmedi.');
  }

  const format = detectFileFormat(file.name);
  if (!format) {
    throw new Error(
      `Desteklenmeyen dosya biçimi: "${file.name}". Desteklenen formatlar: .docx, .xlsx, .txt, .md, .srt, .json, .yaml/.yml, .po/.pot, .xliff/.xlf, .sdlxliff, .mqxliff`
    );
  }

  if (file.size === 0) {
    throw new Error(
      `Yüklenen "${file.name}" dosyası boş (0 bayt). Lütfen geçerli içerik barındıran bir dosya seçin.`
    );
  }

  const srcLang = options?.sourceLang ?? 'auto';

  switch (format) {
    case 'docx':
      return importDocxFile(file, srcLang);
    case 'txt':
      return importTxtFile(file, options?.txtMode ?? 'paragraph', srcLang);
    case 'srt':
      return importSrtFile(file);
    case 'json':
      return importJsonFile(file);
    case 'xliff':
      return importXliffFile(file);
    case 'sdlxliff':
      return importSdlXliffFile(file);
    case 'mqxliff':
      return importMqXliffFile(file);
    case 'po':
      return importPoFile(file);
    case 'yaml':
      return importYamlFile(file);
    case 'md':
      return importMarkdownFile(file, srcLang);
    case 'xlsx':
      return importXlsxFile(file, options?.xlsxOptions);
  }
}

export async function exportOriginalFormat(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const format = project.importedFile?.format;
  if (!format) {
    throw new Error('Bu proje dışa aktarılacak orijinal bir dosya içermiyor.');
  }

  switch (format) {
    case 'docx':
      return exportDocxProject(project, segments, options);
    case 'txt':
      return exportTxtProject(project, segments, options);
    case 'srt':
      return exportSrtProject(project, segments, options);
    case 'json':
      return exportJsonProject(project, segments, options);
    case 'xliff':
      return exportXliffProject(project, segments, options);
    case 'sdlxliff':
      return exportSdlXliffProject(project, segments, options);
    case 'mqxliff':
      return exportMqXliffProject(project, segments, options);
    case 'po':
      return exportPoProject(project, segments, options);
    case 'yaml':
      return exportYamlProject(project, segments, options);
    case 'md':
      return exportMarkdownProject(project, segments, options);
    case 'xlsx':
      return exportXlsxProject(project, segments, options);
  }
}
