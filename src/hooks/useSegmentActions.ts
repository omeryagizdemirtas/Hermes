import {
  useCallback,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import type {
  Project,
  QaEditorSettings,
  Segment,
  SegmentStatus,
} from '../types/qa';
import { applySegmentsToProject } from '../utils/projectModel';
import { buildSegments } from '../utils/segmenter';
import type { NotifyFn } from './useAppSettings';
import { useEventCallback } from './useEventCallback';

interface UseSegmentActionsOptions {
  activeProject: Project;
  segments: Segment[];
  qaEditorSettings: QaEditorSettings;
  updateActiveProject: (updater: (proj: Project) => Project) => void;
  setProjects: Dispatch<SetStateAction<Project[]>>;
  dirtyProjectIdsRef: RefObject<Set<string>>;
  showToast: NotifyFn;
}

/** Edits to individual segments: target text, confirmation, lock, comment, limit. */
export function useSegmentActions({
  activeProject,
  segments,
  qaEditorSettings,
  updateActiveProject,
  setProjects,
  dirtyProjectIdsRef,
  showToast,
}: UseSegmentActionsOptions) {
  // Stable identity (useEventCallback) so memoized rows are not invalidated on every keystroke.
  const handleSegmentTargetChange = useEventCallback(
    (segmentId: string, newTarget: string) => {
      const current = segments.find((s) => s.id === segmentId);
      if (!current || current.locked) return;
      // The editor echoes programmatic updates (with LF line ends): not a user edit
      if (newTarget === current.target.replace(/\r\n?/g, '\n')) return;

      const isNowEmpty = newTarget.trim().length === 0;
      const updatedSegments = segments.map((seg) => {
        if (seg.id !== segmentId) return seg;
        // Preserve `machine_draft` until confirmed unless user clears the target completely.
        // Editing a confirmed segment reopens it as a draft.
        const nextStatus: SegmentStatus = isNowEmpty
          ? 'empty'
          : seg.status === 'machine_draft'
            ? 'machine_draft'
            : 'draft';
        return { ...seg, target: newTarget, status: nextStatus };
      });
      updateActiveProject((p) => {
        const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
        if (isNowEmpty) {
          delete nextAiMap[segmentId];
        }
        const nextConfirmed = { ...p.confirmedSegmentIds };
        delete nextConfirmed[segmentId];
        return {
          ...applySegmentsToProject(p, updatedSegments),
          confirmedSegmentIds: nextConfirmed,
          aiTranslatedSegmentIds: nextAiMap,
        };
      });
    }
  );

  const handleBulkUpdateTargets = useEventCallback(
    (updates: Record<string, string>) => {
      const changedIds = new Set<string>();
      const updatedSegments = segments.map((seg): Segment => {
        const target = updates[seg.id];
        if (target === undefined || seg.locked || target === seg.target) {
          return seg;
        }
        changedIds.add(seg.id);
        const status: SegmentStatus =
          target.trim().length === 0
            ? 'empty'
            : seg.status === 'machine_draft'
              ? 'machine_draft'
              : 'draft';
        return { ...seg, target, status };
      });
      if (changedIds.size === 0) return;
      updateActiveProject((p) => {
        const nextConfirmed = { ...p.confirmedSegmentIds };
        const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
        for (const id of changedIds) {
          delete nextConfirmed[id];
          if (updates[id].trim().length === 0) delete nextAiMap[id];
        }
        return {
          ...applySegmentsToProject(p, updatedSegments),
          confirmedSegmentIds: nextConfirmed,
          aiTranslatedSegmentIds: nextAiMap,
        };
      });
    }
  );

  const applyAiTranslatedTarget = useCallback(
    (targetProjectId: string, segmentId: string, translatedText: string) => {
      dirtyProjectIdsRef.current.add(targetProjectId);
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== targetProjectId) return p;

          const currentSegments: Segment[] = Array.isArray(p.structuredSegments)
            ? p.structuredSegments
            : buildSegments(p.sourceText, p.targetText, p.segmentationMode);

          const targetSeg = currentSegments.find((s) => s.id === segmentId);
          // Plain-text projects keep locks in a separate map
          const isLocked =
            targetSeg?.locked || p.lockedSegmentIds?.[segmentId];
          if (!targetSeg || isLocked) return p;

          const updatedSegments = currentSegments.map((seg) =>
            seg.id === segmentId
              ? {
                  ...seg,
                  target: translatedText,
                  status: 'machine_draft' as const,
                }
              : seg
          );

          const nextConfirmed = { ...p.confirmedSegmentIds };
          delete nextConfirmed[segmentId];
          const nextAiMap = {
            ...(p.aiTranslatedSegmentIds ?? {}),
            [segmentId]: true,
          };

          return {
            ...applySegmentsToProject(p, updatedSegments),
            confirmedSegmentIds: nextConfirmed,
            aiTranslatedSegmentIds: nextAiMap,
            updatedAt: Date.now(),
          };
        })
      );
    },
    [dirtyProjectIdsRef, setProjects]
  );

  /**
   * Confirms a segment and (optionally) auto-propagates its translation to every
   * other unlocked segment with the exact same trimmed source text.
   */
  const confirmSegmentWithPropagation = useEventCallback(
    (segmentId: string, onAfterConfirm?: (id: string) => void) => {
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg) return;

      const confirmedMap = activeProject.confirmedSegmentIds;
      const sourceKey = seg.source.trim();
      const translation = seg.target;
      const propagateConfirm = qaEditorSettings.autoPropagationConfirm;
      const propagatedIds = new Set<string>();

      if (
        qaEditorSettings.autoPropagation &&
        sourceKey.length > 0 &&
        translation.trim().length > 0
      ) {
        for (const other of segments) {
          if (other.id === seg.id || other.locked) continue;
          if (other.source.trim() !== sourceKey) continue;

          const isConfirmed = Boolean(confirmedMap[other.id]);
          const isEmpty = other.target.trim().length === 0;
          if (
            !qaEditorSettings.autoPropagationOverwriteConfirmed &&
            isConfirmed &&
            !isEmpty
          ) {
            continue;
          }
          if (
            other.target === translation &&
            (!propagateConfirm || isConfirmed)
          ) {
            continue;
          }
          propagatedIds.add(other.id);
        }
      }

      const updatedSegments =
        propagatedIds.size > 0
          ? segments.map((s) =>
              propagatedIds.has(s.id) ? { ...s, target: translation } : s
            )
          : null;

      updateActiveProject((p) => {
        const nextConfirmed = { ...p.confirmedSegmentIds, [segmentId]: true };
        const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
        delete nextAiMap[segmentId];
        if (!updatedSegments) {
          const confirmedSegs = Array.isArray(p.structuredSegments)
            ? p.structuredSegments.map((s) =>
                s.id === segmentId ? { ...s, status: 'confirmed' as const } : s
              )
            : undefined;
          return {
            ...p,
            ...(confirmedSegs ? { structuredSegments: confirmedSegs } : {}),
            confirmedSegmentIds: nextConfirmed,
            aiTranslatedSegmentIds: nextAiMap,
          };
        }
        for (const id of propagatedIds) {
          delete nextAiMap[id];
          if (propagateConfirm) {
            nextConfirmed[id] = true;
          } else {
            delete nextConfirmed[id];
          }
        }
        const finalSegs = updatedSegments.map((s) => {
          if (s.id === segmentId) return { ...s, status: 'confirmed' as const };
          if (propagatedIds.has(s.id)) {
            return {
              ...s,
              status: propagateConfirm
                ? ('confirmed' as const)
                : ('draft' as const),
            };
          }
          return s;
        });
        return {
          ...applySegmentsToProject(p, finalSegs),
          confirmedSegmentIds: nextConfirmed,
          aiTranslatedSegmentIds: nextAiMap,
        };
      });

      onAfterConfirm?.(segmentId);

      if (propagatedIds.size > 0) {
        showToast(
          `${propagatedIds.size} tekrar eden segmente otomatik uygulandı${
            propagateConfirm ? ' (onaylandı)' : ' (taslak)'
          }.`,
          'info'
        );
      }
    }
  );

  const confirmSegmentWithoutTm = useEventCallback((segmentId: string) => {
    const seg = segments.find((s) => s.id === segmentId);
    if (!seg) return;

    updateActiveProject((p) => {
      const nextConfirmed = { ...p.confirmedSegmentIds, [segmentId]: true };
      const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
      delete nextAiMap[segmentId];
      const confirmedSegs = Array.isArray(p.structuredSegments)
        ? p.structuredSegments.map((s) =>
            s.id === segmentId ? { ...s, status: 'confirmed' as const } : s
          )
        : undefined;
      return {
        ...p,
        ...(confirmedSegs ? { structuredSegments: confirmedSegs } : {}),
        confirmedSegmentIds: nextConfirmed,
        aiTranslatedSegmentIds: nextAiMap,
      };
    });

    showToast(
      `Segment #${seg.index} TM'ye yazılmadan onaylandı.`,
      'info'
    );
  });

  const toggleConfirmSegment = useEventCallback(
    (segmentId: string, onAfterConfirm?: (id: string) => void) => {
      if (activeProject.confirmedSegmentIds[segmentId]) {
        updateActiveProject((p) => {
          const nextMap = { ...p.confirmedSegmentIds };
          delete nextMap[segmentId];
          const updatedStructured = Array.isArray(p.structuredSegments)
            ? p.structuredSegments.map((s) => {
                if (s.id !== segmentId) return s;
                const unconfirmedStatus: SegmentStatus =
                  s.target.trim().length === 0
                    ? 'empty'
                    : p.aiTranslatedSegmentIds?.[segmentId]
                      ? 'machine_draft'
                      : 'draft';
                return { ...s, status: unconfirmedStatus };
              })
            : undefined;
          return {
            ...p,
            ...(updatedStructured
              ? { structuredSegments: updatedStructured }
              : {}),
            confirmedSegmentIds: nextMap,
          };
        });
        return;
      }
      confirmSegmentWithPropagation(segmentId, onAfterConfirm);
    }
  );

  // Segment Lock / Unlock
  const handleToggleLockSegment = useEventCallback((segmentId: string) => {
    const seg = segments.find((s) => s.id === segmentId);
    if (!seg) return;
    const nextLocked = !seg.locked;

    updateActiveProject((p) => {
      const nextLocks = { ...(p.lockedSegmentIds ?? {}) };
      if (nextLocked) nextLocks[segmentId] = true;
      else delete nextLocks[segmentId];

      if (Array.isArray(p.structuredSegments)) {
        return {
          ...p,
          ...(!p.importedFile ? { lockedSegmentIds: nextLocks } : {}),
          structuredSegments: p.structuredSegments.map((s) => {
            if (s.id !== segmentId) return s;
            const next: Segment = { ...s };
            if (nextLocked) next.locked = true;
            else delete next.locked;
            return next;
          }),
        };
      }
      return { ...p, lockedSegmentIds: nextLocks };
    });

    showToast(
      nextLocked
        ? `Segment #${seg.index} kilitlendi (salt-okunur).`
        : `Segment #${seg.index} kilidi açıldı.`,
      'info'
    );
  });

  // Segment Comments / Notes
  const handleSetSegmentComment = useEventCallback(
    (segmentId: string, comment: string) => {
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg) return;
      const trimmed = comment.trim();

      updateActiveProject((p) => {
        const nextComments = { ...(p.segmentComments ?? {}) };
        if (trimmed) nextComments[segmentId] = trimmed;
        else delete nextComments[segmentId];

        if (Array.isArray(p.structuredSegments)) {
          return {
            ...p,
            ...(!p.importedFile ? { segmentComments: nextComments } : {}),
            structuredSegments: p.structuredSegments.map((s) => {
              if (s.id !== segmentId) return s;
              const next: Segment = { ...s };
              if (trimmed) next.comment = trimmed;
              else delete next.comment;
              return next;
            }),
          };
        }
        return { ...p, segmentComments: nextComments };
      });

      showToast(
        trimmed
          ? `Segment #${seg.index} notu kaydedildi.`
          : `Segment #${seg.index} notu silindi.`,
        trimmed ? 'success' : 'info'
      );
    }
  );

  // Segment-level Character Limit (`maxChars`)
  const handleSetSegmentMaxChars = useEventCallback(
    (segmentId: string, maxChars: number | undefined) => {
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg) return;
      const normalized =
        maxChars !== undefined && Number.isFinite(maxChars) && maxChars > 0
          ? Math.min(100_000, Math.trunc(maxChars))
          : undefined;

      updateActiveProject((p) => {
        const nextMap = { ...(p.maxCharsBySegmentId ?? {}) };
        if (normalized !== undefined) nextMap[segmentId] = normalized;
        else delete nextMap[segmentId];

        if (Array.isArray(p.structuredSegments)) {
          return {
            ...p,
            ...(!p.importedFile ? { maxCharsBySegmentId: nextMap } : {}),
            structuredSegments: p.structuredSegments.map((s) => {
              if (s.id !== segmentId) return s;
              const next: Segment = { ...s };
              if (normalized !== undefined) next.maxChars = normalized;
              else delete next.maxChars;
              return next;
            }),
          };
        }
        return { ...p, maxCharsBySegmentId: nextMap };
      });

      showToast(
        normalized !== undefined
          ? `Segment #${seg.index} karakter limiti ${normalized} olarak ayarlandı.`
          : `Segment #${seg.index} karakter limiti kaldırıldı.`,
        'info'
      );
    }
  );

  const clearUnlockedTargets = useEventCallback((onResetQa: () => void) => {
    const clearIds = new Set<string>();
    let lockedCount = 0;
    const aiMap = activeProject.aiTranslatedSegmentIds ?? {};
    for (const s of segments) {
      if (s.locked) {
        lockedCount++;
        continue;
      }
      if (
        s.target.length > 0 ||
        activeProject.confirmedSegmentIds[s.id] ||
        aiMap[s.id]
      ) {
        clearIds.add(s.id);
      }
    }

    if (clearIds.size === 0) {
      showToast('Temizlenecek hedef metin bulunamadı.', 'info');
      return;
    }

    const updatedSegments = segments.map((s) =>
      clearIds.has(s.id)
        ? { ...s, target: '', status: 'empty' as const }
        : s
    );

    updateActiveProject((p) => {
      const nextConfirmed = { ...p.confirmedSegmentIds };
      const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
      for (const id of clearIds) {
        delete nextConfirmed[id];
        delete nextAiMap[id];
      }
      return {
        ...applySegmentsToProject(p, updatedSegments),
        confirmedSegmentIds: nextConfirmed,
        aiTranslatedSegmentIds: nextAiMap,
        errorSpans: (p.errorSpans ?? []).filter((s) => !clearIds.has(s.segmentId)),
      };
    });
    onResetQa();

    showToast(
      `${clearIds.size} segmentin hedef metni temizlendi${
        lockedCount > 0 ? ` (${lockedCount} kilitli segment korundu)` : ''
      }.`
    );
  });

  return {
    handleSegmentTargetChange,
    handleBulkUpdateTargets,
    applyAiTranslatedTarget,
    confirmSegmentWithPropagation,
    confirmSegmentWithoutTm,
    toggleConfirmSegment,
    handleToggleLockSegment,
    handleSetSegmentComment,
    handleSetSegmentMaxChars,
    clearUnlockedTargets,
  };
}
