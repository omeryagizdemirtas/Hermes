import JSZip from 'jszip';
import { isTauriRuntime } from '../../services/tmService';
import type { Project, Segment, SegmentMeta } from '../../types/qa';
import {
  base64ToArrayBuffer,
  saveExportedFile,
  type SaveFileResult,
} from '../downloadUtils';
import {
  getDocxBinaryBuffer,
  loadProjectBlob,
  setDocxBinaryBuffer,
} from '../projectStorage';
import {
  collectParagraphHyperlinks,
  collectParagraphNoteRefs,
  collectParagraphTextRuns,
  createDocxMarkerStripper,
  detachOrSplitNoteRefRun,
  getRunFormattingKey,
  hasInlineFormatting,
  isolateDocxHardBreaks,
  paragraphHasProtectedNodes,
  placeDocxInsertionAnchor,
  removeParagraphTextNodes,
  WORD_NS,
} from './docxXml';
import {
  buildTranslatedFileName,
  combineGroupSegmentTexts,
  XML_NS,
  type ExportFormatOptions,
} from './shared';
import { newDirection, setDocxDirection } from './textDirection';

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

function appendStyledDocxRuns(
  doc: Document,
  targetParent: Node,
  beforeNode: Node | null,
  text: string,
  fallbackRPrXml: string | null,
  docxTags: Record<string, string> | undefined,
  stripMarkers: (text: string) => string
): void {
  if (!text) return;

  const insert = (runEl: Element) => {
    if (beforeNode && beforeNode.parentNode === targetParent) {
      targetParent.insertBefore(runEl, beforeNode);
    } else {
      targetParent.appendChild(runEl);
    }
  };

  if (!docxTags || Object.keys(docxTags).length === 0) {
    const cleanText = stripMarkers(text);
    if (cleanText.length > 0) {
      insert(buildDocxRun(doc, cleanText, fallbackRPrXml));
    }
    return;
  }

  const tagRegex = new RegExp(
    `\\[(${Object.keys(docxTags).join('|')})\\]([\\s\\S]*?)\\[\\/\\1\\]`,
    'g'
  );
  let lastIdx = 0;
  for (const m of text.matchAll(tagRegex)) {
    const start = m.index ?? 0;
    if (start > lastIdx) {
      const plain = stripMarkers(text.slice(lastIdx, start));
      if (plain.length > 0) {
        insert(buildDocxRun(doc, plain, fallbackRPrXml));
      }
    }
    const tagId = m[1];
    const innerText = stripMarkers(m[2]);
    const rPrXml = docxTags[tagId] ?? fallbackRPrXml;
    if (innerText.length > 0) {
      insert(buildDocxRun(doc, innerText, rPrXml));
    }
    lastIdx = start + m[0].length;
  }
  if (lastIdx < text.length) {
    const tail = stripMarkers(text.slice(lastIdx));
    if (tail.length > 0) {
      insert(buildDocxRun(doc, tail, fallbackRPrXml));
    }
  }
}

function appendStructuredDocxFragment(
  doc: Document,
  targetParent: Node,
  beforeNode: Node | null,
  fragmentText: string,
  fallbackRPrXml: string | null,
  docxTags: Record<string, string> | undefined,
  docxNoteRefs:
    | Record<string, { kind: 'footnote' | 'endnote'; id: string }>
    | undefined,
  noteRefMap: Map<string, Element>,
  placedNoteKeys: Set<string>,
  stripMarkers: (text: string) => string
): void {
  if (!fragmentText) return;
  if (!docxNoteRefs || Object.keys(docxNoteRefs).length === 0) {
    appendStyledDocxRuns(
      doc,
      targetParent,
      beforeNode,
      fragmentText,
      fallbackRPrXml,
      docxTags,
      stripMarkers
    );
    return;
  }

  const noteRegex = /\[((?:fn|en)\d+)\]/g;
  let lastIdx = 0;
  for (const m of fragmentText.matchAll(noteRegex)) {
    const start = m.index ?? 0;
    if (start > lastIdx) {
      appendStyledDocxRuns(
        doc,
        targetParent,
        beforeNode,
        fragmentText.slice(lastIdx, start),
        fallbackRPrXml,
        docxTags,
        stripMarkers
      );
    }
    const tagId = m[1];
    const refMeta = docxNoteRefs[tagId];
    if (refMeta) {
      const mapKey = `${refMeta.kind}:${refMeta.id}`;
      const refEl = noteRefMap.get(mapKey);
      if (refEl && !placedNoteKeys.has(mapKey)) {
        placedNoteKeys.add(mapKey);
        const refRun = detachOrSplitNoteRefRun(doc, refEl);
        if (beforeNode && beforeNode.parentNode === targetParent) {
          targetParent.insertBefore(refRun, beforeNode);
        } else {
          targetParent.appendChild(refRun);
        }
      }
    }
    lastIdx = start + m[0].length;
  }
  if (lastIdx < fragmentText.length) {
    appendStyledDocxRuns(
      doc,
      targetParent,
      beforeNode,
      fragmentText.slice(lastIdx),
      fallbackRPrXml,
      docxTags,
      stripMarkers
    );
  }
}

export async function exportDocxProject(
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
    const persisted = await loadProjectBlob(project.id, info.storedFileId);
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

  if (!zip.file('word/document.xml')) {
    throw new Error('word/document.xml bulunamadı.');
  }

  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  // Group segments and consumed paragraph indices by DOCX XML part path
  // (defaulting legacy segments without docxPartPath to 'word/document.xml').
  const partsToUpdate = new Map<
    string,
    {
      groupedByParagraph: Map<number, Segment[]>;
      consumedParagraphIndices: Set<number>;
    }
  >();

  const ensurePartBucket = (partPath: string) => {
    let bucket = partsToUpdate.get(partPath);
    if (!bucket) {
      bucket = {
        groupedByParagraph: new Map<number, Segment[]>(),
        consumedParagraphIndices: new Set<number>(),
      };
      partsToUpdate.set(partPath, bucket);
    }
    return bucket;
  };

  for (const seg of segments) {
    const partPath = seg.meta?.docxPartPath ?? 'word/document.xml';
    const pIdx = seg.meta?.paragraphIndex;
    const bucket = ensurePartBucket(partPath);
    if (pIdx !== undefined) {
      const list = bucket.groupedByParagraph.get(pIdx);
      if (list) {
        list.push(seg);
      } else {
        bucket.groupedByParagraph.set(pIdx, [seg]);
      }
    }
    if (Array.isArray(seg.meta?.consumedParagraphIndices)) {
      for (const cIdx of seg.meta.consumedParagraphIndices) {
        bucket.consumedParagraphIndices.add(cIdx);
      }
    }
  }

  for (const [partPath, bucket] of partsToUpdate.entries()) {
    const partFile = zip.file(partPath);
    if (!partFile) {
      if (partPath === 'word/document.xml') {
        throw new Error('word/document.xml bulunamadı.');
      }
      continue;
    }

    const xmlText = await partFile.async('string');
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) {
      if (partPath === 'word/document.xml') {
        throw new Error('Word XML şablonu ayrıştırılamadı.');
      }
      continue;
    }

    const paragraphs = Array.from(doc.getElementsByTagNameNS(WORD_NS, 'p'));

    for (const [pIdx, group] of bucket.groupedByParagraph.entries()) {
      const pEl = paragraphs[pIdx];
      if (!pEl) continue;

      const finalText = combineGroupSegmentTexts(
        group,
        ' ',
        emptySegmentPolicy
      );
      let mergedDocxTags: Record<string, string> | undefined;
      let mergedDocxHyperlinks:
        | SegmentMeta['docxHyperlinks']
        | undefined;
      let mergedDocxNoteRefs:
        | Record<string, { kind: 'footnote' | 'endnote'; id: string }>
        | undefined;

      for (const seg of group) {
        if (seg.meta?.docxTags) {
          mergedDocxTags = { ...(mergedDocxTags ?? {}), ...seg.meta.docxTags };
        }
        if (seg.meta?.docxHyperlinks) {
          mergedDocxHyperlinks = {
            ...(mergedDocxHyperlinks ?? {}),
            ...seg.meta.docxHyperlinks,
          };
        }
        if (seg.meta?.docxNoteRefs) {
          mergedDocxNoteRefs = {
            ...(mergedDocxNoteRefs ?? {}),
            ...seg.meta.docxNoteRefs,
          };
        }
      }

      isolateDocxHardBreaks(pEl);
      const existingRuns = collectParagraphTextRuns(pEl);
      if (existingRuns.length === 0) continue;

      // Capture existing hyperlinks and footnote/endnote reference elements before stripping text
      const hyperlinkNodes = collectParagraphHyperlinks(pEl);
      const noteRefMap = collectParagraphNoteRefs(pEl);
      const placedNoteKeys = new Set<string>();
      const stripMarkers = createDocxMarkerStripper(
        mergedDocxTags,
        mergedDocxHyperlinks,
        mergedDocxNoteRefs
      );

      // Paragraphs merged into this one contribute their links and notes too
      const mergedInLinks = new Map<number, Element[]>();
      for (const cIdx of new Set(
        group.flatMap((s) => s.meta?.consumedParagraphIndices ?? [])
      )) {
        const consumedPEl = paragraphs[cIdx];
        if (!consumedPEl || bucket.groupedByParagraph.has(cIdx)) continue;
        mergedInLinks.set(cIdx, collectParagraphHyperlinks(consumedPEl));
        for (const [key, refEl] of collectParagraphNoteRefs(consumedPEl)) {
          if (!noteRefMap.has(key)) noteRefMap.set(key, refEl);
        }
        removeParagraphTextNodes(consumedPEl);
      }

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

      const insertParent = anchor.parentNode ?? pEl;
      const insertBefore = anchor.parentNode ? anchor : null;

      if (finalText.length > 0) {
        if (
          mergedDocxHyperlinks &&
          Object.keys(mergedDocxHyperlinks).length > 0
        ) {
          const linkRegex = /\[(h\d+)\]([\s\S]*?)\[\/\1\]/g;
          let lastIdx = 0;
          for (const m of finalText.matchAll(linkRegex)) {
            const start = m.index ?? 0;
            if (start > lastIdx) {
              appendStructuredDocxFragment(
                doc,
                insertParent,
                insertBefore,
                finalText.slice(lastIdx, start),
                baseRPrXml,
                mergedDocxTags,
                mergedDocxNoteRefs,
                noteRefMap,
                placedNoteKeys,
                stripMarkers
              );
            }
            const hTagId = m[1];
            const innerText = m[2];
            const linkMeta = mergedDocxHyperlinks[hTagId];
            const linkSource =
              linkMeta?.paragraphIndex !== undefined &&
              linkMeta.paragraphIndex !== pIdx
                ? mergedInLinks.get(linkMeta.paragraphIndex)
                : hyperlinkNodes;
            const linkEl = linkMeta ? linkSource?.[linkMeta.order] : undefined;

            if (linkEl) {
              if (insertBefore && insertBefore.parentNode === insertParent) {
                insertParent.insertBefore(linkEl, insertBefore);
              } else {
                insertParent.appendChild(linkEl);
              }
              appendStructuredDocxFragment(
                doc,
                linkEl,
                null,
                innerText,
                linkMeta.rPrXml ?? baseRPrXml,
                mergedDocxTags,
                mergedDocxNoteRefs,
                noteRefMap,
                placedNoteKeys,
                stripMarkers
              );
            } else {
              appendStructuredDocxFragment(
                doc,
                insertParent,
                insertBefore,
                innerText,
                baseRPrXml,
                mergedDocxTags,
                mergedDocxNoteRefs,
                noteRefMap,
                placedNoteKeys,
                stripMarkers
              );
            }
            lastIdx = start + m[0].length;
          }
          if (lastIdx < finalText.length) {
            appendStructuredDocxFragment(
              doc,
              insertParent,
              insertBefore,
              finalText.slice(lastIdx),
              baseRPrXml,
              mergedDocxTags,
              mergedDocxNoteRefs,
              noteRefMap,
              placedNoteKeys,
              stripMarkers
            );
          }
        } else {
          appendStructuredDocxFragment(
            doc,
            insertParent,
            insertBefore,
            finalText,
            baseRPrXml,
            mergedDocxTags,
            mergedDocxNoteRefs,
            noteRefMap,
            placedNoteKeys,
            stripMarkers
          );
        }
      }

      if (anchor.parentNode) {
        anchor.parentNode.removeChild(anchor);
      }

      const direction = newDirection(finalText, project.sourceLang, project.targetLang);
      if (direction) setDocxDirection(pEl, collectParagraphTextRuns(pEl), direction);
    }

    // Cleanly remove or clear paragraphs consumed by consecutive DOCX paragraph merges.
    for (const cIdx of bucket.consumedParagraphIndices) {
      if (bucket.groupedByParagraph.has(cIdx)) continue;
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
    zip.file(partPath, updatedXml);
  }

  const outBytes = await zip.generateAsync({
    type: 'uint8array',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });

  return (options?.save ?? saveExportedFile)(
    buildTranslatedFileName(info.fileName, 'docx'),
    outBytes,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}
