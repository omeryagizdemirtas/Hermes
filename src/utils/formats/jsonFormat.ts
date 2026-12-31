import type { Project, Segment } from '../../types/qa';
import { saveExportedFile, type SaveFileResult } from '../downloadUtils';
import {
  assertNonBinaryText,
  buildTranslatedFileName,
  combineGroupSegmentTexts,
  type ExportFormatOptions,
  type ImportedProjectPayload,
} from './shared';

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

/** Map key of a JSON path (array indexes and object keys compare as text). */
function jsonPathKey(parts: JsonPathPart[]): string {
  return JSON.stringify(parts.map(String));
}

/**
 * Locates every string VALUE in already validated JSON text, so an export can
 * replace just those literals and leave numbers, key order and layout untouched.
 */
function collectJsonStringSpans(
  raw: string
): Map<string, { start: number; end: number }> {
  const spans = new Map<string, { start: number; end: number }>();
  let pos = 0;

  const skipWhitespace = () => {
    while (/\s/.test(raw.charAt(pos))) pos++;
  };
  const readString = () => {
    const start = pos++;
    while (raw[pos] !== '"') pos += raw[pos] === '\\' ? 2 : 1;
    return { start, end: ++pos };
  };
  const readValue = (path: JsonPathPart[]) => {
    skipWhitespace();
    const open = raw[pos];
    if (open === '"') {
      // Duplicate keys: the last one wins, as in JSON.parse
      spans.set(jsonPathKey(path), readString());
    } else if (open === '{' || open === '[') {
      const close = open === '{' ? '}' : ']';
      pos++;
      skipWhitespace();
      for (let i = 0; raw[pos] !== close; i++) {
        let part: JsonPathPart = i;
        if (open === '{') {
          const key = readString();
          part = JSON.parse(raw.slice(key.start, key.end)) as string;
          skipWhitespace();
          pos++; // ':'
        }
        readValue([...path, part]);
        skipWhitespace();
        if (raw[pos] === ',') {
          pos++;
          skipWhitespace();
        }
      }
      pos++;
    } else {
      while (pos < raw.length && !/[\s,\]}]/.test(raw[pos])) pos++;
    }
  };

  readValue([]);
  return spans;
}

export async function importJsonFile(file: File): Promise<ImportedProjectPayload> {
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

export async function exportJsonProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'json' || !info.originalPayload) {
    throw new Error('Orijinal JSON yapısı bulunamadı.');
  }

  const template = info.originalPayload.replace(/^\uFEFF/, '');
  try {
    JSON.parse(template);
  } catch {
    throw new Error('Orijinal JSON şablonu ayrıştırılamadı.');
  }
  const spans = collectJsonStringSpans(template);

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

  const edits: Array<{ start: number; end: number; literal: string }> = [];
  for (const group of jsonGroups.values()) {
    const { jsonPath, keyPath } = group[0].meta ?? {};
    const span =
      Array.isArray(jsonPath) && jsonPath.length > 0
        ? spans.get(jsonPathKey(jsonPath))
        : keyPath
          ? // Flat keys containing dots (e.g. {"auth.login.title": "..."}) come first
            (spans.get(jsonPathKey([keyPath])) ??
            spans.get(jsonPathKey(parseLegacyJsonPath(keyPath))))
          : undefined;
    if (!span) continue;
    const finalText = combineGroupSegmentTexts(group, ' ', emptySegmentPolicy);
    if (JSON.parse(template.slice(span.start, span.end)) === finalText) continue;
    edits.push({ ...span, literal: JSON.stringify(finalText) });
  }

  edits.sort((a, b) => a.start - b.start);
  let outJson = '';
  let copied = 0;
  for (const edit of edits) {
    outJson += template.slice(copied, edit.start) + edit.literal;
    copied = edit.end;
  }
  outJson += template.slice(copied);

  return (options?.save ?? saveExportedFile)(
    buildTranslatedFileName(info.fileName, 'json'),
    outJson,
    'application/json;charset=utf-8'
  );
}
