import {
  SEVERITY_LABELS,
  type LanguageCode,
  type Project,
  type QaIssue,
  type Segment,
} from '../types/qa';
import {
  saveExportedFile,
  slugifyFileName,
  type SaveFileResult,
} from './downloadUtils';
import { calculateMqmScore } from './mqmUtils';

export async function copyTargetToClipboard(targetText: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(targetText);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = targetText;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

export async function downloadTargetAsTxt(
  projectName: string,
  targetText: string
): Promise<SaveFileResult> {
  const slug = slugifyFileName(projectName);
  return saveExportedFile(
    `${slug}-ceviri.txt`,
    targetText,
    'text/plain;charset=utf-8'
  );
}

export async function downloadQaReportAsMarkdown(
  project: Project,
  segments: Segment[],
  issues: QaIssue[]
): Promise<SaveFileResult> {
  const slug = slugifyFileName(project.name);
  const now = new Date().toLocaleString('tr-TR');
  const confirmedCount = segments.filter(
    (s) => project.confirmedSegmentIds[s.id]
  ).length;
  const pct =
    segments.length > 0
      ? Math.round((confirmedCount / segments.length) * 100)
      : 0;

  const openIssues = issues.filter((i) => !i.applied && !i.ignored);
  const criticalCount = openIssues.filter(
    (i) => i.severity === 'critical'
  ).length;
  const warningCount = openIssues.filter(
    (i) => i.severity === 'warning'
  ).length;
  const suggestionCount = openIssues.filter(
    (i) => i.severity === 'suggestion'
  ).length;

  const lines: string[] = [
    `# Hermes QA Raporu — ${project.name}`,
    '',
    `- **Tarih:** ${now}`,
    `- **Segment İlerlemesi:** ${confirmedCount} / ${segments.length} onaylandı (%${pct})`,
    `- **Açık Bulgu Özeti:** Toplam ${openIssues.length} (Kritik: ${criticalCount}, Uyarı: ${warningCount}, Öneri: ${suggestionCount})`,
    '',
    '## Bulgular',
    '',
  ];

  if (issues.length === 0) {
    lines.push('Hiçbir kalite hatası bulunamadı.');
  } else {
    lines.push(
      '| Segment | Önem | Kategori | Motor | Durum | Başlık | Açıklama | Düzeltme Önerisi |'
    );
    lines.push(
      '| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |'
    );
    const escMd = (text: string) =>
      text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    for (const issue of issues) {
      lines.push(
        `| #${issue.segmentIndex} | ${SEVERITY_LABELS[issue.severity]} | ${escMd(
          issue.categoryLabel
        )} | ${issue.engine === 'ai' ? 'AI' : 'Kural'} | ${
          issue.ignored ? 'Yoksayıldı' : issue.applied ? 'Uygulandı' : 'Açık'
        } | ${escMd(issue.title)} | ${escMd(issue.description)} | ${escMd(
          issue.suggestedFix ?? '—'
        )} |`
      );
    }
  }

  return saveExportedFile(
    `${slug}-qa-raporu.md`,
    lines.join('\n') + '\n',
    'text/markdown;charset=utf-8'
  );
}

export async function downloadQaReportAsCsv(
  projectName: string,
  issues: QaIssue[],
  segments?: Segment[]
): Promise<SaveFileResult> {
  const slug = slugifyFileName(projectName);
  const escCsv = (val: string) =>
    `"${val.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;

  const segById = new Map<string, Segment>();
  if (segments) {
    for (const s of segments) segById.set(s.id, s);
  }

  const headers = [
    'Segment',
    'Önem',
    'Kategori',
    'Motor',
    'Durum',
    'Başlık',
    'Açıklama',
    'Kaynak',
    'Hedef',
    'Düzeltme Önerisi',
  ];

  const rows = issues.map((issue) => {
    const seg = segById.get(issue.segmentId);
    const statusLabel = issue.ignored
      ? 'Yoksayıldı'
      : issue.applied
        ? 'Uygulandı'
        : 'Açık';
    return [
      `#${issue.segmentIndex}`,
      SEVERITY_LABELS[issue.severity],
      issue.categoryLabel,
      issue.engine === 'ai' ? 'AI' : 'Kural',
      statusLabel,
      issue.title,
      issue.description,
      seg?.source ?? '',
      seg?.target ?? '',
      issue.suggestedFix ?? '',
    ]
      .map(escCsv)
      .join(',');
  });

  // Prefix UTF-8 BOM so Turkish characters open cleanly in Microsoft Excel
  const csvContent =
    '\uFEFF' + [headers.map(escCsv).join(','), ...rows].join('\r\n');
  return saveExportedFile(
    `${slug}-qa-raporu.csv`,
    csvContent,
    'text/csv;charset=utf-8'
  );
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Builds a structured, tool-interoperable XML QA report (`hermesQaReport`).
 */
export function buildQaReportXml(
  project: Project,
  segments: Segment[],
  issues: QaIssue[],
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): string {
  const mqm = calculateMqmScore(segments, issues, {
    config: project.mqmConfig,
    errorSpans: project.errorSpans,
  });
  const segById = new Map<string, Segment>();
  for (const s of segments) segById.set(s.id, s);

  const generatedAt = new Date().toISOString();
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<hermesQaReport version="1.5" generatedAt="${escapeXmlAttr(generatedAt)}" project="${escapeXmlAttr(project.name)}" sourceLang="${escapeXmlAttr(sourceLang)}" targetLang="${escapeXmlAttr(targetLang)}">`,
    `  <summary totalSegments="${segments.length}" totalIssues="${issues.length}" errorSpans="${mqm.errorSpanCount}" openCritical="${mqm.criticalCount}" openWarning="${mqm.warningCount}" openSuggestion="${mqm.suggestionCount}" mqmProfile="${escapeXmlAttr(mqm.profileId)}" mqmScore="${mqm.score}" mqmCqs="${mqm.cqs}" mqmRqs="${mqm.rqs}" mqmNpt="${mqm.npt}" mqmApt="${mqm.apt}" mqmVerdict="${escapeXmlAttr(mqm.verdict)}" />`,
    '  <issues>',
  ];

  for (const issue of issues) {
    const seg = segById.get(issue.segmentId);
    const status = issue.ignored
      ? 'ignored'
      : issue.applied
        ? 'applied'
        : 'open';
    lines.push(
      `    <issue id="${escapeXmlAttr(issue.id)}" segmentId="${escapeXmlAttr(issue.segmentId)}" segmentIndex="${issue.segmentIndex}" severity="${escapeXmlAttr(issue.severity)}" category="${escapeXmlAttr(issue.category)}" engine="${escapeXmlAttr(issue.engine)}" status="${status}">`
    );
    lines.push(`      <categoryLabel>${escapeXmlText(issue.categoryLabel)}</categoryLabel>`);
    lines.push(`      <title>${escapeXmlText(issue.title)}</title>`);
    lines.push(`      <description>${escapeXmlText(issue.description)}</description>`);
    if (seg) {
      lines.push(`      <source>${escapeXmlText(seg.source)}</source>`);
      lines.push(`      <target>${escapeXmlText(seg.target)}</target>`);
    }
    if (issue.suggestedFix) {
      lines.push(
        `      <suggestedFix>${escapeXmlText(issue.suggestedFix)}</suggestedFix>`
      );
    }
    lines.push('    </issue>');
  }

  lines.push('  </issues>');
  lines.push('</hermesQaReport>');
  return lines.join('\n') + '\n';
}

export async function downloadQaReportAsXml(
  project: Project,
  segments: Segment[],
  issues: QaIssue[],
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Promise<SaveFileResult> {
  const xml = buildQaReportXml(project, segments, issues, sourceLang, targetLang);
  return saveExportedFile(
    `${slugifyFileName(project.name)}-qa-raporu.xml`,
    xml,
    'application/xml;charset=utf-8'
  );
}
