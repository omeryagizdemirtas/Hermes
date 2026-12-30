import type { Project, Segment } from '../../types/qa';
import { saveExportedFile, type SaveFileResult } from '../downloadUtils';
import { sentenceGap } from '../scripts';
import type {
  EmptySegmentPolicy,
  ExportFormatOptions,
  ImportedProjectPayload,
} from './shared';

function buildTranslatedFileName(originalName: string): string {
  const dotIdx = originalName.lastIndexOf('.');
  const base = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  return `${base}-ceviri.resx`;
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
          : `${acc.trimEnd()}${sentenceGap(acc, next)}${next.trimStart()}`;
    }
  }
  return acc;
}

function getDirectChildElementsByLocalName(
  parent: Element,
  localName: string
): Element[] {
  const out: Element[] = [];
  for (const node of Array.from(parent.childNodes)) {
    if (
      node.nodeType === Node.ELEMENT_NODE &&
      (node as Element).localName === localName
    ) {
      out.push(node as Element);
    }
  }
  return out;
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

/**
 * Returns true if a `<data>` entry represents a binary, file-ref, or non-string
 * typed .NET resource (carries `mimetype` or a `type` attribute) and must be
 * preserved untouched without extracting it as translatable text.
 */
function isBinaryOrTypedResxEntry(dataEl: Element): boolean {
  const mimeAttr = (dataEl.getAttribute('mimetype') ?? '').trim();
  if (mimeAttr.length > 0) return true;

  const typeAttr = (dataEl.getAttribute('type') ?? '').trim();
  if (typeAttr.length > 0) return true;

  return false;
}

export async function importResxFile(
  file: File
): Promise<ImportedProjectPayload> {
  const raw = await file.text();
  if (raw.includes('\u0000')) {
    throw new Error(
      'Geçersiz RESX dosyası: İkili (binary) veri tespit edildi. Lütfen UTF-8 XML tabanlı geçerli bir .resx dosyası yükleyin.'
    );
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(raw, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement) {
    throw new Error(
      'Bozuk .resx dosyası: .NET XML kaynak içeriği ayrıştırılamadı.'
    );
  }

  const dataElements = getDirectChildElementsByLocalName(
    doc.documentElement,
    'data'
  );

  const segments: Segment[] = [];
  let segIndex = 1;

  for (const dataEl of dataElements) {
    if (isBinaryOrTypedResxEntry(dataEl)) continue;

    const name = (dataEl.getAttribute('name') ?? '').trim();
    if (!name) continue;

    const valueEl = getFirstDirectChildByLocalName(dataEl, 'value');
    if (!valueEl) continue;

    const valueText = valueEl.textContent ?? '';
    if (valueText.trim().length === 0) continue;

    const commentEl = getFirstDirectChildByLocalName(dataEl, 'comment');
    const commentText = (commentEl?.textContent ?? '').trim();

    segments.push({
      id: `seg-${segIndex}`,
      index: segIndex,
      lineGroup: segIndex - 1,
      source: valueText,
      target: '',
      meta: {
        keyPath: name,
        resxName: name,
        ...(commentText ? { resxComment: commentText } : {}),
      },
    });
    segIndex++;
  }

  if (segments.length === 0) {
    throw new Error(
      '.resx dosyasında çevrilebilir metin <data> girdisi bulunamadı (dosya boş veya yalnızca ikili/dosya kaynakları içeriyor olabilir).'
    );
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'resx',
      fileName: file.name,
      originalPayload: raw,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

export async function exportResxProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'resx') {
    throw new Error('Bu proje .resx olarak içe aktarılmamış.');
  }

  const rawXml = info.originalPayload;
  if (!rawXml) {
    throw new Error(
      'Orijinal .resx XML şablonu bulunamadı. Lütfen orijinal dosyayı yeniden içe aktarın.'
    );
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawXml, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement) {
    throw new Error('Orijinal .resx XML şablonu ayrıştırılamadı.');
  }

  const groupedByName = new Map<string, Segment[]>();
  for (const seg of segments) {
    const name = seg.meta?.resxName ?? seg.meta?.keyPath;
    if (!name) continue;
    const list = groupedByName.get(name);
    if (list) {
      list.push(seg);
    } else {
      groupedByName.set(name, [seg]);
    }
  }

  const dataElements = getDirectChildElementsByLocalName(
    doc.documentElement,
    'data'
  );
  for (const dataEl of dataElements) {
    if (isBinaryOrTypedResxEntry(dataEl)) continue;

    const name = (dataEl.getAttribute('name') ?? '').trim();
    if (!name) continue;

    const group = groupedByName.get(name);
    if (!group || group.length === 0) continue;

    const finalText = combineGroupTexts(group, emptySegmentPolicy);
    let valueEl = getFirstDirectChildByLocalName(dataEl, 'value');
    if (!valueEl) {
      valueEl = doc.createElement('value');
      dataEl.appendChild(valueEl);
    }
    valueEl.textContent = finalText;
  }

  const serializer = new XMLSerializer();
  let outXml = serializer.serializeToString(doc);

  // Preserve original XML declaration (e.g. `<?xml version="1.0" encoding="utf-8"?>`) if serializer stripped it
  const xmlDeclMatch = rawXml.match(/^\uFEFF?\s*(<\?xml[\s\S]*?\?>)/i);
  if (xmlDeclMatch && !/^\uFEFF?\s*<\?xml/i.test(outXml)) {
    outXml = `${xmlDeclMatch[1]}\n${outXml}`;
  }

  return (options?.save ?? saveExportedFile)(
    buildTranslatedFileName(info.fileName),
    outXml,
    'application/xml;charset=utf-8'
  );
}
