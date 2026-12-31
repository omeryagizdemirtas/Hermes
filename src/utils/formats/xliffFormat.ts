import type { Project, Segment } from '../../types/qa';
import { saveExportedFile, type SaveFileResult } from '../downloadUtils';
import { isXliffTranslatable } from './agencyXliff';
import {
  assertNonBinaryText,
  buildTranslatedFileName,
  combineGroupSegmentTexts,
  getElementsByLocalName,
  getFirstChildByLocalName,
  type ExportFormatOptions,
  type ImportedProjectPayload,
} from './shared';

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

export async function importXliffFile(file: File): Promise<ImportedProjectPayload> {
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
      if (!isXliffTranslatable(tu)) return;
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
      if (!isXliffTranslatable(segEl)) return;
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

export async function exportXliffProject(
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
  const result = await (options?.save ?? saveExportedFile)(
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
