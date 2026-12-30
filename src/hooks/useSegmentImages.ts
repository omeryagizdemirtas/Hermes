import { useEffect, useRef } from 'react';
import { pruneImages, saveImage } from '../services/imageService';
import type { Project, SegmentImage } from '../types/qa';
import {
  MAX_IMAGE_BYTES,
  attachImage,
  detachImage,
  segmentsOfImage,
  setImageSegments,
  sniffImageMime,
} from '../utils/segmentImages';
import type { NotifyFn } from './useAppSettings';
import { useEventCallback } from './useEventCallback';

/** Longer than the "Geri al" toast, so undoing a removal always finds the image. */
const PRUNE_DELAY_MS = 15_000;

interface UseSegmentImagesOptions {
  project: Project;
  updateActiveProject: (updater: (project: Project) => Project) => void;
  showToast: NotifyFn;
}

/** Attaching, sharing and removing segment screenshots. */
export function useSegmentImages({
  project,
  updateActiveProject,
  showToast,
}: UseSegmentImagesOptions) {
  /** Stored, but not in the project index yet: must survive a prune. */
  const savingRef = useRef(new Set<string>());

  // One rule covers removal, clearing, re-import and merges: whatever the index
  // no longer names is deleted from the store.
  const usedIds = Object.keys(project.images ?? {}).sort().join(' ');
  useEffect(() => {
    const timer = setTimeout(() => {
      const keep = [...usedIds.split(' ').filter(Boolean), ...savingRef.current];
      pruneImages(project.id, keep).catch(() => {});
    }, PRUNE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [project.id, usedIds]);

  const attachFiles = useEventCallback(
    async (files: readonly File[], segmentId: string) => {
      const projectId = project.id;
      let added = 0;
      for (const file of files) {
        const id = `img-${crypto.randomUUID()}`;
        try {
          if (file.size > MAX_IMAGE_BYTES) {
            throw new Error(`"${file.name}" 10 MB sınırını aşıyor.`);
          }
          const data = await file.arrayBuffer();
          const mime = sniffImageMime(new Uint8Array(data));
          if (!mime) {
            throw new Error(`"${file.name}" bir PNG, JPG veya WebP görseli değil.`);
          }
          const image: SegmentImage = {
            id,
            name: file.name || 'ekran-goruntusu.png',
            mime,
            size: data.byteLength,
          };
          savingRef.current.add(id);
          await saveImage(projectId, image, data);
          updateActiveProject((p) => attachImage(p, image, [segmentId]));
          added++;
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : `Görsel kaydedilemedi: ${String(err)}`,
            'error'
          );
        } finally {
          // The index holds it from the next render on
          setTimeout(() => savingRef.current.delete(id), 0);
        }
      }
      if (added > 0) {
        showToast(
          added === 1 ? 'Ekran görüntüsü eklendi.' : `${added} ekran görüntüsü eklendi.`
        );
      }
    }
  );

  const detach = useEventCallback((image: SegmentImage, segmentId: string) => {
    const shared = segmentsOfImage(project, image.id).length > 1;
    updateActiveProject((p) => detachImage(p, image.id, segmentId));
    showToast(
      shared
        ? 'Görsel bu segmentten kaldırıldı; bağlı olduğu diğer segmentlerde duruyor.'
        : 'Görsel kaldırıldı.',
      'info',
      {
        label: 'Geri Al',
        onClick: () => updateActiveProject((p) => attachImage(p, image, [segmentId])),
      }
    );
  });

  const setSegments = useEventCallback(
    (imageId: string, segmentIds: readonly string[]) => {
      updateActiveProject((p) => setImageSegments(p, imageId, segmentIds));
      showToast(`Görsel ${segmentIds.length} segmente bağlı.`);
    }
  );

  return { attachFiles, detach, setSegments };
}
