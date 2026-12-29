import JSZip from 'jszip';
import { getFirstChildByLocalName } from './shared';

export const WORD_NS =
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const DOCX_INLINE_CONTAINERS = new Set([
  'hyperlink',
  'smartTag',
  'fldSimple',
  'ins',
  'moveTo',
  'sdt',
  'sdtContent',
  'txbxContent',
]);

const DOCX_SKIPPED_CONTAINERS = new Set([
  'p',
  'tbl',
  'del',
  'moveFrom',
  'pPr',
  'sdtPr',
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

/** Page / column breaks are layout, not text: they must survive translation. */
function isDocxHardBreak(el: Element): boolean {
  if (el.localName !== 'br') return false;
  const type = el.getAttributeNS(WORD_NS, 'type') || el.getAttribute('w:type');
  return type === 'page' || type === 'column';
}

function isDocxTextRunChild(el: Element): boolean {
  return DOCX_TEXT_RUN_CHILDREN.has(el.localName) && !isDocxHardBreak(el);
}

/**
 * Moves each page / column break into its own run, so text can be replaced
 * without ending up on the other side of the break.
 */
export function isolateDocxHardBreaks(pEl: Element): void {
  for (const br of Array.from(pEl.getElementsByTagNameNS(WORD_NS, 'br'))) {
    const run = br.parentElement;
    if (!isDocxHardBreak(br) || !run?.parentNode || run.localName !== 'r') {
      continue;
    }
    const rPr = getFirstChildByLocalName(run, 'rPr');
    const newRun = () => {
      const el = run.cloneNode(false) as Element;
      if (rPr) el.appendChild(rPr.cloneNode(true));
      return el;
    };
    const children = Array.from(run.childNodes).filter((n) => n !== rPr);
    const brIdx = children.indexOf(br);
    const before = children.slice(0, brIdx);
    const after = children.slice(brIdx + 1);
    if (before.length > 0) {
      const el = newRun();
      before.forEach((n) => el.appendChild(n));
      run.parentNode.insertBefore(el, run);
    }
    if (after.length > 0) {
      const el = newRun();
      after.forEach((n) => el.appendChild(n));
      run.parentNode.insertBefore(el, run.nextSibling);
    }
  }
}

export function getRunFormattingKey(rEl: Element, serializer: XMLSerializer): string {
  const rPr = rEl.getElementsByTagNameNS(WORD_NS, 'rPr')[0];
  if (!rPr) return '';
  return serializer.serializeToString(rPr);
}

export function hasInlineFormatting(rPrEl: Element | undefined): boolean {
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
      if (DOCX_PROTECTED_RUN_ELEMENTS.has(el.localName) || isDocxHardBreak(el)) {
        return true;
      }
      if (el.localName !== 'rPr') {
        stack.push(el);
      }
    }
  }
  return false;
}

export function paragraphHasProtectedNodes(pEl: Element): boolean {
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
    } else if (local === 'br' && !isDocxHardBreak(el)) {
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

export function collectParagraphTextRuns(pEl: Element): Element[] {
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
export function removeParagraphTextNodes(container: Element): void {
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
        if (isDocxTextRunChild(rChildEl)) {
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

    if (
      local === 'hyperlink' ||
      local === 'fldSimple' ||
      local === 'sdt' ||
      local === 'sdtContent'
    ) {
      // Never remove <w:hyperlink>, <w:fldSimple>, or <w:sdt>/<w:sdtContent>; only strip plain text inside them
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
export function placeDocxInsertionAnchor(doc: Document, pEl: Element): Comment {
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

  if (
    directTextChildren.length === 1 &&
    directTextChildren[0].localName === 'sdt'
  ) {
    const sdtContent = getFirstChildByLocalName(
      directTextChildren[0],
      'sdtContent'
    );
    if (sdtContent) {
      const firstSdtRun = Array.from(sdtContent.childNodes).find(
        (n) =>
          n.nodeType === Node.ELEMENT_NODE &&
          (n as Element).localName === 'r' &&
          getRunVisibleText(n as Element).length > 0
      );
      if (firstSdtRun) {
        sdtContent.insertBefore(anchor, firstSdtRun);
      } else {
        sdtContent.appendChild(anchor);
      }
      return anchor;
    }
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

export type DocxInlinePiece =
  | {
      kind: 'text';
      text: string;
      rPrEl?: Element;
      rPrXml: string;
      hyperlinkOrder?: number;
    }
  | {
      kind: 'note_ref';
      noteKind: 'footnote' | 'endnote';
      noteId: string;
      hyperlinkOrder?: number;
    };

function extractNaturalNumericSuffix(path: string): number {
  const m = path.match(/(\d+)\.xml$/i);
  return m ? Number.parseInt(m[1], 10) : 0;
}

export function collectDocxXmlParts(zip: JSZip): string[] {
  const parts: string[] = [];
  if (zip.file('word/document.xml')) {
    parts.push('word/document.xml');
  }

  const headers: string[] = [];
  const footers: string[] = [];
  for (const name of Object.keys(zip.files)) {
    const entry = zip.files[name];
    if (!entry || entry.dir) continue;
    if (/^word\/header\d*\.xml$/i.test(name)) {
      headers.push(name);
    } else if (/^word\/footer\d*\.xml$/i.test(name)) {
      footers.push(name);
    }
  }
  headers.sort(
    (a, b) =>
      extractNaturalNumericSuffix(a) - extractNaturalNumericSuffix(b) ||
      a.localeCompare(b)
  );
  footers.sort(
    (a, b) =>
      extractNaturalNumericSuffix(a) - extractNaturalNumericSuffix(b) ||
      a.localeCompare(b)
  );
  parts.push(...headers, ...footers);

  if (zip.file('word/footnotes.xml')) {
    parts.push('word/footnotes.xml');
  }
  if (zip.file('word/endnotes.xml')) {
    parts.push('word/endnotes.xml');
  }
  return parts;
}

export function isDocxSeparatorNoteParagraph(pEl: Element, partPath: string): boolean {
  if (
    partPath !== 'word/footnotes.xml' &&
    partPath !== 'word/endnotes.xml'
  ) {
    return false;
  }
  let cur: Element | null = pEl.parentElement;
  while (cur) {
    if (cur.localName === 'footnote' || cur.localName === 'endnote') {
      const noteType =
        cur.getAttributeNS(WORD_NS, 'type') ||
        cur.getAttribute('w:type') ||
        cur.getAttribute('type') ||
        '';
      if (
        noteType === 'separator' ||
        noteType === 'continuationSeparator' ||
        noteType === 'continuationNotice'
      ) {
        return true;
      }
      const noteId =
        cur.getAttributeNS(WORD_NS, 'id') ||
        cur.getAttribute('w:id') ||
        cur.getAttribute('id') ||
        '';
      if (noteId === '-1' || noteId === '0') {
        return true;
      }
      return false;
    }
    cur = cur.parentElement;
  }
  return false;
}

export function isInsideMcFallbackWithChoice(pEl: Element): boolean {
  let cur: Element | null = pEl.parentElement;
  while (cur) {
    if (cur.localName === 'Fallback') {
      const altContent = cur.parentElement;
      if (altContent && altContent.localName === 'AlternateContent') {
        const hasChoice = Array.from(altContent.childNodes).some(
          (n) =>
            n.nodeType === Node.ELEMENT_NODE &&
            (n as Element).localName === 'Choice'
        );
        if (hasChoice) return true;
      }
    }
    cur = cur.parentElement;
  }
  return false;
}

export function collectParagraphHyperlinks(pEl: Element): Element[] {
  const links: Element[] = [];
  const visit = (container: Element) => {
    for (const node of Array.from(container.childNodes)) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;
      const local = el.localName;
      if (DOCX_SKIPPED_CONTAINERS.has(local)) continue;
      if (local === 'hyperlink') {
        links.push(el);
      } else if (DOCX_INLINE_CONTAINERS.has(local)) {
        visit(el);
      }
    }
  };
  visit(pEl);
  return links;
}

export function collectParagraphInlinePieces(
  pEl: Element,
  serializer: XMLSerializer
): { pieces: DocxInlinePiece[]; hyperlinkCount: number } {
  const pieces: DocxInlinePiece[] = [];
  let hyperlinkCount = 0;

  const visit = (container: Element, activeHyperlinkOrder?: number) => {
    for (const node of Array.from(container.childNodes)) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;
      const local = el.localName;
      if (DOCX_SKIPPED_CONTAINERS.has(local)) continue;

      if (local === 'r') {
        const rPrEl = el.getElementsByTagNameNS(WORD_NS, 'rPr')[0];
        const rPrXml = getRunFormattingKey(el, serializer);
        let textBuf = '';
        const flushText = () => {
          if (textBuf.length > 0) {
            pieces.push({
              kind: 'text',
              text: textBuf,
              rPrEl,
              rPrXml,
              hyperlinkOrder: activeHyperlinkOrder,
            });
            textBuf = '';
          }
        };

        for (const rChild of Array.from(el.childNodes)) {
          if (rChild.nodeType !== Node.ELEMENT_NODE) continue;
          const rChildEl = rChild as Element;
          const rLocal = rChildEl.localName;
          if (rLocal === 't') {
            textBuf += rChildEl.textContent ?? '';
          } else if (rLocal === 'tab') {
            textBuf += '\t';
          } else if (isDocxHardBreak(rChildEl)) {
            // The break itself stays in the document; keep the words around it apart
            if (textBuf && !/\s$/.test(textBuf)) textBuf += ' ';
          } else if (rLocal === 'br' || rLocal === 'cr') {
            textBuf += '\n';
          } else if (
            rLocal === 'footnoteReference' ||
            rLocal === 'endnoteReference'
          ) {
            flushText();
            const noteId =
              rChildEl.getAttributeNS(WORD_NS, 'id') ||
              rChildEl.getAttribute('w:id') ||
              rChildEl.getAttribute('id') ||
              '';
            if (noteId) {
              pieces.push({
                kind: 'note_ref',
                noteKind:
                  rLocal === 'footnoteReference' ? 'footnote' : 'endnote',
                noteId,
                hyperlinkOrder: activeHyperlinkOrder,
              });
            }
          }
        }
        flushText();
      } else if (local === 'hyperlink') {
        const order = hyperlinkCount++;
        visit(el, order);
      } else if (DOCX_INLINE_CONTAINERS.has(local)) {
        visit(el, activeHyperlinkOrder);
      }
    }
  };

  visit(pEl);
  return { pieces, hyperlinkCount };
}

export function collectParagraphNoteRefs(pEl: Element): Map<string, Element> {
  const map = new Map<string, Element>();
  const visit = (container: Element) => {
    for (const node of Array.from(container.childNodes)) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;
      const local = el.localName;
      if (DOCX_SKIPPED_CONTAINERS.has(local)) continue;
      if (local === 'r') {
        for (const rChild of Array.from(el.childNodes)) {
          if (rChild.nodeType !== Node.ELEMENT_NODE) continue;
          const rEl = rChild as Element;
          if (
            rEl.localName === 'footnoteReference' ||
            rEl.localName === 'endnoteReference'
          ) {
            const noteId =
              rEl.getAttributeNS(WORD_NS, 'id') ||
              rEl.getAttribute('w:id') ||
              rEl.getAttribute('id') ||
              '';
            if (noteId) {
              const kind =
                rEl.localName === 'footnoteReference' ? 'footnote' : 'endnote';
              map.set(`${kind}:${noteId}`, rEl);
            }
          }
        }
      } else if (DOCX_INLINE_CONTAINERS.has(local)) {
        visit(el);
      }
    }
  };
  visit(pEl);
  return map;
}

export function detachOrSplitNoteRefRun(doc: Document, refEl: Element): Element {
  const parentRun = refEl.parentElement;
  if (!parentRun || parentRun.localName !== 'r') {
    const wrapper = doc.createElementNS(WORD_NS, 'w:r');
    wrapper.appendChild(refEl);
    return wrapper;
  }

  const otherProtected = Array.from(parentRun.childNodes).some(
    (n) =>
      n.nodeType === Node.ELEMENT_NODE &&
      n !== refEl &&
      (n as Element).localName !== 'rPr'
  );
  if (!otherProtected) {
    return parentRun;
  }

  // The run holds other protected elements (e.g., <w:drawing/>) alongside the note reference.
  // Split the note reference into its own run cloning <w:rPr> so neither node is displaced.
  const clonedRun = doc.createElementNS(WORD_NS, 'w:r');
  const origRPr = getFirstChildByLocalName(parentRun, 'rPr');
  if (origRPr) {
    clonedRun.appendChild(origRPr.cloneNode(true));
  }
  clonedRun.appendChild(refEl);
  return clonedRun;
}

/**
 * Returns sequential style-tag IDs, skipping numbers that already appear as
 * literal text in the paragraph (e.g. academic citations like `[1]`).
 */
export function createDocxStyleTagIds(pieces: DocxInlinePiece[]): () => string {
  const text = pieces.map((p) => (p.kind === 'text' ? p.text : ' ')).join('');
  const literalIds = new Set(
    Array.from(text.matchAll(/\[\/?(\d+)\]/g), (m) => m[1])
  );
  let next = 1;
  return () => {
    while (literalIds.has(String(next))) next++;
    return String(next++);
  };
}

/**
 * Strips only the markers this paragraph really owns. Any other bracketed number
 * (e.g. the citation "[1]") is document text and must survive the export.
 */
export function createDocxMarkerStripper(
  docxTags: Record<string, unknown> | undefined,
  docxHyperlinks: Record<string, unknown> | undefined,
  docxNoteRefs: Record<string, unknown> | undefined
): (text: string) => string {
  const markers = [
    ...Object.keys({ ...docxTags, ...docxHyperlinks }).map(
      (id) => `\\[\\/?${id}\\]`
    ),
    ...Object.keys(docxNoteRefs ?? {}).map((id) => `\\[${id}\\]`),
  ];
  if (markers.length === 0) return (text) => text;
  const regex = new RegExp(markers.join('|'), 'g');
  return (text) => text.replace(regex, '');
}
