import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'node',
      // tokens.test.ts reads the real stylesheets
      css: true,
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    },
  })
);
