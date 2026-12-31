import {
  isMap,
  isPair,
  isScalar,
  isSeq,
  parseDocument,
} from 'yaml';
import type { Project, Segment } from '../../types/qa';
import type {
  EmptySegmentPolicy,
  ExportFormatOptions,
  ImportedProjectPayload,
} from './shared';
import { saveExportedFile, type SaveFileResult } from '../downloadUtils';

type YamlPathPart = string | number;

function formatYamlKeyPath(parts: YamlPathPart[]): string {
  return parts.reduce<string>((acc, part) => {
    if (typeof part === 'number') return `${acc}[${part}]`;
    if (!acc) return part;
    return part.includes('.') ? `${acc}["${part}"]` : `${acc}.${part}`;
  }, '');
}

/**
 * Mutates an existing YAML AST scalar node in-place so inline comments,
 * indentation, key order, and surrounding comments remain 100% preserved.
 */
function setScalarInYamlAst(
  rootNode: unknown,
  path: YamlPathPart[],
  nextValue: string
): boolean {
  let current: unknown = rootNode;
  for (let i = 0; i < path.length; i++) {
    const key = path[i];
    if (isMap(current)) {
      const pair = current.items.find((item) => {
        if (!isPair(item)) return false;
        const kVal = isScalar(item.key) ? String(item.key.value) : String(item.key);
        return kVal === String(key);
      });
      if (!pair) return false;
      current = pair.value;
    } else if (isSeq(current) && typeof key === 'number') {
      current = current.items[key];
    } else {
      return false;
    }
  }

  if (isScalar(current)) {
    current.value = nextValue;
    return true;
  }
  return false;
}

export async function importYamlFile(
  file: File
): Promise<ImportedProjectPayload> {
  const raw = (await file.text()).replace(/^\uFEFF/, '');
  if (!raw.trim()) {
    throw new Error('Yüklenen YAML dosyası boş.');
  }

  const doc = parseDocument(raw);
  if (doc.errors.length > 0) {
    throw new Error(
      `Geçersiz YAML dosyası: ${doc.errors[0].message}`
    );
  }

  const segments: Segment[] = [];
  let segIndex = 1;

  const walk = (node: unknown, path: YamlPathPart[]) => {
    if (isScalar(node)) {
      if (typeof node.value === 'string' && node.value.trim().length > 0) {
        segments.push({
          id: `seg-${segIndex}`,
          index: segIndex,
          lineGroup: segIndex - 1,
          source: node.value,
          target: '',
          meta: {
            keyPath: formatYamlKeyPath(path),
            yamlPath: path,
          },
        });
        segIndex++;
      }
      return;
    }

    if (isMap(node)) {
      for (const item of node.items) {
        if (!isPair(item)) continue;
        const keyStr = isScalar(item.key)
          ? String(item.key.value ?? '')
          : String(item.key ?? '');
        walk(item.value, [...path, keyStr]);
      }
      return;
    }

    if (isSeq(node)) {
      node.items.forEach((child, idx) => {
        walk(child, [...path, idx]);
      });
    }
  };

  walk(doc.contents, []);

  if (segments.length === 0) {
    throw new Error(
      'YAML dosyasında çevrilebilir metin (string) değeri bulunamadı.'
    );
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'yaml',
      fileName: file.name,
      originalPayload: raw,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

export function buildYamlExportContent(
  originalRaw: string,
  segments: Segment[],
  emptySegmentPolicy: EmptySegmentPolicy = 'fallback-source'
): string {
  const doc = parseDocument(originalRaw);
  if (doc.errors.length > 0) {
    throw new Error('Orijinal YAML şablonu ayrıştırılamadı.');
  }

  // Group split sub-segments pointing to the same YAML key path
  const groups = new Map<string, Segment[]>();
  for (const seg of segments) {
    const path = seg.meta?.yamlPath;
    if (!Array.isArray(path) || path.length === 0) continue;
    const key = JSON.stringify(path);
    const list = groups.get(key);
    if (list) list.push(seg);
    else groups.set(key, [seg]);
  }

  for (const group of groups.values()) {
    const path = group[0].meta?.yamlPath;
    if (!path) continue;

    const isUntranslated = group.every((s) => s.target.trim().length === 0);
    const finalText = isUntranslated
      ? emptySegmentPolicy === 'keep-empty'
        ? ''
        : group.map((s) => s.source).join(' ')
      : group
          .map((s) =>
            s.target.trim().length > 0
              ? s.target
              : emptySegmentPolicy === 'keep-empty'
                ? ''
                : s.source
          )
          .filter(Boolean)
          .join(' ');

    setScalarInYamlAst(doc.contents, path, finalText);
  }

  return doc.toString({ lineWidth: 0 });
}

export async function exportYamlProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'yaml' || !info.originalPayload) {
    throw new Error('Orijinal YAML içeriği bulunamadı.');
  }

  const outYaml = buildYamlExportContent(
    info.originalPayload,
    segments,
    emptySegmentPolicy
  );
  const ext = info.fileName.toLowerCase().endsWith('.yml') ? 'yml' : 'yaml';
  const dotIdx = info.fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? info.fileName.slice(0, dotIdx) : info.fileName;

  return (options?.save ?? saveExportedFile)(
    `${base}-ceviri.${ext}`,
    outYaml,
    'text/yaml;charset=utf-8'
  );
}
