import { hasRtlChars, isRtlLang } from '../scripts';
import { WORD_NS } from './docxXml';
import { getFirstChildByLocalName } from './shared';

/** Elements that the schema puts after `w:bidi` in `w:pPr`. */
const AFTER_BIDI = new Set([
  'adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing',
  'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment',
  'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange',
]);
/** Elements that the schema puts after `w:rtl` in `w:rPr`. */
const AFTER_RTL = new Set([
  'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath', 'rPrChange',
]);
/** Right-to-left runs take these properties from their "complex script" twins. */
const COMPLEX_SCRIPT_TWINS = [
  ['b', 'bCs'],
  ['i', 'iCs'],
  ['sz', 'szCs'],
] as const;

function removeChild(parent: Element, localName: string): void {
  const el = getFirstChildByLocalName(parent, localName);
  if (el) parent.removeChild(el);
}

function insertInOrder(parent: Element, localName: string, after: Set<string>): void {
  removeChild(parent, localName);
  const el = parent.ownerDocument.createElementNS(WORD_NS, `w:${localName}`);
  const next = Array.from(parent.children).find((c) => after.has(c.localName));
  parent.insertBefore(el, next ?? null);
}

/** The property element of a paragraph or run, created as its first child if needed. */
function propertiesOf(el: Element, localName: 'pPr' | 'rPr'): Element {
  const existing = getFirstChildByLocalName(el, localName);
  if (existing) return existing;
  const created = el.ownerDocument.createElementNS(WORD_NS, `w:${localName}`);
  el.insertBefore(created, el.firstChild);
  return created;
}

/**
 * The direction a translated paragraph must be given, or null to leave it as
 * it is: same direction as the source, or a text that stayed in the source.
 */
export function newDirection(
  text: string,
  sourceLang: string | undefined,
  targetLang: string | undefined
): 'rtl' | 'ltr' | null {
  const isRtl = isRtlLang(targetLang);
  if (isRtl === isRtlLang(sourceLang) || isRtl !== hasRtlChars(text)) return null;
  return isRtl ? 'rtl' : 'ltr';
}

/** Word keeps the direction on the paragraph and again on each of its runs. */
export function setDocxDirection(pEl: Element, runs: Element[], dir: 'rtl' | 'ltr'): void {
  if (dir === 'ltr') {
    const pPr = getFirstChildByLocalName(pEl, 'pPr');
    if (pPr) removeChild(pPr, 'bidi');
    for (const run of runs) {
      const rPr = getFirstChildByLocalName(run, 'rPr');
      if (rPr) removeChild(rPr, 'rtl');
    }
    return;
  }
  insertInOrder(propertiesOf(pEl, 'pPr'), 'bidi', AFTER_BIDI);
  for (const run of runs) {
    const rPr = propertiesOf(run, 'rPr');
    insertInOrder(rPr, 'rtl', AFTER_RTL);
    for (const [plain, complex] of COMPLEX_SCRIPT_TWINS) {
      const el = getFirstChildByLocalName(rPr, plain);
      if (!el) continue;
      removeChild(rPr, complex);
      const twin = pEl.ownerDocument.createElementNS(WORD_NS, `w:${complex}`);
      for (const attr of Array.from(el.attributes)) {
        twin.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
      }
      rPr.insertBefore(twin, el.nextSibling);
    }
  }
}

/** PowerPoint does not turn the alignment with the direction. */
export function setPptxDirection(pEl: Element, dir: 'rtl' | 'ltr'): void {
  let pPr = getFirstChildByLocalName(pEl, 'pPr');
  if (!pPr) {
    pPr = pEl.ownerDocument.createElementNS(pEl.namespaceURI, 'a:pPr');
    pEl.insertBefore(pPr, pEl.firstChild);
  }
  const align = pPr.getAttribute('algn');
  pPr.setAttribute('rtl', dir === 'rtl' ? '1' : '0');
  if (dir === 'rtl' && (!align || align === 'l')) pPr.setAttribute('algn', 'r');
  if (dir === 'ltr' && align === 'r') pPr.setAttribute('algn', 'l');
}
