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
  EmptySegmentPolicy,
  ExportFormatOptions,
  ImportedProjectPayload,
} from '../fileFormats';
import {
  getDocxBinaryBuffer,
  loadProjectBlob,
  setDocxBinaryBuffer,
} from '../projectStorage';
import { splitLineIntoSentences } from '../segmenter';

const DRAWINGML_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PPTX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

function buildTranslatedFileName(originalName: string): string {
  const dotIdx = originalName.lastIndexOf('.');
  const base = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  return `${base}-ceviri.pptx`;
}

function getEffectiveSegmentText(
  seg: Segment,
  emptySegmentPolicy: EmptySegmentPolicy
): string {
  if (seg.target.trim().length > 0) return seg.target;
  return emptySegmentPolicy === 'keep-empty' ? '' : seg.source;
}

function combineGroupTexts(
  group: Segment[],
  emptySegmentPolicy: EmptySegmentPolicy
): string {
  if (group.length === 0) return '';
  if (group.length === 1) {
    return getEffectiveSegmentText(group[0], emptySegmentPolicy);
  }
  let acc = getEffectiveSegmentText(group[0], emptySegmentPolicy);
  for (let i = 1; i < group.length; i++) {
    const next = getEffectiveSegmentText(group[i], emptySegmentPolicy);
    const sep = group[i].meta?.joinWithPrev ?? ' ';
    if (!acc.trim()) {
      acc = next;
    } else if (next.trim()) {
      acc =
        sep === '\n'
          ? `${acc.trimEnd()}\n${next.trimStart()}`
          : `${acc.trimEnd()} ${next.trimStart()}`;
    }
  }
  return acc;
}

function getFirstDirectChildByLocalName(
  parent: Element,
  localName: string
): Element | undefined {
  for (const node of Array.from(parent.childNodes)) {
    if (
      node.nodeType === Node.ELEMENT_NODE &&
      (node as Element).localName === localName
    ) {
      return node as Element;
    }
  }
  return undefined;
}

interface PptxPartDescriptor {
  path: string;
  slideNumber: number;
  isNotes: boolean;
}

function collectPptxParts(zip: JSZip): PptxPartDescriptor[] {
  const slides: Array<{ path: string; num: number }> = [];
  const notesByNum = new Map<number, string>();

  for (const name of Object.keys(zip.files)) {
    const entry = zip.files[name];
    if (!entry || entry.dir) continue;

    const slideMatch = name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
    if (slideMatch) {
      slides.push({ path: name, num: Number.parseInt(slideMatch[1], 10) });
      continue;
    }

    const notesMatch = name.match(/^ppt\/notesSlides\/notesSlide(\d+)\.xml$/i);
    if (notesMatch) {
      notesByNum.set(Number.parseInt(notesMatch[1], 10), name);
    }
  }

  slides.sort((a, b) => a.num - b.num || a.path.localeCompare(b.path));

  const ordered: PptxPartDescriptor[] = [];
  const usedNotes = new Set<number>();

  for (const slide of slides) {
    ordered.push({ path: slide.path, slideNumber: slide.num, isNotes: false });
    const matchingNotes = notesByNum.get(slide.num);
    if (matchingNotes) {
      ordered.push({
        path: matchingNotes,
        slideNumber: slide.num,
        isNotes: true,
      });
      usedNotes.add(slide.num);
    }
  }

  // Append any extra notes slides whose numbers did not match a slide file directly
  const extraNotes = Array.from(notesByNum.entries())
    .filter(([num]) => !usedNotes.has(num))
    .sort((a, b) => a[0] - b[0]);

  for (const [num, path] of extraNotes) {
    ordered.push({ path, slideNumber: num, isNotes: true });
  }

  return ordered;
}

function isSlideNumField(el: Element): boolean {
  if (el.localName !== 'fld') return false;
  const fldType = (el.getAttribute('type') ?? '').toLowerCase();
  return fldType.includes('slidenum');
}

function extractParagraphVisibleText(pEl: Element): string {
  let out = '';
  for (const node of Array.from(pEl.childNodes)) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as Element;
    const local = el.localName;
    if (local === 'r') {
      for (const rChild of Array.from(el.childNodes)) {
        if (
          rChild.nodeType === Node.ELEMENT_NODE &&
          (rChild as Element).localName === 't'
        ) {
          out += rChild.textContent ?? '';
        }
      }
    } else if (local === 'br') {
      out += '\n';
    } else if (local === 'fld' && !isSlideNumField(el)) {
      for (const fChild of Array.from(el.childNodes)) {
        if (
          fChild.nodeType === Node.ELEMENT_NODE &&
          (fChild as Element).localName === 't'
        ) {
          out += fChild.textContent ?? '';
        }
      }
    }
  }
  return out;
}

function paragraphHasEditableTextRuns(pEl: Element): boolean {
  for (const node of Array.from(pEl.childNodes)) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as Element;
    if (el.localName === 'r') {
      const tEl = getFirstDirectChildByLocalName(el, 't');
      if (tEl && (tEl.textContent ?? '').length > 0) return true;
    } else if (el.localName === 'fld' && !isSlideNumField(el)) {
      const tEl = getFirstDirectChildByLocalName(el, 't');
      if (tEl && (tEl.textContent ?? '').length > 0) return true;
    }
  }
  return false;
}

function buildDrawingRun(
  doc: Document,
  text: string,
  templateRPr: Element | null
): Element {
  const rEl = doc.createElementNS(DRAWINGML_NS, 'a:r');
  if (templateRPr) {
    rEl.appendChild(templateRPr.cloneNode(true));
  }
  const tEl = doc.createElementNS(DRAWINGML_NS, 'a:t');
  tEl.textContent = text;
  rEl.appendChild(tEl);
  return rEl;
}

function updateDrawingParagraph(
  doc: Document,
  pEl: Element,
  finalText: string
): void {
  const editableChildren: Element[] = [];
  let firstTemplateRPr: Element | null = null;
  let insertionPoint: Node | null = null;

  for (const node of Array.from(pEl.childNodes)) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as Element;
    const local = el.localName;
    if (local === 'r' || local === 'br') {
      if (!insertionPoint) {
        insertionPoint = el;
      }
      if (local === 'r' && !firstTemplateRPr) {
        firstTemplateRPr = getFirstDirectChildByLocalName(el, 'rPr') ?? null;
      }
      editableChildren.push(el);
    } else if (local === 'fld' && !isSlideNumField(el)) {
      if (!insertionPoint) {
        insertionPoint = el;
      }
      if (!firstTemplateRPr) {
        firstTemplateRPr = getFirstDirectChildByLocalName(el, 'rPr') ?? null;
      }
      editableChildren.push(el);
    }
  }

  if (editableChildren.length === 0) return;

  const anchor = doc.createComment('hermes-pptx-anchor');
  pEl.insertBefore(anchor, insertionPoint);

  for (const child of editableChildren) {
    if (child.parentNode === pEl) {
      pEl.removeChild(child);
    }
  }

  const lines = finalText.split('\n');
  lines.forEach((line, idx) => {
    if (idx > 0) {
      pEl.insertBefore(doc.createElementNS(DRAWINGML_NS, 'a:br'), anchor);
    }
    pEl.insertBefore(buildDrawingRun(doc, line, firstTemplateRPr), anchor);
  });

  if (anchor.parentNode === pEl) {
    pEl.removeChild(anchor);
  }
}

export async function importPptxFile(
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
        'Şifreli veya parola korumalı .pptx dosyaları açılamaz. Lütfen şifresiz bir PowerPoint sunumu yükleyin.'
      );
    }
    throw new Error(
      'Bozuk veya geçersiz .pptx dosyası: PowerPoint ZIP arşivi okunamadı.'
    );
  }

  const parts = collectPptxParts(zip);
  if (parts.length === 0) {
    throw new Error(
      'Geçersiz .pptx dosyası: arşiv içinde slayt (ppt/slides/slide*.xml) bulunamadı.'
    );
  }

  const parser = new DOMParser();
  const segments: Segment[] = [];
  let segIndex = 1;

  for (const part of parts) {
    const entry = zip.file(part.path);
    if (!entry) continue;

    let xmlText: string;
    try {
      xmlText = await entry.async('string');
    } catch {
      continue;
    }

    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) {
      continue;
    }

    const paragraphs = Array.from(doc.getElementsByTagNameNS(DRAWINGML_NS, 'p'));
    paragraphs.forEach((pEl, pIdx) => {
      if (!paragraphHasEditableTextRuns(pEl)) return;
      const rawText = extractParagraphVisibleText(pEl);
      const trimmed = rawText.trim();
      if (!trimmed) return;

      const sentences = splitLineIntoSentences(trimmed, sourceLang);
      const sentenceParts = sentences.length > 0 ? sentences : [trimmed];
      const groupId =
        sentenceParts.length > 1
          ? `pptx-${part.path}-p-${pIdx}`
          : undefined;
      const label = part.isNotes
        ? `Slayt ${part.slideNumber} (Notlar)`
        : `Slayt ${part.slideNumber}`;

      sentenceParts.forEach((sentence, sIdx) => {
        segments.push({
          id: `seg-${segIndex}`,
          index: segIndex,
          lineGroup: segIndex - 1,
          source: sentence,
          target: '',
          meta: {
            keyPath: label,
            pptxPartPath: part.path,
            pptxSlideNumber: part.slideNumber,
            pptxIsNotes: part.isNotes,
            pptxParagraphIndex: pIdx,
            ...(groupId ? { exportGroupId: groupId } : {}),
            ...(sIdx > 0 ? { joinWithPrev: ' ' as const } : {}),
          },
        });
        segIndex++;
      });
    });
  }

  if (segments.length === 0) {
    throw new Error(
      '.pptx dosyasında çevrilebilir metin bloğu bulunamadı (sunum boş veya yalnızca görsel içeriyor olabilir).'
    );
  }

  const assetKey = `pptx-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  setDocxBinaryBuffer(assetKey, buffer);

  const originalPayload = isTauriRuntime()
    ? undefined
    : buffer.byteLength <= 1_200_000
      ? arrayBufferToBase64(buffer)
      : undefined;

  return {
    projectName: file.name,
    importedFile: {
      format: 'pptx',
      fileName: file.name,
      originalPayload,
      pptxAssetKey: assetKey,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

export async function exportPptxProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'pptx') {
    throw new Error('Bu proje .pptx olarak içe aktarılmamış.');
  }

  let buffer: ArrayBuffer | undefined;
  if (info.pptxAssetKey) {
    buffer = getDocxBinaryBuffer(info.pptxAssetKey);
  }
  if (!buffer && info.originalPayload) {
    try {
      buffer = base64ToArrayBuffer(info.originalPayload);
    } catch {
      throw new Error(
        'Kaydedilmiş .pptx arşiv verisi bozuk. Lütfen orijinal PowerPoint dosyasını yeniden içe aktarın.'
      );
    }
  }
  if (!buffer && isTauriRuntime()) {
    const persisted = await loadProjectBlob(project.id);
    if (persisted) {
      buffer = persisted;
      if (info.pptxAssetKey) {
        setDocxBinaryBuffer(info.pptxAssetKey, persisted);
      }
    }
  }

  if (!buffer) {
    throw new Error(
      isTauriRuntime()
        ? 'Orijinal .pptx arşivi veritabanında bulunamadı. Lütfen orijinal PowerPoint dosyasını yeniden içe aktarın.'
        : 'Orijinal .pptx arşivi bellekte bulunamadı (tarayıcı modunda 1.2 MB üzeri sunum dosyaları yeniden açılışta tekrar içe aktarılmalıdır).'
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Orijinal .pptx arşivi okunamadı.');
  }

  const groupedByPart = new Map<string, Map<number, Segment[]>>();
  for (const seg of segments) {
    const partPath = seg.meta?.pptxPartPath;
    const pIdx = seg.meta?.pptxParagraphIndex;
    if (!partPath || pIdx === undefined) continue;

    let partMap = groupedByPart.get(partPath);
    if (!partMap) {
      partMap = new Map<number, Segment[]>();
      groupedByPart.set(partPath, partMap);
    }
    const list = partMap.get(pIdx);
    if (list) {
      list.push(seg);
    } else {
      partMap.set(pIdx, [seg]);
    }
  }

  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  for (const [partPath, paragraphMap] of groupedByPart.entries()) {
    const entry = zip.file(partPath);
    if (!entry) continue;

    const xmlText = await entry.async('string');
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) continue;

    const paragraphs = Array.from(doc.getElementsByTagNameNS(DRAWINGML_NS, 'p'));
    for (const [pIdx, group] of paragraphMap.entries()) {
      const pEl = paragraphs[pIdx];
      if (!pEl) continue;
      const finalText = combineGroupTexts(group, emptySegmentPolicy);
      updateDrawingParagraph(doc, pEl, finalText);
    }

    zip.file(partPath, serializer.serializeToString(doc));
  }

  const outBytes = await zip.generateAsync({
    type: 'uint8array',
    mimeType: PPTX_MIME_TYPE,
  });

  return saveExportedFile(
    buildTranslatedFileName(info.fileName),
    outBytes,
    PPTX_MIME_TYPE
  );
}
