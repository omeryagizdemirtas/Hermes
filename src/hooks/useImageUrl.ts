import { useEffect, useState } from 'react';
import { loadImage } from '../services/imageService';
import type { SegmentImage } from '../types/qa';

export type ImageUrlState = { url: string } | 'loading' | 'missing';

/** Object URL of a stored image, released when the image is no longer shown. */
export function useImageUrl(image: SegmentImage): ImageUrlState {
  const [state, setState] = useState<ImageUrlState>('loading');

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setState('loading');
    loadImage(image)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          setState('missing');
          return;
        }
        url = URL.createObjectURL(blob);
        setState({ url });
      })
      .catch(() => {
        if (!cancelled) setState('missing');
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [image.id]);

  return state;
}
