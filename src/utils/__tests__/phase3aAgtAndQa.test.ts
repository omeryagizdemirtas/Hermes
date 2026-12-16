import { describe, expect, it } from 'vitest';
import {
  computeQaIssueFingerprint,
  runDeterministicQa,
} from '../../engine/deterministicQa';
import { buildPreTranslatePrompt } from '../../engine/geminiPreTranslate';
import {
  DEFAULT_QA_EDITOR_SETTINGS,
  resolveSegmentStatus,
  type GlossaryTerm,
  type Project,
  type QaChecklistRule,
  type Segment,
} from '../../types/qa';
import { buildQaReportXml } from '../exportUtils';
import { buildMqmHtmlReport, calculateMqmScore } from '../mqmUtils';
import {
  matchesGlossaryTermInText,
  matchGlossaryTermsForSource,
} from '../turkishMorph';

describe('AGT pre-translation prompt builder & machine_draft status', () => {
  it('injects 3-5 TM fuzzy matches, matched glossary/forbidden terms, prev 2 + next 1 neighbors, tone profile, and tag rules', () => {
    const prev2: Segment = {
      id: 'seg-1',
      index: 1,
      lineGroup: 0,
      source: 'Welcome to the dashboard.',
      target: 'Kontrol paneline hoş geldiniz.',
    };
    const prev1: Segment = {
      id: 'seg-2',
      index: 2,
      lineGroup: 1,
      source: 'Please review the contract terms.',
      target: 'Lütfen sözleşme koşullarını inceleyiniz.',
    };
    const current: Segment = {
      id: 'seg-3',
      index: 3,
      lineGroup: 2,
      source: 'Click <g id="1">Save</g> to store {0} records in the contract<x id="2"/>.',
      target: '',
      maxChars: 80,
      comment: 'Hukuki resmiyet korunsun',
    };
    const next1: Segment = {
      id: 'seg-4',
      index: 4,
      lineGroup: 3,
      source: 'You can export the report afterward.',
      target: '',
    };

    const glossary: GlossaryTerm[] = [
      {
        id: 't1',
        source: 'contract',
        target: 'sözleşme',
        domain: 'Hukuk',
      },
      {
        id: 't2',
        source: 'unrelated term',
        target: 'alakasız terim',
        domain: 'Genel',
      },
      {
        id: 't3',
        source: 'contract',
        target: 'kontrat',
        domain: 'Hukuk',
        forbidden: true,
      },
    ];

    const tmMatches = [
      {
        source_text: 'Click Save to store records.',
        target_text: 'Kayıtları saklamak için Kaydet düğmesine tıklayın.',
        score: 88,
      },
      {
        source_text: 'Store records in the contract.',
        target_text: 'Kayıtları sözleşmede saklayın.',
        score: 76,
      },
      {
        source_text: 'Save your changes now.',
        target_text: 'Değişikliklerinizi şimdi kaydedin.',
        score: 64,
      },
    ];

    const prompt = buildPreTranslatePrompt({
      current,
      prevSegments: [prev2, prev1],
      nextSeg: next1,
      glossaryTerms: glossary,
      tmMatches,
      toneProfile: 'formal',
      srcLangLabel: 'İngilizce (EN)',
      tgtLangLabel: 'Türkçe (TR)',
      sourceLang: 'EN',
    });

    // 1. Top 3 TM matches with similarity %
    expect(prompt).toContain('[%88]');
    expect(prompt).toContain('[%76]');
    expect(prompt).toContain('[%64]');

    // 2. Active-segment matched mandatory & forbidden terms (and excludes unmatched noise)
    expect(prompt).toContain('"contract" => "sözleşme"');
    expect(prompt).toContain('YASAKLI TERİMLER');
    expect(prompt).toContain('"kontrat"');
    expect(prompt).not.toContain('alakasız terim');

    // 3. Neighboring context: previous 2 + next 1
    expect(prompt).toContain('Önceki Segment (-2)');
    expect(prompt).toContain('Welcome to the dashboard.');
    expect(prompt).toContain('Önceki Segment (-1)');
    expect(prompt).toContain('Lütfen sözleşme koşullarını inceleyiniz.');
    expect(prompt).toContain('Sonraki Segment (+1)');
    expect(prompt).toContain('You can export the report afterward.');

    // 4. Tone & Formality profile
    expect(prompt).toContain('Ton ve Resmiyet Profili (Resmi)');
    expect(prompt).toContain('"siz" dili');

    // 5. Strict inline tag preservation rule
    expect(prompt).toContain('KRİTİK ETİKET KORUMA KURALI');
    expect(prompt).toContain('"<g id="1">"');
    expect(prompt).toContain('"</g>"');
    expect(prompt).toContain('"{0}"');
    expect(prompt).toContain('"<x id="2"/>"');
  });

  it('preserves machine_draft status until explicitly confirmed', () => {
    const emptySeg: Segment = {
      id: 's1',
      index: 1,
      lineGroup: 0,
      source: 'Hello',
      target: '',
    };
    expect(resolveSegmentStatus(emptySeg)).toBe('empty');

    const aiDraftSeg: Segment = {
      ...emptySeg,
      target: 'Merhaba',
      status: 'machine_draft',
    };
    // Remains machine_draft without confirmation
    expect(resolveSegmentStatus(aiDraftSeg, {}, { s1: true })).toBe(
      'machine_draft'
    );
    // Still machine_draft after human edit before confirming
    expect(
      resolveSegmentStatus({ ...aiDraftSeg, target: 'Merhaba!' }, {}, { s1: true })
    ).toBe('machine_draft');
    // Transitions cleanly to confirmed only upon explicit confirmation
    expect(resolveSegmentStatus(aiDraftSeg, { s1: true }, {})).toBe(
      'confirmed'
    );
    // Human-typed segment without AI flag is plain draft
    expect(
      resolveSegmentStatus({ ...emptySeg, target: 'Selam' }, {}, {})
    ).toBe('draft');
  });
});

describe('Turkish morphology, consonant softening & suffix-tolerant glossary matcher', () => {
  it('matches consonant softening (p->b, ç->c, t->d, k->ğ), vowel drops, suffixes, and İ/ı casing', () => {
    expect(matchesGlossaryTermInText('Bu kitabın kapağı mavi.', 'kitap', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Sözleşmenin maddeleri geçerlidir.', 'sözleşme', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Bahçedeki ağacı budadık.', 'ağaç', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Yeni kanıtı dosyaya ekleyin.', 'kanıt', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Kanıdı mahkemeye sundular.', 'kanıt', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Raporun bölümlerinden biri eksik.', 'bölüm', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText("Yarın istanbul'da buluşuyoruz.", 'İSTANBUL', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Bu kaydın tarihi güncellendi.', 'kayıt', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Çeviri belleğinde eşleşme bulundu.', 'çeviri belleği', 'TR')).toBe(true);
  });

  it('prevents false-positive prefix matches on unrelated Turkish words', () => {
    expect(matchesGlossaryTermInText('Salonda yeni kanepe var.', 'kan', 'TR')).toBe(false);
    expect(matchesGlossaryTermInText('Yeni kanun yürürlüğe girdi.', 'kan', 'TR')).toBe(false);
    expect(matchesGlossaryTermInText('Durum gayet belli oldu.', 'bel', 'TR')).toBe(false);
    expect(matchesGlossaryTermInText('Sistemde bir hata oluştu.', 'hat', 'TR')).toBe(false);
    expect(matchesGlossaryTermInText('Para kasada duruyor.', 'kas', 'TR')).toBe(false);
  });

  it('matches short and multi-syllable inflected Turkish glossary terms via strict morphotactics', () => {
    expect(matchesGlossaryTermInText('Hata kodu ekranda göründü.', 'kod', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Uygulama dili güncellendi.', 'dil', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Araç yolda kaldı.', 'yol', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Bu kitabın kapağı mavi.', 'kitap', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Bahçedeki ağacı budadık.', 'ağaç', 'TR')).toBe(true);
    expect(matchesGlossaryTermInText('Raporun bölümlerinden biri eksik.', 'bölüm', 'TR')).toBe(true);
  });

  it('produces zero false-positive glossary violations on inflected Turkish targets in deterministic QA', () => {
    const terms: GlossaryTerm[] = [
      { id: 'g1', source: 'book', target: 'kitap', domain: 'Genel' },
      { id: 'g2', source: 'contract', target: 'sözleşme', domain: 'Hukuk' },
      { id: 'g3', source: 'tree', target: 'ağaç', domain: 'Genel' },
      { id: 'g4', source: 'section', target: 'bölüm', domain: 'Teknik' },
      {
        id: 'g5',
        source: 'contract',
        target: 'kontrat',
        domain: 'Hukuk',
        forbidden: true,
      },
    ];

    const segs: Segment[] = [
      {
        id: 'seg-1',
        index: 1,
        lineGroup: 0,
        source: 'Read the book and contract section under the tree.',
        target: 'Ağacı geçip kitabın ve sözleşmenin bölümlerinden birini okuyun.',
      },
      {
        id: 'seg-2',
        index: 2,
        lineGroup: 1,
        source: 'Sign the contract today.',
        target: 'Bugün kontratı imzalayın.',
      },
    ];

    const issues = runDeterministicQa(segs, terms, DEFAULT_QA_EDITOR_SETTINGS, 'EN', 'TR');

    // Seg 1 inflected terms (ağacı, kitabın, sözleşmenin, bölümlerinden) must produce ZERO glossary errors
    const seg1Glossary = issues.filter(
      (i) => i.segmentId === 'seg-1' && i.category === 'glossary_violation'
    );
    expect(seg1Glossary).toHaveLength(0);

    // Seg 2 uses inflected forbidden term "kontratı" and lacks "sözleşme"
    expect(
      issues.some(
        (i) => i.segmentId === 'seg-2' && i.category === 'forbidden_term'
      )
    ).toBe(true);
    expect(
      issues.some(
        (i) => i.segmentId === 'seg-2' && i.category === 'glossary_violation'
      )
    ).toBe(true);

    const matched = matchGlossaryTermsForSource('Sign the contract', terms, 'EN');
    expect(matched.matchedApproved.map((t) => t.target)).toEqual(['sözleşme']);
    expect(matched.matchedForbidden.map((t) => t.target)).toEqual(['kontrat']);
  });
});

describe('ApSIC Xbench 17 deterministic QA, ignore memory, custom checklist & XML/HTML export', () => {
  it('detects URL/email, alphanumeric codes, unpaired brackets/quotes, repeated words, and whitespace/hidden Unicode', () => {
    const segments: Segment[] = [
      {
        id: 's1',
        index: 1,
        lineGroup: 0,
        source: 'Visit https://hermes.dev or email help@hermes.dev for ERR-404 and SKU92A.',
        target: 'Destek için https://wrong.dev adresine gidin ve ERR-405 kodunu bildirin.',
      },
      {
        id: 's2',
        index: 2,
        lineGroup: 1,
        source: 'Open (Settings) and click "Save" in Istanbul.',
        target: "İstanbul'da (Ayarlar menüsünde \"Kaydet düğmesine ve ve tıklayın.  \u200B",
      },
      {
        id: 's3',
        index: 3,
        lineGroup: 2,
        source: 'Check the status carefully.',
        target: "İstanbul'daki <g id=\"1\">durumu</g> kontrol edin.",
      },
    ];

    const issues = runDeterministicQa(
      segments,
      [],
      DEFAULT_QA_EDITOR_SETTINGS,
      'EN',
      'TR'
    );

    const catsFor = (segId: string) =>
      issues.filter((i) => i.segmentId === segId).map((i) => i.category);

    // s1: missing URL/email + missing alphanumeric codes (ERR-404, SKU92A)
    expect(catsFor('s1')).toContain('url_email_mismatch');
    expect(catsFor('s1')).toContain('alphanumeric_mismatch');

    // s2: unpaired '(' + unpaired '"' + repeated "ve ve" + double space & ZWSP
    expect(catsFor('s2')).toContain('unpaired_brackets');
    expect(catsFor('s2')).toContain('unpaired_quotes');
    expect(catsFor('s2')).toContain('repeated_words');
    expect(catsFor('s2')).toContain('whitespace_unicode');

    const repeatedIssue = issues.find(
      (i) => i.segmentId === 's2' && i.category === 'repeated_words'
    );
    expect(repeatedIssue?.suggestedFix).not.toContain('ve ve');

    // s3: Turkish apostrophe ("İstanbul'daki") and XML attribute quotes (<g id="1">) must NOT false-trigger quote check
    expect(catsFor('s3')).not.toContain('unpaired_quotes');
    expect(catsFor('s3')).not.toContain('unpaired_brackets');
  });

  it('supports optional identical source/target, CamelCase, ALL-CAPS checks and bidirectional inconsistency', () => {
    const segments: Segment[] = [
      {
        id: 's1',
        index: 1,
        lineGroup: 0,
        source: 'Open PowerPoint using the GDPR API.',
        target: 'Open PowerPoint using the GDPR API.',
      },
      {
        id: 's2',
        index: 2,
        lineGroup: 1,
        source: 'Configure GitHub and SQL settings.',
        target: 'Ayarları yapılandırın.',
      },
      {
        id: 's3',
        index: 3,
        lineGroup: 2,
        source: 'Save file',
        target: 'Dosyayı kaydet',
      },
      {
        id: 's4',
        index: 4,
        lineGroup: 3,
        source: 'Save file',
        target: 'Dosyayı sakla',
      },
      {
        id: 's5',
        index: 5,
        lineGroup: 4,
        source: 'Store document',
        target: 'Dosyayı sakla',
      },
    ];

    // Off by default
    const defaultIssues = runDeterministicQa(
      segments,
      [],
      DEFAULT_QA_EDITOR_SETTINGS,
      'EN',
      'TR'
    );
    expect(defaultIssues.some((i) => i.category === 'identical_source_target')).toBe(false);
    expect(defaultIssues.some((i) => i.category === 'unmatched_camelcase')).toBe(false);
    expect(defaultIssues.some((i) => i.category === 'unmatched_allcaps')).toBe(false);
    // Bidirectional inconsistency IS on by default
    expect(defaultIssues.some((i) => i.category === 'source_to_target_inconsistency')).toBe(true);
    expect(defaultIssues.some((i) => i.category === 'target_to_source_inconsistency')).toBe(true);

    // Enabled explicitly
    const strictIssues = runDeterministicQa(
      segments,
      [],
      {
        ...DEFAULT_QA_EDITOR_SETTINGS,
        checkIdenticalSourceTarget: true,
        checkCamelCase: true,
        checkAllCaps: true,
      },
      'EN',
      'TR'
    );
    expect(strictIssues.some((i) => i.segmentId === 's1' && i.category === 'identical_source_target')).toBe(true);
    expect(strictIssues.some((i) => i.segmentId === 's2' && i.category === 'unmatched_camelcase')).toBe(true);
    expect(strictIssues.some((i) => i.segmentId === 's2' && i.category === 'unmatched_allcaps')).toBe(true);
  });

  it('runs inherited personal + project Regex/plain-text checklist rules and persists ignore memory across re-runs', () => {
    const segments: Segment[] = [
      {
        id: 's1',
        index: 1,
        lineGroup: 0,
        source: 'Please click here to continue.',
        target: 'Devam etmek için lütfen tıklayınız ve bir bir kontrol edin.',
      },
    ];

    const checklistRules: QaChecklistRule[] = [
      {
        id: 'r1',
        name: 'Tıklayınız yerine Tıklayın kullan',
        targetPattern: '\\btıklayınız\\b',
        mode: 'must_not_match',
        isRegex: true,
        severity: 'warning',
        enabled: true,
        scope: 'global',
      },
      {
        id: 'r2',
        name: 'Bozuk regex çökmemeli',
        targetPattern: '[unclosed(',
        mode: 'must_not_match',
        isRegex: true,
        severity: 'warning',
        enabled: true,
        scope: 'project',
      },
    ];

    const firstRun = runDeterministicQa(
      segments,
      [],
      DEFAULT_QA_EDITOR_SETTINGS,
      'EN',
      'TR',
      { checklistRules }
    );

    const checklistIssue = firstRun.find(
      (i) => i.category === 'checklist_violation'
    );
    const repeatIssue = firstRun.find((i) => i.category === 'repeated_words');
    expect(checklistIssue).toBeDefined();
    expect(repeatIssue).toBeDefined();
    expect(checklistIssue?.fingerprint).toBe(
      computeQaIssueFingerprint(
        's1',
        'checklist_violation',
        checklistIssue!.title
      )
    );

    // Ignore checklistIssue via persistent fingerprint memory & re-run QA
    const ignoredMap = { [checklistIssue!.fingerprint!]: true };
    const secondRun = runDeterministicQa(
      segments,
      [],
      DEFAULT_QA_EDITOR_SETTINGS,
      'EN',
      'TR',
      { checklistRules, ignoredFingerprints: ignoredMap }
    );

    const secondChecklist = secondRun.find(
      (i) => i.category === 'checklist_violation'
    );
    const secondRepeat = secondRun.find((i) => i.category === 'repeated_words');
    expect(secondChecklist?.ignored).toBe(true);
    expect(secondRepeat?.ignored).toBeUndefined();

    // Ignored false positives must be excluded from MQM 2.0 penalty score
    const mqmBefore = calculateMqmScore(segments, firstRun, {
      evaluatedWordCount: 500,
    });
    const mqmAfter = calculateMqmScore(segments, secondRun, {
      evaluatedWordCount: 500,
    });
    expect(mqmAfter.warningCount).toBe(mqmBefore.warningCount - 1);
    expect(mqmAfter.apt).toBeLessThan(mqmBefore.apt);
    expect(mqmAfter.score).toBeGreaterThan(mqmBefore.score);

    // Verify structured XML & filterable HTML QA reports
    const project: Project = {
      id: 'p1',
      name: 'Test Projesi',
      sourceText: segments[0].source,
      targetText: segments[0].target,
      glossaryText: '',
      segmentationMode: 'auto',
      confirmedSegmentIds: {},
      updatedAt: Date.now(),
    };
    const xml = buildQaReportXml(project, segments, secondRun, 'EN', 'TR');
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<hermesQaReport');
    expect(xml).toContain('category="checklist_violation"');
    expect(xml).toContain('status="ignored"');

    const html = buildMqmHtmlReport(project, segments, secondRun, 'EN', 'TR');
    expect(html).toContain('id="qaSevFilter"');
    expect(html).toContain('id="qaCatFilter"');
    expect(html).toContain('id="qaSearch"');
  });
});
