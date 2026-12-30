import type { Project, Segment } from '../../types/qa';
import { saveExportedFile, type SaveFileResult } from '../downloadUtils';
import {
  assertNonBinaryText,
  buildTranslatedFileName,
  combineGroupSegmentTexts,
  readTextWithEncodingFallback,
  type ExportFormatOptions,
  type ImportedProjectPayload,
} from './shared';

const SRT_TIMECODE_RE = /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/;

const SRT_TIMELINE_RE =
  /^(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})(?:\s+.*)?$/;

export function parseSrtTimeToMs(timeStr: string): number | null {
  const m = timeStr.trim().match(SRT_TIMECODE_RE);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const ss = Number(m[3]);
  if (mm > 59 || ss > 59) return null;
  const ms = Number(m[4].padEnd(3, '0'));
  return ((hh * 60 + mm) * 60 + ss) * 1000 + ms;
}

export function computeSrtDurationSec(
  startTime?: string,
  endTime?: string
): number | undefined {
  if (!startTime || !endTime) return undefined;
  const startMs = parseSrtTimeToMs(startTime);
  const endMs = parseSrtTimeToMs(endTime);
  if (startMs === null || endMs === null) return undefined;
  return Number(Math.max(0.1, (endMs - startMs) / 1000).toFixed(2));
}

function splitSrtIntoCueBlocks(raw: string): string[] {
  const lines = raw.split(/\r?\n/);
  const blocks: string[] = [];
  let current: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      if (current.length > 0) {
        blocks.push(current.join('\n'));
        current = [];
      }
      continue;
    }

    // Handle malformed SRTs missing a blank line before the next numbered cue
    const nextTrimmed = (lines[i + 1] ?? '').trim();
    if (
      current.length >= 2 &&
      /^\d+$/.test(trimmed) &&
      SRT_TIMELINE_RE.test(nextTrimmed)
    ) {
      blocks.push(current.join('\n'));
      current = [line];
      continue;
    }

    // Handle malformed SRTs missing both a blank line and cue index before the next timecode line
    if (
      current.length >= 2 &&
      current.some((l) => SRT_TIMELINE_RE.test(l.trim())) &&
      SRT_TIMELINE_RE.test(trimmed)
    ) {
      blocks.push(current.join('\n'));
      current = [line];
      continue;
    }

    current.push(line);
  }

  if (current.length > 0) {
    blocks.push(current.join('\n'));
  }

  return blocks;
}

export async function importSrtFile(
  file: File,
  sourceLang = 'auto'
): Promise<ImportedProjectPayload> {
  const raw = (await readTextWithEncodingFallback(file, sourceLang)).replace(
    /^\uFEFF/,
    ''
  );
  assertNonBinaryText(raw, '.srt');

  if (!raw.trim()) {
    throw new Error('Yüklenen .srt altyazı dosyası boş.');
  }

  const blocks = splitSrtIntoCueBlocks(raw.trim());
  const segments: Segment[] = [];
  let segIndex = 1;

  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const timeLineIdx = lines.findIndex((l) => SRT_TIMELINE_RE.test(l.trim()));
    if (timeLineIdx === -1) continue;

    const match = lines[timeLineIdx].trim().match(SRT_TIMELINE_RE);
    if (!match) continue;

    const startTime = match[1];
    const endTime = match[2];
    const startMs = parseSrtTimeToMs(startTime);
    const endMs = parseSrtTimeToMs(endTime);
    if (startMs === null || endMs === null) continue;

    const srtIndex =
      timeLineIdx > 0 && /^\d+$/.test(lines[timeLineIdx - 1].trim())
        ? Number(lines[timeLineIdx - 1].trim())
        : segIndex;

    const durationSec = Math.max(0.1, (endMs - startMs) / 1000);

    const textBody = lines
      .slice(timeLineIdx + 1)
      .join('\n')
      .trim();
    if (!textBody) continue;

    segments.push({
      id: `seg-${segIndex}`,
      index: segIndex,
      lineGroup: segIndex - 1,
      source: textBody,
      target: '',
      meta: {
        srtIndex,
        startTime,
        endTime,
        durationSec: Number(durationSec.toFixed(2)),
      },
    });
    segIndex++;
  }

  if (segments.length === 0) {
    throw new Error(
      "Geçersiz .srt dosyası: '00:00:01,000 --> 00:00:04,000' biçiminde geçerli zaman kodlu ve metin içeren altyazı bloğu bulunamadı."
    );
  }

  return {
    projectName: file.name,
    importedFile: {
      format: 'srt',
      fileName: file.name,
    },
    segments,
    sourceText: segments.map((s) => s.source).join('\n'),
    targetText: segments.map((s) => s.target).join('\n'),
  };
}

export async function exportSrtProject(
  project: Project,
  segments: Segment[],
  options?: ExportFormatOptions
): Promise<SaveFileResult> {
  const emptySegmentPolicy = options?.emptySegmentPolicy ?? 'fallback-source';
  const info = project.importedFile;
  if (!info || info.format !== 'srt') {
    throw new Error('Bu proje .srt olarak içe aktarılmamış.');
  }

  // Recombine sub-segments split from the same SRT cue while keeping merged cues sequential (1..N)
  const cueGroups: Segment[][] = [];
  const groupIndexById = new Map<string, number>();

  for (const seg of segments) {
    const groupId = seg.meta?.exportGroupId;
    if (groupId && groupIndexById.has(groupId)) {
      cueGroups[groupIndexById.get(groupId)!].push(seg);
    } else {
      if (groupId) {
        groupIndexById.set(groupId, cueGroups.length);
      }
      cueGroups.push([seg]);
    }
  }

  const blocks = cueGroups.map((group, idx) => {
    const num = idx + 1;
    const first = group[0];
    const last = group[group.length - 1];
    const start = first.meta?.startTime ?? '00:00:00,000';
    const end = last.meta?.endTime ?? first.meta?.endTime ?? '00:00:02,000';
    const text = combineGroupSegmentTexts(group, ' ', emptySegmentPolicy).trim();
    return `${num}\r\n${start} --> ${end}\r\n${text}`;
  });

  const content = blocks.join('\r\n\r\n') + '\r\n';
  return (options?.save ?? saveExportedFile)(
    buildTranslatedFileName(info.fileName, 'srt'),
    content,
    'text/plain;charset=utf-8'
  );
}
