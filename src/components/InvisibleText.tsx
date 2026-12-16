import { Fragment, memo, useMemo } from 'react';
import { tokenizeInvisibleChars } from '../utils/invisibleChars';

interface InvisibleTextProps {
  text: string;
}

/**
 * Renders non-printing / invisible Unicode characters with low-contrast,
 * eye-friendly glyphs without mutating the underlying text or breaking line wrap:
 * - space -> `·`
 * - consecutive spaces -> underlined `··`
 * - NBSP (`\u00A0`) -> highlighted `°`
 * - tab (`\t`) -> `→`
 * - newline (`\n`) -> `↵` before real line break
 * - zero-width Unicode (`\u200B`, `\uFEFF`, etc.) -> subtle warning chip
 */
export const InvisibleText = memo(function InvisibleText({
  text,
}: InvisibleTextProps) {
  const tokens = useMemo(() => tokenizeInvisibleChars(text), [text]);

  return (
    <>
      {tokens.map((tok, idx) => {
        switch (tok.kind) {
          case 'space':
            return (
              <span key={idx} className="relative" title={tok.label}>
                <span
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-x-0 text-center font-mono text-fg-subtle/55"
                >
                  {tok.symbol}
                </span>
                {tok.raw}
              </span>
            );

          case 'double_space':
            return (
              <span
                key={idx}
                className="relative rounded-xs bg-warning-soft/75 underline decoration-warning-icon decoration-wavy underline-offset-2"
                title={tok.label}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-x-0 text-center font-mono font-semibold text-warning-fg"
                >
                  {tok.symbol}
                </span>
                {tok.raw}
              </span>
            );

          case 'nbsp':
            return (
              <span
                key={idx}
                className="relative rounded-xs bg-warning-soft font-mono text-warning-fg"
                title={`${tok.label} (${tok.codePoint})`}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-x-0 text-center font-bold text-warning-fg"
                >
                  {tok.symbol}
                </span>
                {tok.raw}
              </span>
            );

          case 'tab':
            return (
              <span
                key={idx}
                className="mx-0.5 inline-block min-w-[1.4em] rounded-xs bg-subtle px-0.5 text-center font-mono text-xs text-fg-subtle"
                title={tok.label}
              >
                <span aria-hidden="true" className="select-none">
                  {tok.symbol}
                </span>
                <span className="sr-only">{tok.raw}</span>
              </span>
            );

          case 'newline':
            return (
              <Fragment key={idx}>
                <span
                  aria-hidden="true"
                  title={tok.label}
                  className="pointer-events-none select-none font-mono text-xs text-fg-subtle/70"
                >
                  {tok.symbol}
                </span>
                {'\n'}
              </Fragment>
            );

          case 'zero_width':
            return (
              <span
                key={idx}
                title={tok.label}
                className="mx-0.5 inline-flex select-none items-center rounded-xs border border-warning-border bg-warning-soft px-1 py-0 align-baseline font-mono text-[10px] font-semibold leading-tight text-warning-fg"
              >
                {tok.symbol}
              </span>
            );

          case 'text':
          default:
            return <Fragment key={idx}>{tok.raw}</Fragment>;
        }
      })}
    </>
  );
});
