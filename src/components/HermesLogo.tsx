import type { CSSProperties } from 'react';

export const HERMES_LOGO_PATHS = [
  'M 14 15 Q 14 10 19 10 L 33 10 Q 38 10 38 15 L 38 35 Q 38 38 35.3 39.35 L 16.7 48.65 Q 14 50 14 47 Z',
  'M 19 90 Q 14 90 14 85 L 14 63 Q 14 58 18.4 55.8 L 58.4 35.8 Q 62 34 62 30 L 62 15 Q 62 10 67 10 L 81 10 Q 86 10 86 15 L 86 37 Q 86 42 81.6 44.2 L 41.6 64.2 Q 38 66 38 70 L 38 85 Q 38 90 33 90 Z',
  'M 86 85 Q 86 90 81 90 L 67 90 Q 62 90 62 85 L 62 65 Q 62 62 64.7 60.65 L 83.3 51.35 Q 86 50 86 53 Z',
] as const;

export const HERMES_BRAND_COLORS = {
  cobalt: '#1849C6',
  lightWordmark: '#111827',
  darkMark: '#98B6EE',
  darkWordmark: '#EDF2F7',
  monochrome: '#111827',
  white: '#FFFFFF',
} as const;

export type HermesLogoVariant = 'horizontal' | 'mark' | 'app-icon';

export interface HermesLogoProps {
  /** Logo layout variant: frameless mark + wordmark (default), mark only, or cobalt app icon */
  variant?: HermesLogoVariant;
  /** Symbol width & height in pixels */
  size?: number;
  /** Show subtle "CAT + QA Studio" badge next to the wordmark in horizontal variant */
  showBadge?: boolean;
  /** Force monochrome #111827 ink for print / PDF / HTML QA report headers */
  monochrome?: boolean;
  /** Semantic element for the wordmark in horizontal variant */
  wordmarkAs?: 'h1' | 'span';
  /** Extra classes for the root wrapper or SVG */
  className?: string;
  /** Optional inline styles */
  style?: CSSProperties;
}

/**
 * Generates standalone SVG markup for the Hermes architectural "H" symbol.
 * Useful for static exported HTML/PDF QA report headers where React isn't mounted.
 */
export function buildHermesMarkSvg(options?: {
  size?: number;
  color?: string;
  monochrome?: boolean;
  className?: string;
  ariaLabel?: string;
}): string {
  const size = options?.size ?? 28;
  const fill = options?.monochrome
    ? HERMES_BRAND_COLORS.monochrome
    : (options?.color ?? 'currentColor');
  const classAttr = options?.className ? ` class="${options.className}"` : '';
  const ariaAttr = options?.ariaLabel
    ? ` role="img" aria-label="${options.ariaLabel}"`
    : ' aria-hidden="true"';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" fill="${fill}"${classAttr}${ariaAttr}>${HERMES_LOGO_PATHS.map((d) => `<path d="${d}" />`).join('')}</svg>`;
}

export function HermesLogo({
  variant = 'horizontal',
  size,
  showBadge = false,
  monochrome = false,
  wordmarkAs = 'span',
  className = '',
  style,
}: HermesLogoProps) {
  const resolvedSize = size ?? (variant === 'app-icon' ? 36 : 28);

  if (variant === 'app-icon') {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 100 100"
        width={resolvedSize}
        height={resolvedSize}
        role="img"
        aria-label="Hermes"
        className={`shrink-0 ${className}`.trim()}
        style={style}
      >
        <rect
          width="100"
          height="100"
          rx="22"
          className={monochrome ? 'fill-brand-mono' : 'fill-brand-icon-bg'}
        />
        <g
          transform="translate(6.25 6.25) scale(0.875)"
          className="fill-brand-icon-fg"
        >
          {HERMES_LOGO_PATHS.map((d, idx) => (
            <path key={idx} d={d} />
          ))}
        </g>
      </svg>
    );
  }

  const markColorClass = monochrome ? 'text-brand-mono' : 'text-brand-mark';

  const markSvg = (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      width={resolvedSize}
      height={resolvedSize}
      fill="currentColor"
      role={variant === 'mark' ? 'img' : undefined}
      aria-label={variant === 'mark' ? 'Hermes' : undefined}
      aria-hidden={variant === 'mark' ? undefined : true}
      className={`shrink-0 ${markColorClass} ${variant === 'mark' ? className : ''}`.trim()}
      style={variant === 'mark' ? style : undefined}
    >
      {HERMES_LOGO_PATHS.map((d, idx) => (
        <path key={idx} d={d} />
      ))}
    </svg>
  );

  if (variant === 'mark') {
    return markSvg;
  }

  const WordmarkTag = wordmarkAs;
  const wordmarkColorClass = monochrome
    ? 'text-brand-mono'
    : 'text-brand-wordmark';

  return (
    <span
      className={`inline-flex items-center gap-2.5 ${className}`.trim()}
      style={style}
    >
      {markSvg}
      <span className="inline-flex items-center gap-2">
        <WordmarkTag className={`font-sans text-[19px] font-semibold leading-none tracking-[-0.02em] ${wordmarkColorClass}`}>
          Hermes
        </WordmarkTag>
        {showBadge && (
          <span
            className={
              monochrome
                ? 'hidden rounded-badge border border-brand-mono/25 px-2 py-0.5 text-xs font-medium text-brand-mono sm:inline'
                : 'hidden rounded-badge border border-accent-border bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent-fg sm:inline'
            }
          >
            CAT + QA Studio
          </span>
        )}
      </span>
    </span>
  );
}
