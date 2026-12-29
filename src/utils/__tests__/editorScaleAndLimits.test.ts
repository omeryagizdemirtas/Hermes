// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { runDeterministicQa } from '../../engine/deterministicQa';
import type { SegmentIssueCounts } from '../../components/editor/types';
import { DEFAULT_QA_EDITOR_SETTINGS, type Segment } from '../../types/qa';
import { importTranslationFile } from '../fileFormats';
import {
  summarizeInvisibleChars,
  tokenizeInvisibleChars,
} from '../invisibleChars';
import { countTextCharsWithoutTags, evaluateCharLimit } from '../tagUtils';
import {
  buildSegmentIndexMap,
  estimateSegmentRowHeight,
  filterSegmentsForView,
  resolveJumpTarget,
} from '../virtualSegmentUtils';

describe('invisibleChars tokenizer and anomaly detection', () => {
  it('tokenizes spaces, double spaces, NBSP, tabs, newlines, and zero-width chars losslessly', () => {
    const sample =
      'Merhaba dünya  test\u00A0NBSP\tsekme\nalt\r\n\u200B\uFEFFson';
    const tokens = tokenizeInvisibleChars(sample);

    // Must never alter or lose any underlying character
    expect(tokens.map((t) => t.raw).join('')).toBe(sample);

    expect(tokens.some((t) => t.kind === 'space' && t.symbol === '·')).toBe(
      true
    );
    expect(
      tokens.some((t) => t.kind === 'double_space' && t.symbol === '··')
    ).toBe(true);
    expect(
      tokens.some(
        (t) => t.kind === 'nbsp' && t.symbol === '°' && t.codePoint === 'U+00A0'
      )
    ).toBe(true);
    expect(tokens.some((t) => t.kind === 'tab' && t.symbol === '→')).toBe(true);
    expect(tokens.filter((t) => t.kind === 'newline')).toHaveLength(2);
    expect(
      tokens.filter((t) => t.kind === 'zero_width').map((t) => t.symbol)
    ).toEqual(['ZWSP', 'BOM']);
  });

  it('summarizes invisible character anomalies accurately', () => {
    const clean = summarizeInvisibleChars('Normal tek boşluklu cümle.');
    expect(clean.hasAnomalies).toBe(false);
    expect(clean.doubleSpaces).toBe(0);
    expect(clean.nbspCount).toBe(0);
    expect(clean.zeroWidthCount).toBe(0);

    const messy = summarizeInvisibleChars(
      'Çift  boşluk   var\u00A0ve\u200Bgizli\u00ADtire'
    );
    expect(messy.hasAnomalies).toBe(true);
    expect(messy.doubleSpaces).toBe(2);
    expect(messy.nbspCount).toBe(1);
    expect(messy.zeroWidthCount).toBe(2);
  });
});

describe('tag-stripped character counting, XLIFF maxwidth, and maxChars QA rule', () => {
  it('counts characters excluding inline XLIFF/HTML/DOCX tags and evaluates thresholds', () => {
    const tagged = '<g id="1">Kaydet</g> ve devam et<x id="2"/>';
    // Visible text: "Kaydet ve devam et" -> 18 characters
    expect(countTextCharsWithoutTags(tagged)).toBe(18);
    expect(countTextCharsWithoutTags('[1]Önemli[/1] <b>not</b>')).toBe(10);

    // < 85% -> neutral
    const ok = evaluateCharLimit(tagged, 30);
    expect(ok.charCount).toBe(18);
    expect(ok.status).toBe('neutral');
    expect(ok.overflow).toBe(0);

    // 85% .. 100% -> warning
    const warn = evaluateCharLimit(tagged, 20);
    expect(warn.percentage).toBe(90);
    expect(warn.status).toBe('warning');
    expect(warn.overflow).toBe(0);

    // > 100% -> exceeded with exact overflow count
    const over = evaluateCharLimit(tagged, 15);
    expect(over.status).toBe('exceeded');
    expect(over.overflow).toBe(3);
  });

  it('extracts XLIFF 1.2 maxwidth (char unit) and XLIFF 2.0 sizeRestriction while ignoring pixel widths', async () => {
    const xliff12 = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file source-language="en" target-language="tr" datatype="plaintext" original="ui.json">
    <body>
      <trans-unit id="btn_save" maxwidth="20" size-unit="char">
        <source>Save changes</source>
        <target>Değişiklikleri kaydet</target>
      </trans-unit>
      <trans-unit id="banner_px" maxwidth="320" size-unit="pixel">
        <source>Welcome</source>
        <target>Hoş geldiniz</target>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    const file12 = new File([xliff12], 'limits.xliff', {
      type: 'application/xml',
    });
    const res12 = await importTranslationFile(file12);
    expect(res12.segments[0].maxChars).toBe(20);
    expect(res12.segments[1].maxChars).toBeUndefined();

    const xliff20 = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="2.0" xmlns="urn:oasis:names:tc:xliff:document:2.0" xmlns:slr="urn:oasis:names:tc:xliff:sizerestriction:2.0" srcLang="en" trgLang="tr">
  <file id="f1">
    <unit id="u1" slr:sizeRestriction="35">
      <segment>
        <source>Confirm order</source>
        <target>Siparişi onayla</target>
      </segment>
    </unit>
  </file>
</xliff>`;

    const file20 = new File([xliff20], 'limits20.xliff', {
      type: 'application/xml',
    });
    const res20 = await importTranslationFile(file20);
    expect(res20.segments[0].maxChars).toBe(35);
  });

  it('reports char_limit_exceeded in deterministic QA only when tag-stripped target exceeds limit', () => {
    const segments: Segment[] = [
      {
        id: 'seg-1',
        index: 1,
        lineGroup: 0,
        source: '<g id="1">Save</g><x id="2"/>',
        // Raw length is 31, but tag-stripped length is only 6 ("Kaydet") <= 10!
        target: '<g id="1">Kaydet</g><x id="2"/>',
        maxChars: 10,
      },
      {
        id: 'seg-2',
        index: 2,
        lineGroup: 1,
        source: 'Submit form',
        // Tag-stripped length is 20 > 12 (+8 overflow)
        target: '<b>Formu şimdi gönderin</b>',
        maxChars: 12,
      },
      {
        id: 'seg-3',
        index: 3,
        lineGroup: 2,
        source: 'Continue',
        // Inherits project defaultMaxChars = 10 -> length 15 > 10 (+5 overflow)
        target: 'Devam etmek için',
      },
    ];

    const issues = runDeterministicQa(
      segments,
      [],
      DEFAULT_QA_EDITOR_SETTINGS,
      'EN',
      'TR',
      10
    );

    const charLimitIssues = issues.filter(
      (i) => i.category === 'char_limit_exceeded'
    );
    expect(charLimitIssues).toHaveLength(2);
    expect(charLimitIssues.map((i) => i.segmentId)).toEqual(['seg-2', 'seg-3']);
    expect(charLimitIssues[0].title).toContain('+8');
    expect(charLimitIssues[1].title).toContain('+6');
  });
});

describe('10,000-segment virtualization, filtering, and index resolution', () => {
  it('filters, indexes, estimates heights, and resolves jump targets across 10,000 segments rapidly', () => {
    const total = 10_000;
    const segments: Segment[] = new Array(total);
    const confirmed: Record<string, boolean> = {};
    const aiDrafts: Record<string, boolean> = {};
    const issuesBySegment = new Map<string, SegmentIssueCounts>();

    for (let i = 0; i < total; i++) {
      const id = `seg-${i + 1}`;
      segments[i] = {
        id,
        index: i + 1,
        lineGroup: i,
        source: `Source segment number ${i + 1} with sample localization text.`,
        target: i % 5 === 0 ? '' : `Hedef segment ${i + 1} çevirisi.`,
        locked: i % 20 === 0 ? true : undefined,
        comment: i % 50 === 0 ? 'İnceleme notu' : undefined,
        maxChars: i % 10 === 0 ? 60 : undefined,
      };
      if (i % 2 === 0) confirmed[id] = true;
      if (i % 7 === 0) aiDrafts[id] = true;
      if (i % 25 === 0) {
        issuesBySegment.set(id, { critical: 1, warning: 0, suggestion: 0 });
      }
    }

    const startMs = performance.now();

    const allMap = buildSegmentIndexMap(segments);
    expect(allMap.size).toBe(total);
    expect(allMap.get('seg-9876')).toBe(9875);

    const emptyVisible = filterSegmentsForView(segments, {
      activeFilter: 'empty',
      confirmedSegmentIds: confirmed,
      aiTranslatedSegmentIds: aiDrafts,
      issuesBySegment,
    });
    expect(emptyVisible).toHaveLength(2_000);

    const emptyIndexMap = buildSegmentIndexMap(emptyVisible);

    // Jump to an empty segment visible under active 'empty' filter (#9996 -> index 9995 -> 9995 % 5 === 0)
    const visibleJump = resolveJumpTarget(segments, emptyIndexMap, 9996);
    expect(visibleJump.segment?.id).toBe('seg-9996');
    expect(visibleJump.requiresFilterReset).toBe(false);
    expect(visibleJump.visibleIndex).toBe(1999);

    // Jump to a filled segment hidden by 'empty' filter (#9876 -> 9875 % 5 === 0? Wait: 9877 -> 9876 % 5 !== 0)
    const hiddenJump = resolveJumpTarget(segments, emptyIndexMap, 9877);
    expect(hiddenJump.segment?.id).toBe('seg-9877');
    expect(hiddenJump.requiresFilterReset).toBe(true);
    expect(hiddenJump.visibleIndex).toBeNull();

    // Estimate heights across all 10,000 rows without NaN or zero values
    let minHeight = Infinity;
    for (let i = 0; i < total; i++) {
      const h = estimateSegmentRowHeight(segments[i]);
      if (h < minHeight) minHeight = h;
    }
    expect(minHeight).toBeGreaterThanOrEqual(56);

    const elapsedMs = performance.now() - startMs;
    expect(elapsedMs).toBeLessThan(250);
  });
});
