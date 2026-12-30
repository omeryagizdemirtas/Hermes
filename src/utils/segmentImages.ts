import type { Project, SegmentImage } from '../types/qa';

/**
 * Screenshots attached to segments. The project only keeps this small index;
 * the image bytes live in the image store (`services/imageService.ts`).
 *
 * - `project.images[imageId]`: name, type and size of an image.
 * - `project.segmentImageIds[segmentId]`: the images shown for a segment. One
 *   image can belong to many segments; without any it leaves the index, and the
 *   store drops its bytes on the next prune.
 */
export type ImageMime = SegmentImage['mime'];

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';

const startsWith = (bytes: Uint8Array, magic: number[], at = 0) =>
  magic.every((b, i) => bytes[at + i] === b);

/** Recognises an image by its content; file names and declared types can lie. */
export function sniffImageMime(bytes: Uint8Array): ImageMime | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp';
  }
  return null;
}

/** Drops empty lists and images that no segment shows any more. */
function withLinks(
  project: Project,
  images: Record<string, SegmentImage>,
  links: Record<string, string[]>
): Project {
  const segmentImageIds: Record<string, string[]> = {};
  const used = new Set<string>();
  for (const [segmentId, ids] of Object.entries(links)) {
    const kept = [...new Set(ids)].filter((id) => images[id]);
    if (kept.length === 0) continue;
    segmentImageIds[segmentId] = kept;
    kept.forEach((id) => used.add(id));
  }
  return {
    ...project,
    segmentImageIds,
    images: Object.fromEntries(
      Object.entries(images).filter(([id]) => used.has(id))
    ),
  };
}

export function imagesOfSegment(
  project: Project,
  segmentId: string
): SegmentImage[] {
  return (project.segmentImageIds?.[segmentId] ?? []).flatMap(
    (id) => project.images?.[id] ?? []
  );
}

export function segmentsOfImage(project: Project, imageId: string): string[] {
  return Object.entries(project.segmentImageIds ?? {})
    .filter(([, ids]) => ids.includes(imageId))
    .map(([segmentId]) => segmentId);
}

export function attachImage(
  project: Project,
  image: SegmentImage,
  segmentIds: readonly string[]
): Project {
  const links = { ...project.segmentImageIds };
  for (const id of segmentIds) links[id] = [...(links[id] ?? []), image.id];
  return withLinks(project, { ...project.images, [image.id]: image }, links);
}

/** Makes exactly these segments show the image. */
export function setImageSegments(
  project: Project,
  imageId: string,
  segmentIds: readonly string[]
): Project {
  const wanted = new Set(segmentIds);
  const links = { ...project.segmentImageIds };
  for (const id of new Set([...Object.keys(links), ...wanted])) {
    const current = links[id] ?? [];
    if (!wanted.has(id)) links[id] = current.filter((i) => i !== imageId);
    else if (!current.includes(imageId)) links[id] = [...current, imageId];
  }
  return withLinks(project, project.images ?? {}, links);
}

export function detachImage(
  project: Project,
  imageId: string,
  segmentId: string
): Project {
  return setImageSegments(
    project,
    imageId,
    segmentsOfImage(project, imageId).filter((id) => id !== segmentId)
  );
}

/**
 * Rows `from` became rows `to` (split, merge or their undo). Every new row shows
 * the images of the old ones, unless `restored` says what it showed before.
 */
export function moveSegmentImages(
  project: Project,
  from: readonly string[],
  to: readonly string[],
  restored?: Record<string, string[]>
): Project {
  const old = project.segmentImageIds ?? {};
  const moved = from.flatMap((id) => old[id] ?? []);
  if (moved.length === 0) return project;
  const links = { ...old };
  for (const id of from) delete links[id];
  if (restored) {
    const known = new Set(Object.values(restored).flat());
    for (const id of to) links[id] = restored[id] ?? [];
    // Added while the rows were split or merged
    links[to[0]] = [...links[to[0]], ...moved.filter((id) => !known.has(id))];
  } else {
    for (const id of to) links[id] = moved;
  }
  return withLinks(project, project.images ?? {}, links);
}

/** The segments are gone; images that nothing else shows go with them. */
export function dropSegmentImages(
  project: Project,
  gone: ReadonlySet<string>
): Project {
  if (!project.segmentImageIds) return project;
  return withLinks(
    project,
    project.images ?? {},
    Object.fromEntries(
      Object.entries(project.segmentImageIds).filter(([id]) => !gone.has(id))
    )
  );
}

/** Follows segments whose positional ids changed; an unmatched row loses its images. */
export function remapSegmentImages(
  project: Project,
  pairs: Iterable<{ oldId: string | undefined; newId: string }>
): Pick<Project, 'images' | 'segmentImageIds'> {
  const links: Record<string, string[]> = {};
  for (const { oldId, newId } of pairs) {
    const ids = oldId ? project.segmentImageIds?.[oldId] : undefined;
    if (ids) links[newId] = ids;
  }
  const { images, segmentImageIds } = withLinks(project, project.images ?? {}, links);
  return { images, segmentImageIds };
}

/** "3, 5-8" → segment numbers, or null when it cannot be read. */
export function parseSegmentRange(text: string, max: number): number[] | null {
  const numbers = new Set<number>();
  const parts = text.split(/[,;\s]+/).filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    const m = /^(\d{1,7})(?:[-–](\d{1,7}))?$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]);
    const to = Number(m[2] ?? m[1]);
    if (from < 1 || to < from || to > max) return null;
    for (let n = from; n <= to; n++) numbers.add(n);
  }
  return [...numbers].sort((a, b) => a - b);
}

export function formatSegmentRange(numbers: readonly number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (sorted[i + 1] === sorted[i] + 1) i++;
    parts.push(sorted[i] === start ? `${start}` : `${start}-${sorted[i]}`);
  }
  return parts.join(', ');
}
