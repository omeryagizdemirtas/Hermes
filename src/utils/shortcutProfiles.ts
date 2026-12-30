export type ShortcutProfileId = 'hermes' | 'trados' | 'memoq';

export type ShortcutCategory =
  | 'segment'
  | 'tm_glossary'
  | 'navigation'
  | 'workspace';

export type ShortcutActionId =
  | 'confirm_next_unconfirmed'
  | 'confirm_next'
  | 'confirm_without_tm'
  | 'copy_source_to_target'
  | 'insert_next_tag'
  | 'toggle_lock'
  | 'split_segment'
  | 'merge_segment'
  | 'ai_translate'
  | 'peek_source'
  | 'auto_suggest'
  | 'concordance'
  | 'web_lookup'
  | 'quick_add_term'
  | 'insert_tm_1'
  | 'insert_tm_2'
  | 'insert_tm_3'
  | 'insert_tm_4'
  | 'insert_tm_5'
  | 'insert_tm_6'
  | 'insert_tm_7'
  | 'insert_tm_8'
  | 'insert_tm_9'
  | 'go_to_segment'
  | 'find'
  | 'find_replace'
  | 'run_qa'
  | 'toggle_sidebar'
  | 'toggle_guide';

export type ShortcutBindings = Record<ShortcutActionId, string>;

export type ShortcutOverrides = Partial<Record<ShortcutActionId, string>>;

export interface ShortcutConfig {
  profileId: ShortcutProfileId;
  overrides: ShortcutOverrides;
}

export interface ShortcutActionMeta {
  id: ShortcutActionId;
  label: string;
  description: string;
  category: ShortcutCategory;
  scope: string;
}

export interface ShortcutProfileMeta {
  id: ShortcutProfileId;
  name: string;
  shortName: string;
  description: string;
}

export interface ShortcutConflict {
  combo: string;
  actions: ShortcutActionId[];
}

export interface ShortcutExportPayload {
  schema: 'hermes-shortcuts-v1';
  version: 1;
  profileId: ShortcutProfileId;
  overrides: ShortcutOverrides;
  effectiveBindings: ShortcutBindings;
}

export type ShortcutImportResult =
  | {
      ok: true;
      config: ShortcutConfig;
      conflicts: ShortcutConflict[];
    }
  | {
      ok: false;
      error: string;
    };

export interface KeyboardEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  getModifierState?: (keyArg: string) => boolean;
}

export const SHORTCUT_CONFIG_STORAGE_KEY = 'hermes_shortcut_config_v1';

export const SHORTCUT_CATEGORY_LABELS: Record<ShortcutCategory, string> = {
  segment: 'Segment & Onaylama',
  tm_glossary: 'Çeviri Belleği (TM) & Sözlükçe',
  navigation: 'Gezinme & Arama',
  workspace: 'Kalite Kontrol & Çalışma Alanı',
};

export const SHORTCUT_PROFILES: ShortcutProfileMeta[] = [
  {
    id: 'hermes',
    name: 'Hermes (Varsayılan)',
    shortName: 'Hermes',
    description:
      'Hermes’in alışılmış Türkçe Q klavye dostu kısayolları ve çekirdek çevirmen aksiyonları.',
  },
  {
    id: 'trados',
    name: 'Trados Studio',
    shortName: 'Trados Studio',
    description:
      'SDL / RWS Trados Studio alışkanlıkları: F8 QA, Ctrl+Insert kopyala, Ctrl+, etiket, Ctrl+Shift+F2 terim.',
  },
  {
    id: 'memoq',
    name: 'memoQ',
    shortName: 'memoQ',
    description:
      'memoQ iş akışı: Ctrl+Shift+Enter TM’siz onayla, Ctrl+Shift+S kopyala, Ctrl+K Concordance, Ctrl+E terim, F8 etiket.',
  },
];

export const SHORTCUT_ACTIONS: ShortcutActionMeta[] = [
  {
    id: 'confirm_next_unconfirmed',
    label: 'Onayla ve sonraki onaysıza geç',
    description:
      'Aktif segmenti onaylar, TM’ye kaydeder ve kilitli/onaylı olanları atlayarak sıradaki onaysız segmente odaklanır.',
    category: 'segment',
    scope: 'Editör',
  },
  {
    id: 'confirm_next',
    label: 'Onayla ve hemen sonrakine geç',
    description:
      'Revizyon akışı için onaylı segmentleri atlamadan hemen bir sonraki segmente geçer.',
    category: 'segment',
    scope: 'Editör',
  },
  {
    id: 'confirm_without_tm',
    label: 'TM’ye yazmadan onayla',
    description:
      'İstisnai çevirilerin TM veritabanını kirletmemesi için segmenti TM’ye eklemeden onaylar ve sonraki onaysıza geçer.',
    category: 'segment',
    scope: 'Editör',
  },
  {
    id: 'copy_source_to_target',
    label: 'Kaynağı hedefe kopyala',
    description:
      'Aktif segmentin kaynak metnini hedef kutusuna kopyalar (kilitli segmentte çalışmaz).',
    category: 'segment',
    scope: 'Editör',
  },
  {
    id: 'insert_next_tag',
    label: 'Sıradaki etiketi yerleştir',
    description:
      'Kaynakta olup hedefte henüz bulunmayan ilk satır içi etiketi (<g>, {0}, %s, [1] vb.) imleç konumuna ekler.',
    category: 'segment',
    scope: 'Editör',
  },
  {
    id: 'toggle_lock',
    label: 'Segmenti kilitle / kilidi aç',
    description:
      'Salt-okunur koruma sağlar; toplu işlemlerden ve otomatik yayılmadan hariç tutar.',
    category: 'segment',
    scope: 'Editör',
  },
  {
    id: 'split_segment',
    label: 'Aktif segmenti böl (Split)',
    description:
      'Akıllı imleç konumu ve canlı önizlemeyle bölme penceresini açar.',
    category: 'segment',
    scope: 'Editör',
  },
  {
    id: 'merge_segment',
    label: 'Sonraki segmentle birleştir (Merge)',
    description:
      'Aktif segmenti ardışık sonraki segmentle birleştirir (tek tıkla Geri Al destekli).',
    category: 'segment',
    scope: 'Editör',
  },
  {
    id: 'ai_translate',
    label: 'Aktif segmenti AI ile ön çevir',
    description:
      'Bağlam, sözlükçe, TM ve yorumla birlikte seçili AI sağlayıcısından taslak çeviri üretir.',
    category: 'segment',
    scope: 'Editör',
  },
  {
    id: 'peek_source',
    label: 'Kaynağı göster / gizle (Son Okuma)',
    description:
      'Son Okuma modunda düzenlenen cümlenin kaynak metnini altında gösterir.',
    category: 'segment',
    scope: 'Son Okuma',
  },
  {
    id: 'auto_suggest',
    label: 'AutoSuggest önerilerini aç',
    description:
      'Sözlükçe, etiket ve yer tutucu önerilerini imleç altında manuel olarak listeler.',
    category: 'segment',
    scope: 'Editör (Hedef)',
  },
  {
    id: 'concordance',
    label: 'TM Concordance (bağlam) araması',
    description:
      'Seçili metni yerel Çeviri Belleğinde (FTS5 + Türkçe İ/ı duyarlı) arar ve sağ panelde açar.',
    category: 'tm_glossary',
    scope: 'Genel',
  },
  {
    id: 'web_lookup',
    label: 'Web sözlüklerinde ara',
    description:
      'Seçili metni, seçim yoksa imleçteki kelimeyi Tureng, TDK gibi kaynaklarda arar. NDA modunda kapalıdır.',
    category: 'tm_glossary',
    scope: 'Genel',
  },
  {
    id: 'quick_add_term',
    label: 'Hızlı terim ekle',
    description:
      'Seçili metinle ön doldurulmuş hızlı terim penceresini açar; Enter ile kaydedip aktif segmente döner.',
    category: 'tm_glossary',
    scope: 'Editör',
  },
  {
    id: 'insert_tm_1',
    label: 'TM önerisi #1 ekle',
    description: 'Sağ paneldeki 1. Fuzzy TM eşleşmesini aktif hedefe yerleştirir.',
    category: 'tm_glossary',
    scope: 'Editör',
  },
  {
    id: 'insert_tm_2',
    label: 'TM önerisi #2 ekle',
    description: 'Sağ paneldeki 2. Fuzzy TM eşleşmesini aktif hedefe yerleştirir.',
    category: 'tm_glossary',
    scope: 'Editör',
  },
  {
    id: 'insert_tm_3',
    label: 'TM önerisi #3 ekle',
    description: 'Sağ paneldeki 3. Fuzzy TM eşleşmesini aktif hedefe yerleştirir.',
    category: 'tm_glossary',
    scope: 'Editör',
  },
  {
    id: 'insert_tm_4',
    label: 'TM önerisi #4 ekle',
    description: 'Sağ paneldeki 4. Fuzzy TM eşleşmesini aktif hedefe yerleştirir.',
    category: 'tm_glossary',
    scope: 'Editör',
  },
  {
    id: 'insert_tm_5',
    label: 'TM önerisi #5 ekle',
    description: 'Sağ paneldeki 5. Fuzzy TM eşleşmesini aktif hedefe yerleştirir.',
    category: 'tm_glossary',
    scope: 'Editör',
  },
  {
    id: 'insert_tm_6',
    label: 'TM önerisi #6 ekle',
    description: 'Sağ paneldeki 6. Fuzzy TM eşleşmesini aktif hedefe yerleştirir.',
    category: 'tm_glossary',
    scope: 'Editör',
  },
  {
    id: 'insert_tm_7',
    label: 'TM önerisi #7 ekle',
    description: 'Sağ paneldeki 7. Fuzzy TM eşleşmesini aktif hedefe yerleştirir.',
    category: 'tm_glossary',
    scope: 'Editör',
  },
  {
    id: 'insert_tm_8',
    label: 'TM önerisi #8 ekle',
    description: 'Sağ paneldeki 8. Fuzzy TM eşleşmesini aktif hedefe yerleştirir.',
    category: 'tm_glossary',
    scope: 'Editör',
  },
  {
    id: 'insert_tm_9',
    label: 'TM önerisi #9 ekle',
    description: 'Sağ paneldeki 9. Fuzzy TM eşleşmesini aktif hedefe yerleştirir.',
    category: 'tm_glossary',
    scope: 'Editör',
  },
  {
    id: 'go_to_segment',
    label: 'Segmente git (Satır #)',
    description:
      'Satır numarası girerek ilgili segmente anında atlar ve hedef kutusuna odaklanır.',
    category: 'navigation',
    scope: 'Editör',
  },
  {
    id: 'find',
    label: 'Segmentlerde Bul',
    description: 'Kaynak, hedef veya her ikisinde metin arama çubuğunu açar.',
    category: 'navigation',
    scope: 'Editör',
  },
  {
    id: 'find_replace',
    label: 'Bul & Değiştir (etiket korumalı)',
    description:
      'Hedef metinde etiketlere ve kilitli segmentlere dokunmadan toplu değiştirme yapar.',
    category: 'navigation',
    scope: 'Editör',
  },
  {
    id: 'run_qa',
    label: 'QA Denetimini çalıştır',
    description:
      'Deterministik (ve açıksa Yapay Zekâ) kalite kontrol denetimini başlatır.',
    category: 'workspace',
    scope: 'Genel',
  },
  {
    id: 'toggle_sidebar',
    label: 'Sol kenar çubuğunu daralt / genişlet',
    description:
      'Gezinme menüsünü simge veya tam metin görünümüne geçirir.',
    category: 'workspace',
    scope: 'Genel',
  },
  {
    id: 'toggle_guide',
    label: 'Rehber & İpuçları sekmesini aç / kapat',
    description:
      'Açık projeyi sıfırlamadan kullanım kılavuzu ve aktif kısayol tablosuna geçer.',
    category: 'workspace',
    scope: 'Genel',
  },
];

const ACTION_ID_SET = new Set<string>(SHORTCUT_ACTIONS.map((a) => a.id));

const ACTION_META_MAP = new Map<ShortcutActionId, ShortcutActionMeta>(
  SHORTCUT_ACTIONS.map((a) => [a.id, a])
);

const PROFILE_META_MAP = new Map<ShortcutProfileId, ShortcutProfileMeta>(
  SHORTCUT_PROFILES.map((p) => [p.id, p])
);

export const TM_INSERT_ACTION_IDS: readonly ShortcutActionId[] = [
  'insert_tm_1',
  'insert_tm_2',
  'insert_tm_3',
  'insert_tm_4',
  'insert_tm_5',
  'insert_tm_6',
  'insert_tm_7',
  'insert_tm_8',
  'insert_tm_9',
] as const;

export const SHORTCUT_PRESETS: Record<ShortcutProfileId, ShortcutBindings> = {
  hermes: {
    confirm_next_unconfirmed: 'Ctrl+Enter',
    confirm_next: 'Ctrl+Alt+Enter',
    confirm_without_tm: 'Alt+Enter',
    copy_source_to_target: 'Ctrl+Insert',
    insert_next_tag: 'Ctrl+,',
    toggle_lock: 'Ctrl+L',
    split_segment: 'Alt+Shift+S',
    merge_segment: 'Alt+Shift+M',
    ai_translate: 'Alt+T',
    peek_source: 'Alt+K',
    auto_suggest: 'Ctrl+Space',
    concordance: 'F3',
    web_lookup: 'Ctrl+F3',
    quick_add_term: 'Ctrl+E',
    insert_tm_1: 'Ctrl+1',
    insert_tm_2: 'Ctrl+2',
    insert_tm_3: 'Ctrl+3',
    insert_tm_4: 'Ctrl+4',
    insert_tm_5: 'Ctrl+5',
    insert_tm_6: 'Ctrl+6',
    insert_tm_7: 'Ctrl+7',
    insert_tm_8: 'Ctrl+8',
    insert_tm_9: 'Ctrl+9',
    go_to_segment: 'Ctrl+G',
    find: 'Ctrl+F',
    find_replace: 'Ctrl+H',
    run_qa: 'Ctrl+Shift+Enter',
    toggle_sidebar: 'Ctrl+B',
    toggle_guide: 'F1',
  },
  trados: {
    confirm_next_unconfirmed: 'Ctrl+Enter',
    confirm_next: 'Ctrl+Alt+Enter',
    confirm_without_tm: 'Ctrl+Shift+Enter',
    copy_source_to_target: 'Ctrl+Insert',
    insert_next_tag: 'Ctrl+,',
    toggle_lock: 'Ctrl+L',
    split_segment: 'Alt+Shift+S',
    merge_segment: 'Alt+Shift+M',
    ai_translate: 'Alt+T',
    peek_source: 'Alt+K',
    auto_suggest: 'Ctrl+Space',
    concordance: 'F3',
    web_lookup: 'Ctrl+F3',
    quick_add_term: 'Ctrl+Shift+F2',
    insert_tm_1: 'Ctrl+1',
    insert_tm_2: 'Ctrl+2',
    insert_tm_3: 'Ctrl+3',
    insert_tm_4: 'Ctrl+4',
    insert_tm_5: 'Ctrl+5',
    insert_tm_6: 'Ctrl+6',
    insert_tm_7: 'Ctrl+7',
    insert_tm_8: 'Ctrl+8',
    insert_tm_9: 'Ctrl+9',
    go_to_segment: 'Ctrl+G',
    find: 'Ctrl+F',
    find_replace: 'Ctrl+H',
    run_qa: 'F8',
    toggle_sidebar: 'Ctrl+B',
    toggle_guide: 'F1',
  },
  memoq: {
    confirm_next_unconfirmed: 'Ctrl+Enter',
    confirm_next: 'Ctrl+Alt+Enter',
    confirm_without_tm: 'Ctrl+Shift+Enter',
    copy_source_to_target: 'Ctrl+Shift+S',
    insert_next_tag: 'F8',
    toggle_lock: 'Ctrl+Shift+L',
    split_segment: 'Alt+Shift+S',
    merge_segment: 'Alt+Shift+M',
    ai_translate: 'Alt+T',
    peek_source: 'Alt+K',
    auto_suggest: 'Ctrl+Space',
    concordance: 'Ctrl+K',
    web_lookup: 'Ctrl+F3',
    quick_add_term: 'Ctrl+E',
    insert_tm_1: 'Ctrl+1',
    insert_tm_2: 'Ctrl+2',
    insert_tm_3: 'Ctrl+3',
    insert_tm_4: 'Ctrl+4',
    insert_tm_5: 'Ctrl+5',
    insert_tm_6: 'Ctrl+6',
    insert_tm_7: 'Ctrl+7',
    insert_tm_8: 'Ctrl+8',
    insert_tm_9: 'Ctrl+9',
    go_to_segment: 'Ctrl+G',
    find: 'Ctrl+F',
    find_replace: 'Ctrl+H',
    run_qa: 'F9',
    toggle_sidebar: 'Ctrl+B',
    toggle_guide: 'F1',
  },
};

export const DEFAULT_SHORTCUT_CONFIG: ShortcutConfig = {
  profileId: 'hermes',
  overrides: {},
};

const MODIFIER_TOKENS = new Set([
  'ctrl',
  'control',
  'cmd',
  'command',
  'meta',
  'alt',
  'option',
  'shift',
]);

const CANONICAL_NAMED_KEYS: Record<string, string> = {
  enter: 'Enter',
  return: 'Enter',
  space: 'Space',
  spacebar: 'Space',
  ' ': 'Space',
  insert: 'Insert',
  ins: 'Insert',
  escape: 'Escape',
  esc: 'Escape',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  comma: ',',
  period: '.',
  slash: '/',
  semicolon: ';',
  minus: '-',
  equal: '=',
  bracketleft: '[',
  bracketright: ']',
};

const ALLOWED_PUNCTUATION_KEYS = new Set([',', '.', '/', ';', '-', '=', '[', ']']);

export function isShortcutProfileId(val: unknown): val is ShortcutProfileId {
  return val === 'hermes' || val === 'trados' || val === 'memoq';
}

export function isShortcutActionId(val: unknown): val is ShortcutActionId {
  return typeof val === 'string' && ACTION_ID_SET.has(val);
}

export function getShortcutProfileMeta(
  profileId: ShortcutProfileId
): ShortcutProfileMeta {
  return PROFILE_META_MAP.get(profileId) ?? SHORTCUT_PROFILES[0];
}

export function getShortcutActionMeta(
  actionId: ShortcutActionId
): ShortcutActionMeta {
  const found = ACTION_META_MAP.get(actionId);
  if (!found) {
    throw new Error(`Unknown shortcut action: ${actionId}`);
  }
  return found;
}

function normalizePrimaryKey(rawKey: string): string | null {
  const trimmed = rawKey.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (MODIFIER_TOKENS.has(lower) || lower === 'altgraph') return null;

  if (CANONICAL_NAMED_KEYS[lower]) {
    return CANONICAL_NAMED_KEYS[lower];
  }

  if (/^f([1-9]|1[0-2])$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  if (/^[a-z]$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  if (/^[0-9]$/.test(trimmed)) {
    return trimmed;
  }

  if (ALLOWED_PUNCTUATION_KEYS.has(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Normalizes a shortcut combo string into canonical form, e.g.:
 * `"ctrl + shift + f2"` -> `"Ctrl+Shift+F2"`, `"cmd+comma"` -> `"Ctrl+,"`.
 * Returns `""` for empty strings or invalid modifier-only values.
 */
export function normalizeCombo(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) return '';

  let hasCtrl = false;
  let hasAlt = false;
  let hasShift = false;
  let primaryKey: string | null = null;

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || lower === 'cmd' || lower === 'command' || lower === 'meta') {
      hasCtrl = true;
    } else if (lower === 'alt' || lower === 'option') {
      hasAlt = true;
    } else if (lower === 'shift') {
      hasShift = true;
    } else {
      const normalized = normalizePrimaryKey(part);
      if (!normalized || primaryKey !== null) {
        return '';
      }
      primaryKey = normalized;
    }
  }

  if (!primaryKey) return '';

  const out: string[] = [];
  if (hasCtrl) out.push('Ctrl');
  if (hasAlt) out.push('Alt');
  if (hasShift) out.push('Shift');
  out.push(primaryKey);
  return out.join('+');
}

export function isValidCombo(raw: string): boolean {
  return normalizeCombo(raw).length > 0;
}

export function formatComboKeys(combo: string): string[] {
  const normalized = normalizeCombo(combo);
  if (!normalized) return [];
  return normalized.split('+');
}

function extractPrimaryKeyFromEvent(e: KeyboardEventLike): string | null {
  const key = e.key ?? '';
  const code = e.code ?? '';

  if (
    key === 'Control' ||
    key === 'Shift' ||
    key === 'Alt' ||
    key === 'Meta' ||
    key === 'AltGraph' ||
    key === 'Dead' ||
    key === 'Process'
  ) {
    return null;
  }

  // Space
  if (code === 'Space' || key === ' ') return 'Space';

  // Direct punctuation check first (handles Turkish Q comma key accurately)
  if (ALLOWED_PUNCTUATION_KEYS.has(key)) return key;

  // Function keys F1..F12
  if (/^F([1-9]|1[0-2])$/i.test(key)) return key.toUpperCase();
  if (/^F([1-9]|1[0-2])$/i.test(code)) return code.toUpperCase();

  // Named navigation / editing keys
  const named = CANONICAL_NAMED_KEYS[key.toLowerCase()];
  if (named) return named;

  // ASCII letters
  if (/^[a-zA-Z]$/.test(key)) return key.toUpperCase();

  // Digits (check key first, then physical Digit0..Digit9 code for Shift combos)
  if (/^[0-9]$/.test(key)) return key;
  const digitCodeMatch = /^Digit([0-9])$/.exec(code);
  if (digitCodeMatch) return digitCodeMatch[1];

  // Physical letter key fallback (e.g., Alt+T on macOS or Turkish İ/ı with Ctrl)
  const letterCodeMatch = /^Key([A-Z])$/.exec(code);
  if (letterCodeMatch) return letterCodeMatch[1];

  // Physical punctuation fallback
  if (code === 'Comma') return ',';
  if (code === 'Period') return '.';
  if (code === 'Slash') return '/';
  if (code === 'Semicolon') return ';';
  if (code === 'Minus') return '-';
  if (code === 'Equal') return '=';
  if (code === 'BracketLeft') return '[';
  if (code === 'BracketRight') return ']';

  return null;
}

/**
 * Converts a browser KeyboardEvent into a canonical shortcut combo string.
 * Returns `null` for bare modifier presses or Turkish Q `AltGraph` character typing.
 */
export function keyboardEventToCombo(e: KeyboardEventLike): string | null {
  // Never intercept Turkish Q / international AltGr printable character entry
  if (e.getModifierState?.('AltGraph')) {
    return null;
  }

  const primaryKey = extractPrimaryKeyFromEvent(e);
  if (!primaryKey) return null;

  const out: string[] = [];
  if (e.ctrlKey || e.metaKey) out.push('Ctrl');
  if (e.altKey) out.push('Alt');
  if (e.shiftKey) out.push('Shift');
  out.push(primaryKey);
  return out.join('+');
}

export function matchesShortcut(
  e: KeyboardEventLike,
  combo: string
): boolean {
  const normalizedTarget = normalizeCombo(combo);
  if (!normalizedTarget) return false;
  const eventCombo = keyboardEventToCombo(e);
  return eventCombo !== null && eventCombo === normalizedTarget;
}

export function getEffectiveBindings(config: ShortcutConfig): ShortcutBindings {
  const preset = SHORTCUT_PRESETS[config.profileId] ?? SHORTCUT_PRESETS.hermes;
  const effective: ShortcutBindings = { ...preset };

  for (const action of SHORTCUT_ACTIONS) {
    const override = config.overrides[action.id];
    if (override !== undefined) {
      effective[action.id] = override === '' ? '' : normalizeCombo(override);
    }
  }

  return effective;
}

export function resolveShortcutAction(
  e: KeyboardEventLike,
  bindings: ShortcutBindings,
  allowedActions?: readonly ShortcutActionId[]
): ShortcutActionId | null {
  const eventCombo = keyboardEventToCombo(e);
  if (!eventCombo) return null;

  const candidates = allowedActions ?? SHORTCUT_ACTIONS.map((a) => a.id);
  for (const actionId of candidates) {
    const bound = bindings[actionId];
    if (bound && normalizeCombo(bound) === eventCombo) {
      return actionId;
    }
  }
  return null;
}

export function detectShortcutConflicts(
  bindings: ShortcutBindings
): ShortcutConflict[] {
  const byCombo = new Map<string, ShortcutActionId[]>();
  for (const action of SHORTCUT_ACTIONS) {
    const normalized = normalizeCombo(bindings[action.id] ?? '');
    if (!normalized) continue;
    const list = byCombo.get(normalized) ?? [];
    list.push(action.id);
    byCombo.set(normalized, list);
  }

  const conflicts: ShortcutConflict[] = [];
  for (const [combo, actions] of byCombo.entries()) {
    if (actions.length > 1) {
      conflicts.push({ combo, actions });
    }
  }
  return conflicts;
}

export function getConflictsForAction(
  bindings: ShortcutBindings,
  actionId: ShortcutActionId
): ShortcutActionId[] {
  const target = normalizeCombo(bindings[actionId] ?? '');
  if (!target) return [];
  return SHORTCUT_ACTIONS.filter(
    (a) => a.id !== actionId && normalizeCombo(bindings[a.id] ?? '') === target
  ).map((a) => a.id);
}

/**
 * Strips overrides that merely duplicate the active profile's default binding.
 */
export function pruneRedundantOverrides(
  profileId: ShortcutProfileId,
  overrides: ShortcutOverrides
): ShortcutOverrides {
  const preset = SHORTCUT_PRESETS[profileId];
  const cleaned: ShortcutOverrides = {};
  for (const action of SHORTCUT_ACTIONS) {
    const raw = overrides[action.id];
    if (raw === undefined) continue;
    const normalized = raw === '' ? '' : normalizeCombo(raw);
    if (raw !== '' && !normalized) continue;
    if (normalized !== preset[action.id]) {
      cleaned[action.id] = normalized;
    }
  }
  return cleaned;
}

export function exportShortcutConfigJson(config: ShortcutConfig): string {
  const profileId: ShortcutProfileId = isShortcutProfileId(config.profileId)
    ? config.profileId
    : 'hermes';
  const overrides = pruneRedundantOverrides(profileId, config.overrides);
  const payload: ShortcutExportPayload = {
    schema: 'hermes-shortcuts-v1',
    version: 1,
    profileId,
    overrides,
    effectiveBindings: getEffectiveBindings({ profileId, overrides }),
  };
  return JSON.stringify(payload, null, 2);
}

export function importShortcutConfigJson(rawJson: string): ShortcutImportResult {
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    return { ok: false, error: 'İçe aktarılan JSON dosyası boş.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      error: 'Geçersiz JSON biçimi — dosya ayrıştırılamadı.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Kısayol profili geçerli bir JSON nesnesi olmalıdır.',
    };
  }

  const obj = parsed as Record<string, unknown>;

  if (obj.schema !== undefined && obj.schema !== 'hermes-shortcuts-v1') {
    return {
      ok: false,
      error: `Desteklenmeyen kısayol şeması: "${String(obj.schema)}".`,
    };
  }

  if (!isShortcutProfileId(obj.profileId)) {
    return {
      ok: false,
      error:
        'Geçersiz veya eksik profil kimliği ("hermes", "trados" veya "memoq" beklenir).',
    };
  }

  const rawOverrides = obj.overrides;
  if (
    rawOverrides !== undefined &&
    (typeof rawOverrides !== 'object' ||
      rawOverrides === null ||
      Array.isArray(rawOverrides))
  ) {
    return {
      ok: false,
      error: '"overrides" alanı bir anahtar-değer nesnesi olmalıdır.',
    };
  }

  const overrides: ShortcutOverrides = {};
  if (rawOverrides && typeof rawOverrides === 'object') {
    for (const [key, value] of Object.entries(
      rawOverrides as Record<string, unknown>
    )) {
      if (!isShortcutActionId(key)) {
        return {
          ok: false,
          error: `Bilinmeyen kısayol eylemi: "${key}".`,
        };
      }
      if (typeof value !== 'string') {
        return {
          ok: false,
          error: `"${key}" için geçersiz kısayol değeri.`,
        };
      }
      if (value.trim() === '') {
        overrides[key] = '';
      } else {
        const normalized = normalizeCombo(value);
        if (!normalized) {
          return {
            ok: false,
            error: `"${key}" için geçersiz tuş kombinasyonu: "${value}".`,
          };
        }
        overrides[key] = normalized;
      }
    }
  }

  const cleanedOverrides = pruneRedundantOverrides(obj.profileId, overrides);
  const config: ShortcutConfig = {
    profileId: obj.profileId,
    overrides: cleanedOverrides,
  };
  const conflicts = detectShortcutConflicts(getEffectiveBindings(config));

  return { ok: true, config, conflicts };
}

export function loadShortcutConfig(): ShortcutConfig {
  try {
    const raw = localStorage.getItem(SHORTCUT_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_SHORTCUT_CONFIG;
    const res = importShortcutConfigJson(raw);
    if (res.ok) return res.config;
    return DEFAULT_SHORTCUT_CONFIG;
  } catch {
    return DEFAULT_SHORTCUT_CONFIG;
  }
}

export function saveShortcutConfig(config: ShortcutConfig): void {
  try {
    const clean: ShortcutConfig = {
      profileId: isShortcutProfileId(config.profileId)
        ? config.profileId
        : 'hermes',
      overrides: pruneRedundantOverrides(
        isShortcutProfileId(config.profileId) ? config.profileId : 'hermes',
        config.overrides
      ),
    };
    localStorage.setItem(SHORTCUT_CONFIG_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Formats a compact range label for Ctrl+1..Ctrl+9 when consecutive,
 * or lists custom bindings if overridden.
 */
export function formatTmShortcutSummary(bindings: ShortcutBindings): string {
  const allStandard = TM_INSERT_ACTION_IDS.every(
    (id, idx) => normalizeCombo(bindings[id]) === `Ctrl+${idx + 1}`
  );
  if (allStandard) return 'Ctrl+1..9';
  const first3 = TM_INSERT_ACTION_IDS.slice(0, 3)
    .map((id) => bindings[id])
    .filter(Boolean);
  return first3.length > 0 ? first3.join(' / ') : 'Atanmamış';
}
