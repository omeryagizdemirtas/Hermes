import { describe, expect, it } from 'vitest';
import {
  detectShortcutConflicts,
  exportShortcutConfigJson,
  getConflictsForAction,
  getEffectiveBindings,
  importShortcutConfigJson,
  keyboardEventToCombo,
  normalizeCombo,
  resolveShortcutAction,
  SHORTCUT_ACTIONS,
  SHORTCUT_PRESETS,
  TM_INSERT_ACTION_IDS,
  type KeyboardEventLike,
  type ShortcutConfig,
  type ShortcutProfileId,
} from '../shortcutProfiles';
import { findNextMissingTag } from '../tagUtils';

function makeKeyEvent(
  partial: Partial<KeyboardEventLike> & { key: string }
): KeyboardEventLike {
  return {
    code: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    getModifierState: () => false,
    ...partial,
  };
}

describe('shortcutProfiles presets and conflict checks', () => {
  it('has zero conflicts across hermes, trados, and memoq presets', () => {
    const profileIds: ShortcutProfileId[] = ['hermes', 'trados', 'memoq'];

    for (const id of profileIds) {
      const bindings = SHORTCUT_PRESETS[id];
      const conflicts = detectShortcutConflicts(bindings);
      expect(conflicts, `Profile "${id}" has unexpected conflicts`).toEqual([]);

      for (const action of SHORTCUT_ACTIONS) {
        expect(
          normalizeCombo(bindings[action.id]),
          `Missing or invalid binding for ${id}.${action.id}`
        ).not.toBe('');
      }
    }
  });

  it('distinguishes F8 as run_qa in Trados and insert_next_tag in memoQ', () => {
    const f8Event = makeKeyEvent({ key: 'F8', code: 'F8' });

    const tradosAction = resolveShortcutAction(f8Event, SHORTCUT_PRESETS.trados);
    const memoqAction = resolveShortcutAction(f8Event, SHORTCUT_PRESETS.memoq);
    const hermesAction = resolveShortcutAction(f8Event, SHORTCUT_PRESETS.hermes);

    expect(tradosAction).toBe('run_qa');
    expect(memoqAction).toBe('insert_next_tag');
    expect(hermesAction).toBeNull();
  });

  it('maps Trados Studio core shortcuts accurately', () => {
    const b = SHORTCUT_PRESETS.trados;

    expect(
      resolveShortcutAction(
        makeKeyEvent({ key: 'Enter', ctrlKey: true }),
        b
      )
    ).toBe('confirm_next_unconfirmed');

    expect(
      resolveShortcutAction(
        makeKeyEvent({ key: 'Enter', ctrlKey: true, altKey: true }),
        b
      )
    ).toBe('confirm_next');

    expect(
      resolveShortcutAction(
        makeKeyEvent({ key: 'Insert', ctrlKey: true }),
        b
      )
    ).toBe('copy_source_to_target');

    expect(resolveShortcutAction(makeKeyEvent({ key: 'F3' }), b)).toBe(
      'concordance'
    );

    expect(
      resolveShortcutAction(
        makeKeyEvent({ key: 'F2', ctrlKey: true, shiftKey: true }),
        b
      )
    ).toBe('quick_add_term');

    expect(
      resolveShortcutAction(makeKeyEvent({ key: ',', ctrlKey: true }), b)
    ).toBe('insert_next_tag');

    expect(
      resolveShortcutAction(makeKeyEvent({ key: 'l', ctrlKey: true }), b)
    ).toBe('toggle_lock');

    expect(resolveShortcutAction(makeKeyEvent({ key: 'F8' }), b)).toBe(
      'run_qa'
    );

    for (let i = 1; i <= 9; i++) {
      expect(
        resolveShortcutAction(
          makeKeyEvent({ key: String(i), code: `Digit${i}`, ctrlKey: true }),
          b
        )
      ).toBe(TM_INSERT_ACTION_IDS[i - 1]);
    }
  });

  it('maps memoQ core shortcuts accurately', () => {
    const b = SHORTCUT_PRESETS.memoq;

    expect(
      resolveShortcutAction(
        makeKeyEvent({ key: 'Enter', ctrlKey: true }),
        b
      )
    ).toBe('confirm_next_unconfirmed');

    expect(
      resolveShortcutAction(
        makeKeyEvent({ key: 'Enter', ctrlKey: true, shiftKey: true }),
        b
      )
    ).toBe('confirm_without_tm');

    expect(
      resolveShortcutAction(
        makeKeyEvent({ key: 'S', ctrlKey: true, shiftKey: true }),
        b
      )
    ).toBe('copy_source_to_target');

    expect(
      resolveShortcutAction(makeKeyEvent({ key: 'k', ctrlKey: true }), b)
    ).toBe('concordance');

    expect(
      resolveShortcutAction(makeKeyEvent({ key: 'e', ctrlKey: true }), b)
    ).toBe('quick_add_term');

    expect(resolveShortcutAction(makeKeyEvent({ key: 'F8' }), b)).toBe(
      'insert_next_tag'
    );

    expect(
      resolveShortcutAction(
        makeKeyEvent({ key: 'L', ctrlKey: true, shiftKey: true }),
        b
      )
    ).toBe('toggle_lock');

    expect(
      resolveShortcutAction(makeKeyEvent({ key: 'g', ctrlKey: true }), b)
    ).toBe('go_to_segment');
  });

  it('never intercepts Turkish Q AltGr character input', () => {
    const altGrAt = makeKeyEvent({
      key: '@',
      code: 'KeyQ',
      ctrlKey: true,
      altKey: true,
      getModifierState: (mod) => mod === 'AltGraph',
    });

    expect(keyboardEventToCombo(altGrAt)).toBeNull();
  });

  it('detects conflicts when custom overrides collide', () => {
    const config: ShortcutConfig = {
      profileId: 'trados',
      overrides: {
        insert_next_tag: 'F8', // collides with trados run_qa (F8)
      },
    };
    const effective = getEffectiveBindings(config);
    const conflicts = detectShortcutConflicts(effective);

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].combo).toBe('F8');
    expect(conflicts[0].actions).toEqual(
      expect.arrayContaining(['insert_next_tag', 'run_qa'])
    );
    expect(getConflictsForAction(effective, 'insert_next_tag')).toEqual([
      'run_qa',
    ]);
  });
});

describe('shortcutProfiles JSON export / import', () => {
  it('round-trips a customized profile cleanly via JSON', () => {
    const original: ShortcutConfig = {
      profileId: 'memoq',
      overrides: {
        go_to_segment: 'Ctrl+Shift+G',
        toggle_sidebar: 'Alt+B',
        // Redundant override identical to memoq preset should be pruned
        concordance: 'Ctrl+K',
      },
    };

    const json = exportShortcutConfigJson(original);
    const imported = importShortcutConfigJson(json);

    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.config.profileId).toBe('memoq');
      expect(imported.config.overrides).toEqual({
        go_to_segment: 'Ctrl+Shift+G',
        toggle_sidebar: 'Alt+B',
      });
      expect(imported.conflicts).toEqual([]);
    }
  });

  it('rejects malformed, empty, or schema-invalid JSON gracefully', () => {
    const badInputs = [
      '',
      '   ',
      '{not valid json',
      '[]',
      '"plain string"',
      JSON.stringify({ schema: 'other-tool-v9', profileId: 'hermes' }),
      JSON.stringify({ schema: 'hermes-shortcuts-v1', profileId: 'unknown' }),
      JSON.stringify({
        schema: 'hermes-shortcuts-v1',
        profileId: 'trados',
        overrides: ['bad-array'],
      }),
      JSON.stringify({
        schema: 'hermes-shortcuts-v1',
        profileId: 'trados',
        overrides: { nonexistent_action: 'Ctrl+Q' },
      }),
      JSON.stringify({
        schema: 'hermes-shortcuts-v1',
        profileId: 'trados',
        overrides: { run_qa: 'Ctrl' }, // modifier-only combo is invalid
      }),
      JSON.stringify({
        schema: 'hermes-shortcuts-v1',
        profileId: 'trados',
        overrides: { run_qa: 123 },
      }),
    ];

    for (const raw of badInputs) {
      const res = importShortcutConfigJson(raw);
      expect(res.ok, `Expected failure for input: ${raw}`).toBe(false);
      if (!res.ok) {
        expect(res.error.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('findNextMissingTag (insert_next_tag helper)', () => {
  it('returns missing XLIFF, DOCX, and placeholder tags in source order', () => {
    const src = 'Click <g id="1">Save</g> to keep {0} items<x id="2"/>';

    expect(findNextMissingTag(src, '')).toBe('<g id="1">');
    expect(findNextMissingTag(src, 'Tıklayın <g id="1">Kaydet')).toBe('</g>');
    expect(findNextMissingTag(src, 'Tıklayın <g id="1">Kaydet</g>')).toBe(
      '{0}'
    );
    expect(
      findNextMissingTag(src, 'Tıklayın <g id="1">Kaydet</g> {0} öğe')
    ).toBe('<x id="2"/>');
    expect(
      findNextMissingTag(
        src,
        'Tıklayın <g id="1">Kaydet</g> {0} öğe<x id="2"/>'
      )
    ).toBeNull();
  });

  it('tracks duplicate tag occurrences accurately', () => {
    const src = 'Move %s to %s in [1]folder[/1]';
    expect(findNextMissingTag(src, 'Taşı %s')).toBe('%s');
    expect(findNextMissingTag(src, 'Taşı %s buraya %s')).toBe('[1]');
    expect(findNextMissingTag(src, 'Taşı %s buraya %s [1]klasör')).toBe('[/1]');
    expect(findNextMissingTag(src, 'Taşı %s buraya %s [1]klasör[/1]')).toBeNull();
  });
});
