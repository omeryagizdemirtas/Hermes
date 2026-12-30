import { describe, expect, it } from 'vitest';

const sources = Object.entries(
  import.meta.glob<string>(
    ['/src/**/*.{ts,tsx,css}', '!/src/**/__tests__/**'],
    { query: '?raw', import: 'default', eager: true }
  )
);

function readSource(path: string): string {
  return sources.find(([sourcePath]) => sourcePath === path)?.[1] ?? '';
}

describe('design tokens', () => {
  it('defines every --hm-* variable the app uses', () => {
    const defined = new Set(
      [
        ...readSource('/src/styles/tokens.css').matchAll(/(--hm-[\w-]+)\s*:/g),
      ].map((match) => match[1])
    );
    const uses = sources.flatMap(([path, text]) =>
      [...text.matchAll(/var\(\s*(--hm-[\w-]+)/g)].map((match) => ({
        path,
        name: match[1],
      }))
    );

    // Guards against the globs silently matching nothing
    expect(defined.size).toBeGreaterThan(50);
    expect(uses.length).toBeGreaterThan(50);
    expect(uses.filter(({ name }) => !defined.has(name))).toEqual([]);
  });

  it('never animates every property at once', () => {
    const offenders = sources
      .filter(([, text]) =>
        /transition:\s*all\b|\btransition-all\b/.test(
          text.replace(/\/\*[\s\S]*?\*\//g, '')
        )
      )
      .map(([path]) => path);

    expect(offenders).toEqual([]);
  });
});
