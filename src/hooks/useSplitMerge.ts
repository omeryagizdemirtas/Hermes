import {
  useCallback,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import type { Project, Segment } from '../types/qa';
import {
  commitSplitOrMergeToProject,
  mergeSegments,
  splitSegmentAt,
  undoSplitOrMergeOnProject,
  type SplitMergeUndoRecord,
} from '../utils/segmentSplitMerge';
import { fileOfSegment } from '../utils/projectFiles';
import { moveSegmentImages } from '../utils/segmentImages';
import { trackProjectUpdate } from '../utils/revision';
import type { NotifyFn } from './useAppSettings';
import { useEventCallback } from './useEventCallback';

interface UseSplitMergeOptions {
  activeProject: Project;
  segments: Segment[];
  updateActiveProject: (updater: (proj: Project) => Project) => void;
  setProjects: Dispatch<SetStateAction<Project[]>>;
  setHighlightedSegmentId: Dispatch<SetStateAction<string | null>>;
  dirtyProjectIdsRef: RefObject<Set<string>>;
  latestProjectsRef: RefObject<{ projects: Project[] }>;
  showToast: NotifyFn;
}

/** Splitting and merging segments, with a per-project undo history. */
export function useSplitMerge({
  activeProject,
  segments,
  updateActiveProject,
  setProjects,
  setHighlightedSegmentId,
  dirtyProjectIdsRef,
  latestProjectsRef,
  showToast,
}: UseSplitMergeOptions) {
  // Per-project Undo history for Split & Merge structural operations
  const undoSnapshotsRef = useRef<
    Record<
      string,
      Array<{
        record: SplitMergeUndoRecord;
        qaSnapshot: unknown;
        imageIds: Record<string, string[]>;
      }>
    >
  >({});

  const pushSplitMergeUndoSnapshot = useCallback(
    (
      projectId: string,
      record: SplitMergeUndoRecord,
      qaSnapshot: unknown,
      imageIds: Record<string, string[]> = {}
    ) => {
      const stack = undoSnapshotsRef.current[projectId] ?? [];
      undoSnapshotsRef.current[projectId] = [
        ...stack.slice(-19),
        { record, qaSnapshot, imageIds },
      ];
    },
    []
  );

  const undoSplitMerge = useEventCallback(
    <TQa,>(
      projectId: string,
      restoreQa: (projId: string, qaSnapshot: TQa) => void
    ) => {
      const stack = undoSnapshotsRef.current[projectId];
      if (!stack || stack.length === 0) return;
      const snapshot = stack[stack.length - 1];
      undoSnapshotsRef.current[projectId] = stack.slice(0, -1);

      const current = latestProjectsRef.current.projects.find(
        (p) => p.id === projectId
      );
      if (!current) return;
      if (!undoSplitOrMergeOnProject(current, snapshot.record)) {
        showToast(
          'Segment yapısı sonradan değiştiği için bölme / birleştirme geri alınamadı.',
          'error'
        );
        return;
      }

      dirtyProjectIdsRef.current.add(projectId);
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== projectId) return p;
          const restored = undoSplitOrMergeOnProject(p, snapshot.record);
          if (!restored) return p;
          const { before, after, index } = snapshot.record;
          const wasSplit = after.length > before.length;
          const rows = (list: Segment[], count: number) =>
            list.slice(index, index + count).map((s) => s.id);
          return {
            ...moveSegmentImages(
              trackProjectUpdate(p, restored),
              rows(after, wasSplit ? 2 : 1),
              rows(before, wasSplit ? 1 : 2),
              snapshot.imageIds
            ),
            updatedAt: Date.now(),
          };
        })
      );
      restoreQa(projectId, snapshot.qaSnapshot as TQa);
      showToast('Bölme / birleştirme işlemi geri alındı.', 'info');
    }
  );

  const splitSegment = useEventCallback(
    <TQa,>(
      segmentId: string,
      sourceSplitPos: number,
      targetSplitPos: number | undefined,
      currentQaSnapshot: TQa,
      syncQa: (nextSegments: Segment[], affectedIds: Set<string>) => void,
      restoreQa: (projId: string, qaSnapshot: TQa) => void
    ) => {
      const idx = segments.findIndex((s) => s.id === segmentId);
      if (idx === -1) return;
      const originalSeg = segments[idx];

      try {
        const nextSegments = splitSegmentAt(
          segments,
          idx,
          sourceSplitPos,
          targetSplitPos
        );
        const part1 = nextSegments[idx];
        const part2 = nextSegments[idx + 1];
        const projId = activeProject.id;

        pushSplitMergeUndoSnapshot(
          projId,
          { before: segments, after: nextSegments, index: idx },
          currentQaSnapshot,
          activeProject.segmentImageIds
        );
        updateActiveProject((p) =>
          moveSegmentImages(
            commitSplitOrMergeToProject(p, nextSegments, [part1.id, part2.id]),
            [originalSeg.id],
            [part1.id, part2.id]
          )
        );
        syncQa(nextSegments, new Set([originalSeg.id, part1.id, part2.id]));
        setHighlightedSegmentId(part1.id);

        showToast(
          `Segment #${originalSeg.index} iki parçaya bölündü (#${part1.index} ve #${part2.index}).`,
          'success',
          {
            label: 'Geri Al',
            onClick: () => undoSplitMerge(projId, restoreQa),
          }
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Segment bölünemedi.',
          'error'
        );
      }
    }
  );

  const mergeSegmentWithNext = useEventCallback(
    <TQa,>(
      segmentId: string,
      currentQaSnapshot: TQa,
      syncQa: (nextSegments: Segment[], affectedIds: Set<string>) => void,
      restoreQa: (projId: string, qaSnapshot: TQa) => void
    ) => {
      const idx = segments.findIndex((s) => s.id === segmentId);
      if (idx === -1 || idx >= segments.length - 1) return;
      const segA = segments[idx];
      const segB = segments[idx + 1];

      try {
        const nextSegments = mergeSegments(
          segments,
          idx,
          fileOfSegment(activeProject, segA)?.info
        );
        const merged = nextSegments[idx];
        const projId = activeProject.id;

        pushSplitMergeUndoSnapshot(
          projId,
          { before: segments, after: nextSegments, index: idx },
          currentQaSnapshot,
          activeProject.segmentImageIds
        );
        updateActiveProject((p) =>
          moveSegmentImages(
            commitSplitOrMergeToProject(p, nextSegments, [merged.id], [segB.id]),
            [segA.id, segB.id],
            [merged.id]
          )
        );
        syncQa(nextSegments, new Set([segA.id, segB.id, merged.id]));
        setHighlightedSegmentId(merged.id);

        showToast(
          `Segment #${segA.index} ve #${segB.index} birleştirildi.`,
          'success',
          {
            label: 'Geri Al',
            onClick: () => undoSplitMerge(projId, restoreQa),
          }
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Segmentler birleştirilemedi.',
          'error'
        );
      }
    }
  );

  return { splitSegment, mergeSegmentWithNext };
}
