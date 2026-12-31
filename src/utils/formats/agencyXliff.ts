import type { Project, Segment } from '../../types/qa';
import type {
  EmptySegmentPolicy,
  ExportFormatOptions,
  ImportedProjectPayload,
} from './shared';
import { saveExportedFile, type SaveFileResult } from '../downloadUtils';

const XML_LIKE_TAG_RE = /<\/?[a-zA-Z_][\w:.-]*(?:\s[^<>]*)?\/?>/;
const XML_ENTITY_RE = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/;
const CDATA_RE = /<!\[CDATA\[[\s\S]*?\]\]>/;

const SDL_CONFIRMED_STATES = new Set([
  'translated',
  'approvedtranslation',
  'approvedsignoff',
]);

const MQ_CONFIRMED_STATES = new Set([
  'manuallyconfirmed',
  'reviewer1confirmed',
  'reviewer2confirmed',
  'confirmed',
]);

/** Honors `translate="no"` on the unit itself or inherited from <group> / <file>. */
export function isXliffTranslatable(el: Element): boolean {
  for (let cur: Element | null = el; cur; cur = cur.parentElement) {
    const flag = cur.getAttribute('translate')?.trim().toLowerCase();
    if (flag) return flag !== 'no';
  }
  return true;
}

function escapeXmlAttrValue(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlText(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeBareAmpersands(xmlFragment: string): string {
  return xmlFragment.replace(
    /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g,
    '&amp;'
  );
}

function getElementsByLocalName(
  root: Document | Element,
  localName: string
): Element[] {
  const byNs = Array.from(root.getElementsByTagNameNS('*', localName));
  if (byNs.length > 0) return byNs;
  return Array.from(root.getElementsByTagName(localName));
}

function getDirectChildByLocalName(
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

function getAttrByLocalName(el: Element, localName: string): string | null {
  const lower = localName.toLowerCase();
  for (const attr of Array.from(el.attributes)) {
    const attrLocal = (attr.localName || attr.name.split(':').pop() || '').toLowerCase();
    if (attrLocal === lower) return attr.value;
  }
  return null;
}

function setNamespacedAttr(
  el: Element,
  nsPrefix: string,
  nsUri: string | null,
  localName: string,
  value: string
): void {
  const lower = localName.toLowerCase();
  for (const attr of Array.from(el.attributes)) {
    const attrLocal = (attr.localName || attr.name.split(':').pop() || '').toLowerCase();
    if (attrLocal === lower && attr.name.includes(':')) {
      el.setAttribute(attr.name, value);
      return;
    }
  }
  if (nsUri) {
    el.setAttributeNS(nsUri, `${nsPrefix}:${localName}`, value);
  } else {
    el.setAttribute(`${nsPrefix}:${localName}`, value);
  }
}

function findPrefixNamespaceUri(rootEl: Element, prefix: string): string | null {
  const direct = rootEl.getAttribute(`xmlns:${prefix}`);
  if (direct) return direct;
  return rootEl.lookupNamespaceURI?.(prefix) ?? null;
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

function serializeXmlNode(
  node: Node,
  inheritedDefaultNs: string | null
): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeXmlText(node.nodeValue ?? '');
  }
  if (node.nodeType === Node.CDATA_SECTION_NODE) {
    return `<![CDATA[${node.nodeValue ?? ''}]]>`;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const el = node as Element;
  const attrs: string[] = [];
  let nextDefaultNs = inheritedDefaultNs;

  for (const attr of Array.from(el.attributes)) {
    if (attr.name === 'xmlns') {
      if (attr.value === inheritedDefaultNs) continue;
      nextDefaultNs = attr.value;
    }
    attrs.push(`${attr.name}="${escapeXmlAttrValue(attr.value)}"`);
  }

  const attrPart = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
  if (el.childNodes.length === 0) {
    return `<${el.tagName}${attrPart}/>`;
  }

  let inner = '';
  for (const child of Array.from(el.childNodes)) {
    inner += serializeXmlNode(child, nextDefaultNs);
  }
  return `<${el.tagName}${attrPart}>${inner}</${el.tagName}>`;
}

function extractInnerXml(
  el: Element | undefined,
  rootNs: string | null
): string {
  if (!el) return '';
  let out = '';
  for (const child of Array.from(el.childNodes)) {
    out += serializeXmlNode(child, rootNs);
  }
  return out.trim();
}

function populateXmlContainer(
  doc: Document,
  targetEl: Element,
  text: string,
  parser: DOMParser,
  rootXmlnsDecls: string
): { fallbackUsed: boolean } {
  while (targetEl.firstChild) {
    targetEl.removeChild(targetEl.firstChild);
  }
  if (text.length === 0) return { fallbackUsed: false };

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
    targetEl.textContent = text;
    return { fallbackUsed: true };
  }

  for (const child of Array.from(fragDoc.documentElement.childNodes)) {
    targetEl.appendChild(doc.importNode(child, true));
  }
  return { fallbackUsed: false };
}

function getEffectiveText(
  group: Segment[],
  emptySegmentPolicy: EmptySegmentPolicy
): string {
  const parts = group.map((seg) =>
    seg.target.trim().length > 0
      ? seg.target
      : emptySegmentPolicy === 'keep-empty'
        ? ''
        : seg.source
  );
  return parts.filter((p) => p.length > 0).join(' ');
}

function buildTranslatedName(originalName: string, ext: string): string {
  const dotIdx = originalName.lastIndexOf('.');
  const base = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  return `${base}-ceviri.${ext}`;
}

/* ==========================================================================
   1. SDLXLIFF (Trados Studio) — <sdl:seg-defs> + <mrk mtype="seg" mid="...">
   ========================================================================== */

function getSegMrkElements(container: Element | undefined): Element[] {
  if (!container) return [];
  return getElementsByLocalName(container, 'mrk').filter(
    (el) => (el.getAttribute('mtype') ?? '').toLowerCase() === 'seg'
  );
}

export async function importSdlXliffFile(
  file: File,
  options?: { allowEmpty?: boolean }
): Promise<ImportedProjectPayload> {
  const raw = (await file.text()).replace(/^\uFEFF/, '');
  if (!raw.trim()) {
    throw new Error('Yüklenen .sdlxliff dosyası boş.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(raw, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement) {
    throw new Error(
      'Geçersiz .sdlxliff dosyası: XML yapısı bozuk olduğu için ayrıştırılamadı.'
    );
  }

  const rootNs = doc.documentElement.namespaceURI;
  const transUnits = getElementsByLocalName(doc, 'trans-unit');
  const segments: Segment[] = [];
  const confirmedSegmentIds: Record<string, boolean> = {};
  let segIndex = 1;

  transUnits.forEach((tu, tuIdx) => {
    if (!isXliffTranslatable(tu)) return;
    const tuId = tu.getAttribute('id') ?? String(tuIdx + 1);

    // Map <sdl:seg-defs><sdl:seg id="mid" conf="..." locked="..."/>
    const segDefsById = new Map<
      string,
      { conf?: string; locked: boolean }
    >();
    const segDefsEl = getElementsByLocalName(tu, 'seg-defs')[0];
    if (segDefsEl) {
      for (const sdlSeg of getElementsByLocalName(segDefsEl, 'seg')) {
        const mid = sdlSeg.getAttribute('id');
        if (!mid) continue;
        const conf = sdlSeg.getAttribute('conf') ?? undefined;
        const lockedAttr = (sdlSeg.getAttribute('locked') ?? '').toLowerCase();
        const isLocked =
          lockedAttr === 'true' || (conf ?? '').toLowerCase() === 'locked';
        segDefsById.set(mid, { conf, locked: isLocked });
      }
    }

    const segSourceEl = getDirectChildByLocalName(tu, 'seg-source');
    const targetEl = getDirectChildByLocalName(tu, 'target');
    const srcMrks = getSegMrkElements(segSourceEl);

    if (srcMrks.length > 0) {
      const tgtMrkByMid = new Map<string, Element>();
      for (const m of getSegMrkElements(targetEl)) {
        const mid = m.getAttribute('mid');
        if (mid) tgtMrkByMid.set(mid, m);
      }

      for (const srcMrk of srcMrks) {
        const mid = srcMrk.getAttribute('mid') ?? String(segIndex);
        const src = extractInnerXml(srcMrk, rootNs);
        const tgtMrk = tgtMrkByMid.get(mid);
        const tgt = extractInnerXml(tgtMrk, rootNs);
        if (!src && !tgt) continue;

        const def = segDefsById.get(mid);
        const isConfirmed =
          Boolean(tgt.trim()) &&
          Boolean(def?.conf && SDL_CONFIRMED_STATES.has(def.conf.toLowerCase()));
        const segId = `seg-${segIndex}`;
        if (isConfirmed) confirmedSegmentIds[segId] = true;

        segments.push({
          id: segId,
          index: segIndex,
          lineGroup: segIndex - 1,
          source: src,
          target: tgt,
          ...(def?.locked ? { locked: true } : {}),
          status: isConfirmed ? 'confirmed' : tgt.trim() ? 'draft' : 'empty',
          meta: {
            unitId: `${tuId}#${mid}`,
            xliffVersion: '1.2',
            xliffOrderIndex: tuIdx,
            sdlMid: mid,
            sdlConf: def?.conf,
          },
        });
        segIndex++;
      }
    } else {
      // Fallback for unsegmented <trans-unit> inside SDLXLIFF
      const srcEl = getDirectChildByLocalName(tu, 'source');
      const src = extractInnerXml(srcEl, rootNs);
      const tgt = extractInnerXml(targetEl, rootNs);
      if (!src && !tgt) return;

      const segId = `seg-${segIndex}`;
      segments.push({
        id: segId,
        index: segIndex,
        lineGroup: segIndex - 1,
        source: src,
        target: tgt,
        meta: {
          unitId: tuId,
          xliffVersion: '1.2',
          xliffOrderIndex: tuIdx,
        },
      });
      segIndex++;
    }
  });

  if (segments.length === 0 && !options?.allowEmpty) {
    throw new Error(
      '.sdlxliff dosyasında çevrilebilir <seg-source> / <mrk mtype="seg"> segmenti bulunamadı.'
    );
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'sdlxliff',
      fileName: file.name,
      originalPayload: raw,
    },
    segments,
    confirmedSegmentIds,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

const SDL_MATCH_ATTRS = [
  'origin',
  'origin-system',
  'percent',
  'struct-match',
  'text-match',
];

/**
 * Says where a changed translation comes from. The match it replaces moves into
 * `<sdl:prev-origin>`, as Trados does, so it is not counted as that match any more.
 */
function setSdlOrigin(sdlSeg: Element, origin: 'interactive' | 'mt'): void {
  const old = sdlSeg.getAttribute('origin');
  if (old && old !== origin) {
    const prev = sdlSeg.ownerDocument.createElementNS(
      sdlSeg.namespaceURI,
      sdlSeg.prefix ? `${sdlSeg.prefix}:prev-origin` : 'prev-origin'
    );
    for (const name of SDL_MATCH_ATTRS) {
      const value = sdlSeg.getAttribute(name);
      if (value !== null) prev.setAttribute(name, value);
    }
    for (const child of Array.from(sdlSeg.children)) {
      // The identity belongs to the segment, whatever its translation is
      if (child.getAttribute('key') !== 'SegmentIdentityHash') prev.appendChild(child);
    }
    sdlSeg.insertBefore(prev, sdlSeg.firstChild);
  }
  for (const name of SDL_MATCH_ATTRS) sdlSeg.removeAttribute(name);
  sdlSeg.setAttribute('origin', origin);
  if (origin === 'mt') sdlSeg.setAttribute('origin-system', 'Hermes');
}

export async function exportSdlXliffProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'sdlxliff' || !info.originalPayload) {
    throw new Error('Orijinal .sdlxliff içeriği bulunamadı.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(info.originalPayload, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement) {
    throw new Error('Orijinal .sdlxliff XML şablonu ayrıştırılamadı.');
  }

  const ns = doc.documentElement.namespaceURI;
  const prefix = doc.documentElement.prefix;
  const targetTagName = prefix ? `${prefix}:target` : 'target';
  const rootXmlnsDecls = buildRootXmlnsDecls(doc.documentElement);
  const transUnits = getElementsByLocalName(doc, 'trans-unit');
  const malformedIndices: number[] = [];

  // Group split sub-segments by (tuIdx, sdlMid)
  const bySlot = new Map<string, Segment[]>();
  for (const seg of segments) {
    const tuIdx = seg.meta?.xliffOrderIndex;
    if (tuIdx === undefined || !transUnits[tuIdx]) continue;
    const key = `${tuIdx}::${seg.meta?.sdlMid ?? ''}`;
    const list = bySlot.get(key);
    if (list) list.push(seg);
    else bySlot.set(key, [seg]);
  }

  for (const [slotKey, group] of bySlot.entries()) {
    const [tuIdxStr, mid] = slotKey.split('::');
    const tu = transUnits[Number(tuIdxStr)];
    if (!tu) continue;

    const isUntranslated = group.every((s) => s.target.trim().length === 0);
    const isConfirmed =
      !isUntranslated &&
      group.every((s) => Boolean(project.confirmedSegmentIds[s.id]));
    const isLocked = group.some((s) => Boolean(s.locked));
    const finalText = getEffectiveText(group, emptySegmentPolicy);

    let targetEl = getDirectChildByLocalName(tu, 'target');
    const targetElWasCreated = !targetEl;
    if (!targetEl) {
      targetEl = ns
        ? doc.createElementNS(ns, targetTagName)
        : doc.createElement('target');
      const segSourceEl = getDirectChildByLocalName(tu, 'seg-source');
      const srcEl = getDirectChildByLocalName(tu, 'source');
      const insertAfter = segSourceEl ?? srcEl;
      if (insertAfter && insertAfter.nextSibling) {
        tu.insertBefore(targetEl, insertAfter.nextSibling);
      } else {
        tu.appendChild(targetEl);
      }
      // If <seg-source> exists, clone its skeleton mrk nodes into <target> so all mids exist
      if (segSourceEl) {
        for (const child of Array.from(segSourceEl.childNodes)) {
          targetEl.appendChild(child.cloneNode(true));
        }
      }
    }

    const desiredText =
      isUntranslated && emptySegmentPolicy === 'keep-empty' ? '' : finalText;

    if (mid) {
      let tgtMrk = getSegMrkElements(targetEl).find(
        (m) => m.getAttribute('mid') === mid
      );
      const tgtMrkExisted = !targetElWasCreated && Boolean(tgtMrk);
      if (!tgtMrk) {
        tgtMrk = ns
          ? doc.createElementNS(ns, prefix ? `${prefix}:mrk` : 'mrk')
          : doc.createElement('mrk');
        tgtMrk.setAttribute('mtype', 'seg');
        tgtMrk.setAttribute('mid', mid);
        targetEl.appendChild(tgtMrk);
      }

      const contentUnchanged =
        tgtMrkExisted && extractInnerXml(tgtMrk, ns) === desiredText;

      if (!contentUnchanged) {
        const { fallbackUsed } = populateXmlContainer(
          doc,
          tgtMrk,
          desiredText,
          parser,
          rootXmlnsDecls
        );
        if (fallbackUsed) malformedIndices.push(group[0].index);
      }

      // Update corresponding <sdl:seg id="mid"> inside <sdl:seg-defs>
      const segDefsEl = getElementsByLocalName(tu, 'seg-defs')[0];
      if (segDefsEl) {
        const sdlSeg = getElementsByLocalName(segDefsEl, 'seg').find(
          (el) => el.getAttribute('id') === mid
        );
        if (sdlSeg) {
          const existingConf = sdlSeg.getAttribute('conf') ?? '';
          const wasConfirmed = SDL_CONFIRMED_STATES.has(
            existingConf.toLowerCase()
          );

          if (isUntranslated && emptySegmentPolicy === 'keep-empty') {
            if (!contentUnchanged || wasConfirmed) {
              sdlSeg.setAttribute('conf', 'Unspecified');
            }
          } else if (isConfirmed) {
            // A sign-off was given to the old text
            if (!wasConfirmed || !contentUnchanged) {
              sdlSeg.setAttribute('conf', 'Translated');
            }
          } else if (!contentUnchanged || wasConfirmed) {
            sdlSeg.setAttribute('conf', 'Draft');
          }

          if (!contentUnchanged && !isUntranslated) {
            const isMachineDraft = group.some((s) => s.status === 'machine_draft');
            setSdlOrigin(sdlSeg, isMachineDraft ? 'mt' : 'interactive');
          }

          if (isLocked) {
            sdlSeg.setAttribute('locked', 'true');
          } else if (sdlSeg.hasAttribute('locked')) {
            sdlSeg.removeAttribute('locked');
          }
        }
      }
    } else {
      const contentUnchanged =
        !targetElWasCreated && extractInnerXml(targetEl, ns) === desiredText;
      if (!contentUnchanged) {
        const { fallbackUsed } = populateXmlContainer(
          doc,
          targetEl,
          desiredText,
          parser,
          rootXmlnsDecls
        );
        if (fallbackUsed) malformedIndices.push(group[0].index);
      }
    }
  }

  const body = new XMLSerializer().serializeToString(doc);
  const outXml = body.startsWith('<?xml')
    ? body
    : `<?xml version="1.0" encoding="utf-8"?>${body}`;
  const res = await (options?.save ?? saveExportedFile)(
    buildTranslatedName(info.fileName, 'sdlxliff'),
    outXml,
    'application/xml;charset=utf-8'
  );

  if (malformedIndices.length > 0) {
    const refs = malformedIndices.map((i) => `#${i}`).join(', ');
    return {
      ...res,
      warnings: [
        `Bozuk XML etiketi içeren SDLXLIFF segmentleri (${refs}) güvenlik için düz metin olarak kaydedildi.`,
      ],
    };
  }
  return res;
}

/* ==========================================================================
   2. MQXLIFF (memoQ) — mq:status, mq:locked, mq:comments & xmlns:mq
   ========================================================================== */

export async function importMqXliffFile(
  file: File
): Promise<ImportedProjectPayload> {
  const raw = (await file.text()).replace(/^\uFEFF/, '');
  if (!raw.trim()) {
    throw new Error('Yüklenen .mqxliff dosyası boş.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(raw, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement) {
    throw new Error(
      'Geçersiz .mqxliff dosyası: XML yapısı bozuk olduğu için ayrıştırılamadı.'
    );
  }

  const rootNs = doc.documentElement.namespaceURI;
  const transUnits = getElementsByLocalName(doc, 'trans-unit');
  const segments: Segment[] = [];
  const confirmedSegmentIds: Record<string, boolean> = {};
  let segIndex = 1;

  transUnits.forEach((tu, idx) => {
    if (!isXliffTranslatable(tu)) return;
    const srcEl = getDirectChildByLocalName(tu, 'source');
    const tgtEl = getDirectChildByLocalName(tu, 'target');
    const src = extractInnerXml(srcEl, rootNs);
    const tgt = extractInnerXml(tgtEl, rootNs);
    if (!src && !tgt) return;

    const mqStatus = getAttrByLocalName(tu, 'status') ?? undefined;
    const mqLockedAttr = (getAttrByLocalName(tu, 'locked') ?? '').toLowerCase();
    const isLocked = mqLockedAttr === 'true' || mqLockedAttr === '1';

    // Collect <mq:comments><mq:comment>...</mq:comment></mq:comments> (or mq:comments attribute)
    const commentTexts: string[] = [];
    const commentsAttr = getAttrByLocalName(tu, 'comments')?.trim();
    if (commentsAttr) commentTexts.push(commentsAttr);
    for (const cEl of getElementsByLocalName(tu, 'comment')) {
      const text = (cEl.textContent ?? '').trim();
      if (text) commentTexts.push(text);
    }
    const comment = commentTexts.length > 0 ? commentTexts.join(' | ') : undefined;

    const isConfirmed =
      Boolean(tgt.trim()) &&
      Boolean(mqStatus && MQ_CONFIRMED_STATES.has(mqStatus.toLowerCase()));
    const segId = `seg-${segIndex}`;
    if (isConfirmed) confirmedSegmentIds[segId] = true;

    segments.push({
      id: segId,
      index: segIndex,
      lineGroup: segIndex - 1,
      source: src,
      target: tgt,
      ...(isLocked ? { locked: true } : {}),
      ...(comment ? { comment } : {}),
      status: isConfirmed ? 'confirmed' : tgt.trim() ? 'draft' : 'empty',
      meta: {
        unitId: tu.getAttribute('id') ?? String(idx + 1),
        xliffVersion: '1.2',
        xliffOrderIndex: idx,
        mqStatus,
      },
    });
    segIndex++;
  });

  if (segments.length === 0) {
    throw new Error(
      '.mqxliff dosyasında çevrilebilir <trans-unit> segmenti bulunamadı.'
    );
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'mqxliff',
      fileName: file.name,
      originalPayload: raw,
    },
    segments,
    confirmedSegmentIds,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

export async function exportMqXliffProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'mqxliff' || !info.originalPayload) {
    throw new Error('Orijinal .mqxliff içeriği bulunamadı.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(info.originalPayload, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.documentElement) {
    throw new Error('Orijinal .mqxliff XML şablonu ayrıştırılamadı.');
  }

  const ns = doc.documentElement.namespaceURI;
  const prefix = doc.documentElement.prefix;
  const targetTagName = prefix ? `${prefix}:target` : 'target';
  const mqNsUri = findPrefixNamespaceUri(doc.documentElement, 'mq');
  const rootXmlnsDecls = buildRootXmlnsDecls(doc.documentElement);
  const transUnits = getElementsByLocalName(doc, 'trans-unit');
  const malformedIndices: number[] = [];

  const groupsByTu = new Map<Element, Segment[]>();
  for (const seg of segments) {
    const orderIdx = seg.meta?.xliffOrderIndex;
    const tu =
      orderIdx !== undefined && transUnits[orderIdx]
        ? transUnits[orderIdx]
        : transUnits.find((el) => el.getAttribute('id') === seg.meta?.unitId);
    if (!tu) continue;
    const list = groupsByTu.get(tu);
    if (list) list.push(seg);
    else groupsByTu.set(tu, [seg]);
  }

  for (const [tu, group] of groupsByTu.entries()) {
    const isUntranslated = group.every((s) => s.target.trim().length === 0);
    const isConfirmed =
      !isUntranslated &&
      group.every((s) => Boolean(project.confirmedSegmentIds[s.id]));
    const isLocked = group.some((s) => Boolean(s.locked));
    const finalText = getEffectiveText(group, emptySegmentPolicy);

    let targetEl = getDirectChildByLocalName(tu, 'target');
    const targetElExisted = Boolean(targetEl);
    if (!targetEl) {
      targetEl = ns
        ? doc.createElementNS(ns, targetTagName)
        : doc.createElement('target');
      const srcEl = getDirectChildByLocalName(tu, 'source');
      if (srcEl && srcEl.nextSibling) {
        tu.insertBefore(targetEl, srcEl.nextSibling);
      } else {
        tu.appendChild(targetEl);
      }
    }

    const desiredText =
      isUntranslated && emptySegmentPolicy === 'keep-empty' ? '' : finalText;
    const contentUnchanged =
      targetElExisted && extractInnerXml(targetEl, ns) === desiredText;

    if (!contentUnchanged) {
      const { fallbackUsed } = populateXmlContainer(
        doc,
        targetEl,
        desiredText,
        parser,
        rootXmlnsDecls
      );
      if (fallbackUsed) malformedIndices.push(group[0].index);
    }

    const curStatus = getAttrByLocalName(tu, 'status') ?? '';
    const wasConfirmed = MQ_CONFIRMED_STATES.has(curStatus.toLowerCase());

    if (isUntranslated && emptySegmentPolicy === 'keep-empty') {
      if (!contentUnchanged || wasConfirmed) {
        setNamespacedAttr(tu, 'mq', mqNsUri, 'status', 'NotStarted');
      }
    } else if (isConfirmed) {
      if (!wasConfirmed) {
        setNamespacedAttr(tu, 'mq', mqNsUri, 'status', 'ManuallyConfirmed');
      }
    } else if (!contentUnchanged || wasConfirmed) {
      setNamespacedAttr(tu, 'mq', mqNsUri, 'status', 'Edited');
    }

    if (isLocked) {
      setNamespacedAttr(tu, 'mq', mqNsUri, 'locked', 'true');
    } else if (getAttrByLocalName(tu, 'locked') !== null) {
      setNamespacedAttr(tu, 'mq', mqNsUri, 'locked', 'false');
    }
  }

  const outXml = new XMLSerializer().serializeToString(doc);
  const res = await (options?.save ?? saveExportedFile)(
    buildTranslatedName(info.fileName, 'mqxliff'),
    outXml,
    'application/xml;charset=utf-8'
  );

  if (malformedIndices.length > 0) {
    const refs = malformedIndices.map((i) => `#${i}`).join(', ');
    return {
      ...res,
      warnings: [
        `Bozuk XML etiketi içeren MQXLIFF segmentleri (${refs}) güvenlik için düz metin olarak kaydedildi.`,
      ],
    };
  }
  return res;
}
