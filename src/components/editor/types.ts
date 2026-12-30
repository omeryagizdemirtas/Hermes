import type { TermList } from '../../hooks/useGlossary';
import type {
  AiToneProfile,
  ErrorSpanAnnotation,
  GlossaryTerm,
  LanguageCode,
  PendingAiSuggestion,
  Project,
  ProjectFile,
  QaEditorSettings,
  QaIssue,
  Segment,
  RevisionBaseline,
  SegmentationMode,
  WorkMode,
} from '../../types/qa';
import type { FileSummary } from '../../utils/projectFiles';
import type { CompiledAutoSuggestGlossary } from '../../utils/autoSuggest';
import type { TmPhrase } from '../../utils/predictiveTyping';
import type { ShortcutBindings } from '../../utils/shortcutProfiles';
import type { CompiledGlossaryHighlighter } from '../HighlightedSourceText';
import type { TargetEditorHandle } from './AtomicTargetEditor';

export type SegmentFilter =
  | 'all'
  | 'unconfirmed'
  | 'empty'
  | 'qa_errors'
  | 'ai_translated'
  | 'locked'
  | 'commented'
  | 'changed'
  | 'unreviewed';

export type ClearAction = 'targets' | 'reset';

export type RightPanelTab = 'context' | 'qa';

export interface BatchProgress {
  current: number;
  total: number;
}

export interface SegmentIssueCounts {
  critical: number;
  warning: number;
  suggestion: number;
}

export interface FilterCounts {
  all: number;
  unconfirmed: number;
  empty: number;
  emptyUnlocked: number;
  qa_errors: number;
  ai_translated: number;
  locked: number;
  commented: number;
  changed: number;
  unreviewed: number;
}

export interface FlatMatch {
  segmentId: string;
  field: 'source' | 'target';
  start: number;
  end: number;
}

export interface SideBySideEditorProps {
  isPreviewOpen: boolean;
  onTogglePreview: () => void;
  /** Predictive typing phrases for the active segment. */
  tmPhrases?: { segmentId: string; phrases: readonly TmPhrase[] } | null;
  // ISO 17100 work mode & revision state
  workMode: WorkMode;
  onWorkModeChange: (mode: WorkMode) => void;
  segmentImageIds?: Record<string, string[]>;
  revisionBaselines?: Record<string, RevisionBaseline>;
  reviewedSegmentIds?: Record<string, boolean>;
  onAcceptChanges: (segmentIds: string[]) => void;
  onRejectChanges: (segmentIds: string[]) => void;
  /** A sentence edited in Son Okuma was left. */
  onCommitProofread: (segmentId: string) => void;
  segmentationMode: SegmentationMode;
  /** The files of the project; empty for pasted text. */
  files: ProjectFile[];
  /** Set when the project has several files. */
  fileSummaries?: FileSummary[];
  activeFileId: string | null;
  onSelectFile: (fileId: string | null) => void;
  onAddFiles: () => void;
  qaEditorSettings?: QaEditorSettings;
  shortcutBindings: ShortcutBindings;
  showInvisibles: boolean;
  onToggleShowInvisibles: () => void;
  compactTags: boolean;
  onToggleCompactTags: () => void;
  defaultMaxChars?: number;
  onSetProjectDefaultMaxChars: (maxChars: number | undefined) => void;
  onSetSegmentMaxChars: (segmentId: string, maxChars: number | undefined) => void;
  toneProfile: AiToneProfile;
  onToneProfileChange: (tone: AiToneProfile) => void;
  pendingSuggestions?: Record<string, PendingAiSuggestion>;
  onAcceptPendingSuggestion?: (segmentId: string) => void;
  onDismissPendingSuggestion?: (segmentId: string) => void;
  // v1.5.0 Faz 3B — Error Span Annotation Mode
  annotationMode?: boolean;
  onToggleAnnotationMode?: () => void;
  errorSpans?: ErrorSpanAnnotation[];
  onAddErrorSpan?: (span: ErrorSpanAnnotation) => void;
  onDeleteErrorSpan?: (spanId: string) => void;
  sourceLang?: LanguageCode;
  targetLang?: LanguageCode;
  targetLangIso?: string;
  /** What is shown: the selected file, or everything. */
  segments: Segment[];
  allSegments: Segment[];
  /** Goes to a segment, showing its file when it is hidden. */
  onFocusSegment: (segmentId: string) => void;
  glossaryTerms: GlossaryTerm[];
  confirmedSegmentIds: Record<string, boolean>;
  aiTranslatedSegmentIds: Record<string, boolean>;
  propagatedSegmentIds?: Project['propagatedSegmentIds'];
  translatingSegmentId: string | null;
  batchProgress: BatchProgress | null;
  onPreTranslateSegment: (segmentId: string) => void;
  onPreTranslateEmptySegments: () => void;
  onCancelBatchPreTranslate: () => void;
  onToggleConfirmSegment: (segmentId: string) => void;
  onConfirmSegment: (segmentId: string, onConfirmed?: () => void) => void;
  onConfirmSegmentWithoutTm: (segmentId: string) => void;
  termLists: TermList[];
  onAddGlossaryTerm: (term: Omit<GlossaryTerm, 'id'>, listId: string) => void;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onBulkUpdateTargets: (updates: Record<string, string>) => void;
  onToggleLockSegment: (segmentId: string) => void;
  onSetSegmentComment: (segmentId: string, comment: string) => void;
  onSplitSegment: (
    segmentId: string,
    sourceSplitPos: number,
    targetSplitPos?: number
  ) => void;
  onMergeSegmentWithNext: (segmentId: string) => void;
  onClearTargets: () => void;
  onResetProject: () => void;
  issues: QaIssue[];
  hasRunQa?: boolean;
  highlightedSegmentId: string | null;
  highlightToken: number;
  isRightPanelCollapsed?: boolean;
  onToggleRightPanel?: () => void;
  rightPanelBadgeCount?: number;
  layoutEpoch?: number;
  onSelectSegment: (segmentId: string) => void;
  onLoadSample: () => void;
  onTriggerFileImport: () => void;
  onOpenImportView: () => void;
  onNotify: (msg: string) => void;
}

export interface SegmentRowProps {
  segment: Segment;
  visibleIdx: number;
  compiledGlossary: CompiledGlossaryHighlighter | null;
  autoSuggestGlossary: CompiledAutoSuggestGlossary | null;
  autoSuggestEnabled: boolean;
  /** How many screenshots the segment has. */
  imageCount: number;
  predictiveTypingEnabled: boolean;
  /** Only set on the row the phrases were looked up for. */
  tmPhrases?: readonly TmPhrase[];
  spellCheckEnabled: boolean;
  showInvisibles: boolean;
  compactTags: boolean;
  defaultMaxChars?: number;
  sourceLangIso: string;
  targetLangIso: string;
  shortcutBindings: ShortcutBindings;
  issueCounts?: SegmentIssueCounts;
  hasRunQa: boolean;
  layoutEpoch: number;
  isHighlighted: boolean;
  isEditingActive: boolean;
  initialClickCoords?: { x: number; y: number } | null;
  initialSelection?: { start: number; end: number } | null;
  isConfirmed: boolean;
  isAiDraft: boolean;
  /** Filled from a repeated segment and not reviewed yet. */
  isPropagated: boolean;
  /** Revizyon: show tracked changes and the reviser's approval. */
  isRevision: boolean;
  baseline?: string;
  isReviewed: boolean;
  onAcceptChanges: (segmentIds: string[]) => void;
  onRejectChanges: (segmentIds: string[]) => void;
  pendingSuggestion?: PendingAiSuggestion | null;
  onAcceptPendingSuggestion?: (segmentId: string) => void;
  onDismissPendingSuggestion?: (segmentId: string) => void;
  annotationMode?: boolean;
  segmentErrorSpans?: ErrorSpanAnnotation[];
  onAddErrorSpan?: (span: ErrorSpanAnnotation) => void;
  onDeleteErrorSpan?: (spanId: string) => void;
  isTranslatingThis: boolean;
  isBatchRunning: boolean;
  hasSearchMatch: boolean;
  isSubtitleMode: boolean;
  maxSubtitleCps: number;
  maxSubtitleLineLength: number;
  canSplit: boolean;
  splitDisabledReason?: string;
  canMergeNext: boolean;
  mergeDisabledReason?: string;
  onSelectSegment: (segmentId: string) => void;
  onActivateEdit: (
    segmentId: string,
    clickCoords?: { x: number; y: number }
  ) => void;
  onSegmentTargetChange: (segmentId: string, newTarget: string) => void;
  onToggleConfirmSegment: (segmentId: string) => void;
  onPreTranslateSegment: (segmentId: string) => void;
  onToggleLockSegment: (segmentId: string) => void;
  onSetSegmentComment: (segmentId: string, comment: string) => void;
  onSetSegmentMaxChars: (segmentId: string, maxChars: number | undefined) => void;
  onOpenSplitModal: (segmentId: string) => void;
  onMergeWithNext: (segmentId: string) => void;
  onInsertTerm: (segmentId: string, targetTerm: string) => void;
  onInsertTag: (segmentId: string, tag: string) => void;
  onKeyDown: (
    event: KeyboardEvent,
    segmentId: string,
    visibleIdx: number
  ) => boolean;
  onRecordCursor: (segmentId: string, start: number, end: number) => void;
  registerRowRef: (segmentId: string, el: HTMLDivElement | null) => void;
  registerEditorHandle: (
    segmentId: string,
    handle: TargetEditorHandle | null
  ) => void;
}
