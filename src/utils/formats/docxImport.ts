import JSZip from 'jszip';
import { isTauriRuntime } from '../../services/tmService';
import type { Segment } from '../../types/qa';
import { arrayBufferToBase64 } from '../downloadUtils';
import { setDocxBinaryBuffer } from '../projectStorage';
import { splitLineIntoSentences } from '../segmenter';
import {
  collectDocxXmlParts,
  collectParagraphInlinePieces,
  createDocxStyleTagIds,
  hasInlineFormatting,
  isDocxSeparatorNoteParagraph,
  isInsideMcFallbackWithChoice,
  WORD_NS,
  type DocxInlinePiece,
} from './docxXml';
import type { ImportedProjectPayload } from './shared';

export async function importDocxFile(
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

  if (!zip.file('word/document.xml')) {
    throw new Error(
      'Geçersiz .docx dosyası: arşiv içinde word/document.xml bulunamadı.'
    );
  }

  const xmlParts = collectDocxXmlParts(zip);
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  const segments: Segment[] = [];
  let segIndex = 1;

  for (const partPath of xmlParts) {
    const partFile = zip.file(partPath);
    if (!partFile) continue;

    let xmlText: string;
    try {
      xmlText = await partFile.async('string');
    } catch {
      if (partPath === 'word/document.xml') {
        throw new Error(
          'Bozuk .docx dosyası: word/document.xml sıkıştırılmış içeriği okunamadı.'
        );
      }
      continue;
    }

    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) {
      if (partPath === 'word/document.xml') {
        throw new Error(
          'Bozuk .docx dosyası: Word belge XML içeriği ayrıştırılamadı.'
        );
      }
      continue;
    }

    const paragraphs = Array.from(doc.getElementsByTagNameNS(WORD_NS, 'p'));

    paragraphs.forEach((pEl, pIdx) => {
      if (isDocxSeparatorNoteParagraph(pEl, partPath)) return;
      if (isInsideMcFallbackWithChoice(pEl)) return;

      const { pieces, hyperlinkCount } = collectParagraphInlinePieces(
        pEl,
        serializer
      );
      const textPieces = pieces.filter(
        (p): p is Extract<DocxInlinePiece, { kind: 'text' }> =>
          p.kind === 'text'
      );
      if (textPieces.length === 0) return;

      const hasOutsideHyperlinkText = textPieces.some(
        (p) => p.hyperlinkOrder === undefined
      );
      const useHyperlinkTags =
        hyperlinkCount > 1 ||
        (hyperlinkCount === 1 && hasOutsideHyperlinkText);

      // Determine whether paragraph has mixed inline styles (e.g. bold/italic spans)
      const distinctKeys = new Set(textPieces.map((r) => r.rPrXml));
      const hasMixedFormatting =
        distinctKeys.size > 1 &&
        textPieces.some((r) => hasInlineFormatting(r.rPrEl));
      const baseKey =
        textPieces.find((m) => !hasInlineFormatting(m.rPrEl))?.rPrXml ??
        textPieces[0].rPrXml;

      // Merge consecutive text pieces sharing the same hyperlinkOrder and formatting key
      type MergedToken =
        | {
            kind: 'text';
            text: string;
            rPrXml: string;
            isStyled: boolean;
            hyperlinkOrder?: number;
          }
        | {
            kind: 'note_ref';
            noteKind: 'footnote' | 'endnote';
            noteId: string;
            hyperlinkOrder?: number;
          };

      const merged: MergedToken[] = [];
      for (const piece of pieces) {
        if (piece.kind === 'note_ref') {
          merged.push({
            kind: 'note_ref',
            noteKind: piece.noteKind,
            noteId: piece.noteId,
            hyperlinkOrder: piece.hyperlinkOrder,
          });
          continue;
        }
        const prev = merged[merged.length - 1];
        if (
          prev &&
          prev.kind === 'text' &&
          prev.rPrXml === piece.rPrXml &&
          prev.hyperlinkOrder === piece.hyperlinkOrder
        ) {
          prev.text += piece.text;
        } else {
          merged.push({
            kind: 'text',
            text: piece.text,
            rPrXml: piece.rPrXml,
            isStyled: hasInlineFormatting(piece.rPrEl),
            hyperlinkOrder: piece.hyperlinkOrder,
          });
        }
      }

      let sourceStr = '';
      const docxTags: Record<string, string> = {};
      const docxHyperlinks: Record<string, { order: number; rPrXml?: string }> =
        {};
      const docxNoteRefs: Record<
        string,
        { kind: 'footnote' | 'endnote'; id: string }
      > = {};

      const nextStyleTagId = createDocxStyleTagIds(pieces);
      let hyperlinkTagNum = 1;
      let fnCounter = 1;
      let enCounter = 1;

      const emitTextSpan = (span: Extract<MergedToken, { kind: 'text' }>) => {
        if (
          hasMixedFormatting &&
          span.rPrXml !== baseKey &&
          span.text.trim().length > 0
        ) {
          const id = nextStyleTagId();
          docxTags[id] = span.rPrXml;
          return `[${id}]${span.text}[/${id}]`;
        }
        return span.text;
      };

      const emitNoteRef = (
        token: Extract<MergedToken, { kind: 'note_ref' }>
      ) => {
        const tagId =
          token.noteKind === 'footnote'
            ? `fn${fnCounter++}`
            : `en${enCounter++}`;
        docxNoteRefs[tagId] = { kind: token.noteKind, id: token.noteId };
        return `[${tagId}]`;
      };

      let i = 0;
      while (i < merged.length) {
        const tok = merged[i];
        if (useHyperlinkTags && tok.hyperlinkOrder !== undefined) {
          const order = tok.hyperlinkOrder;
          let inner = '';
          let linkBaseRPr: string | undefined;
          while (i < merged.length && merged[i].hyperlinkOrder === order) {
            const sub = merged[i];
            if (sub.kind === 'text') {
              if (linkBaseRPr === undefined && sub.rPrXml) {
                linkBaseRPr = sub.rPrXml;
              }
              inner += emitTextSpan(sub);
            } else {
              inner += emitNoteRef(sub);
            }
            i++;
          }
          if (inner.length > 0) {
            const hTagId = `h${hyperlinkTagNum++}`;
            docxHyperlinks[hTagId] = { order, rPrXml: linkBaseRPr };
            sourceStr += `[${hTagId}]${inner}[/${hTagId}]`;
          }
          continue;
        }

        if (tok.kind === 'text') {
          sourceStr += emitTextSpan(tok);
        } else {
          sourceStr += emitNoteRef(tok);
        }
        i++;
      }

      const trimmed = sourceStr.trim();
      if (!trimmed) return;

      const hasInlineStyleTags = Object.keys(docxTags).length > 0;
      const hasHyperlinkTags = Object.keys(docxHyperlinks).length > 0;
      const hasNoteRefTags = Object.keys(docxNoteRefs).length > 0;
      const hasInlineDocxTags =
        hasInlineStyleTags || hasHyperlinkTags || hasNoteRefTags;

      const sentences = hasInlineDocxTags
        ? [trimmed]
        : splitLineIntoSentences(trimmed, sourceLang);
      const parts = sentences.length > 0 ? sentences : [trimmed];
      const groupId =
        parts.length > 1 ? `docx-${partPath}-p-${pIdx}` : undefined;

      parts.forEach((sentence, sIdx) => {
        segments.push({
          id: `seg-${segIndex}`,
          index: segIndex,
          lineGroup: segIndex - 1,
          source: sentence,
          target: '',
          meta: {
            docxPartPath: partPath,
            paragraphIndex: pIdx,
            ...(groupId ? { exportGroupId: groupId } : {}),
            ...(sIdx > 0 ? { joinWithPrev: ' ' as const } : {}),
            docxTags: hasInlineStyleTags ? docxTags : undefined,
            docxHyperlinks: hasHyperlinkTags ? docxHyperlinks : undefined,
            docxNoteRefs: hasNoteRefTags ? docxNoteRefs : undefined,
          },
        });
        segIndex++;
      });
    });
  }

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
