import { useEffect, useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { useImageUrl } from '../../hooks/useImageUrl';
import type { Segment, SegmentImage } from '../../types/qa';
import { IMAGE_ACCEPT } from '../../utils/segmentImages';
import { ImageLightbox } from './ImageLightbox';

export interface SegmentImagesProps {
  segment: Segment;
  segmentCount: number;
  images: SegmentImage[];
  /** Numbers of all segments that show this image. */
  segmentNumbersOf: (imageId: string) => number[];
  onAttach: (files: File[]) => void;
  onDetach: (image: SegmentImage) => void;
  onSetSegments: (imageId: string, segmentNumbers: number[]) => void;
}

function Thumbnail({
  image,
  sharedCount,
  onOpen,
  onRemove,
}: {
  image: SegmentImage;
  sharedCount: number;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const state = useImageUrl(image);
  return (
    <li className="group/image relative">
      <button
        type="button"
        onClick={onOpen}
        disabled={typeof state === 'string'}
        aria-label={`Ekran görüntüsünü büyüt: ${image.name}`}
        title={image.name}
        className="ui-transition flex h-36 w-full items-center justify-center overflow-hidden rounded-control border border-line-subtle bg-muted hover:border-line"
      >
        {typeof state === 'object' ? (
          <img
            src={state.url}
            alt={image.name}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <span className="text-meta text-fg-muted">
            {state === 'loading' ? 'Yükleniyor…' : 'Görsel bulunamadı'}
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Görseli kaldır: ${image.name}`}
        title="Bu segmentten kaldır"
        className="hm-btn hm-btn-icon hm-btn-sm absolute right-1 top-1 border border-line bg-surface"
      >
        <X aria-hidden="true" />
      </button>
      {sharedCount > 1 && (
        <p className="mt-0.5 text-meta text-fg-muted">{sharedCount} segmentte ortak</p>
      )}
    </li>
  );
}

/** Screenshots of the active segment in the Bağlam panel. */
export function SegmentImagesSection({
  segment,
  segmentCount,
  images,
  segmentNumbersOf,
  onAttach,
  onDetach,
  onSetSegments,
}: SegmentImagesProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const openIndex = images.findIndex((i) => i.id === openId);

  useEffect(() => setOpenId(null), [segment.id]);

  return (
    <section aria-label="Ekran görüntüleri" className="px-4 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-meta font-medium text-fg-muted">Ekran görüntüsü</span>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          title="Dosya seçin, segmentin üzerine sürükleyin veya Ctrl+V ile yapıştırın (PNG, JPG, WebP)"
          className="hm-btn hm-btn-sm"
        >
          <ImagePlus aria-hidden="true" />
          Ekle
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={IMAGE_ACCEPT}
          multiple
          aria-label="Ekran görüntüsü seç"
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length > 0) onAttach(files);
          }}
        />
      </div>

      {images.length > 0 && (
        <ul className="mt-1.5 space-y-2">
          {images.map((image) => (
            <Thumbnail
              key={image.id}
              image={image}
              sharedCount={segmentNumbersOf(image.id).length}
              onOpen={() => setOpenId(image.id)}
              onRemove={() => onDetach(image)}
            />
          ))}
        </ul>
      )}

      {openIndex >= 0 && (
        <ImageLightbox
          key={images[openIndex].id}
          image={images[openIndex]}
          position={openIndex + 1}
          total={images.length}
          segmentNumbers={segmentNumbersOf(images[openIndex].id)}
          segmentCount={segmentCount}
          onStep={(step) =>
            setOpenId(images[(openIndex + step + images.length) % images.length].id)
          }
          onSetSegments={(numbers) => onSetSegments(images[openIndex].id, numbers)}
          onRemove={() => {
            setOpenId(null);
            onDetach(images[openIndex]);
          }}
          onClose={() => setOpenId(null)}
        />
      )}
    </section>
  );
}
