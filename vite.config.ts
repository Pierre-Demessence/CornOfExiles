import { playwright } from '@vitest/browser-playwright';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const brand = JSON.parse(readFileSync(resolve(import.meta.dirname, 'brand.json'), 'utf8')) as { name: string };

// The new headless mode runs the real Chromium, which can use the GPU; the old
// headless shell has no WebGPU. The flag lets headless Chromium expose WebGPU.
const provider = playwright({
  launchOptions: {
    args: ['--enable-unsafe-webgpu'],
    channel: 'chromium',
  },
});

export default defineConfig({
  plugins: [
    {
      name: 'inject-brand',
      transformIndexHtml: (html: string) => html.replaceAll('%APP_NAME%', () => brand.name),
    },
  ],
  resolve: {
    // Resolves the `@/*` alias from tsconfig.json `paths`, the single source of truth.
    tsconfigPaths: true,
  },
  // Listed so the browser tests never find them mid-run and reload.
  optimizeDeps: {
    include: ['three/tsl', 'three/webgpu'],
  },
  build: {
    // Three.js is one chunk of the spike page; the warning would only repeat at every bench build.
    chunkSizeWarningLimit: 1200,
  },
  // spike.html is the spike page of M1; index.html stays the template's page until M2.1 makes it the game.
  input: {
    main: resolve(import.meta.dirname, 'index.html'),
    spike: resolve(import.meta.dirname, 'spike.html'),
  },
  server: {
    // ProcPlanet uses 5181.
    port: 5182,
    strictPort: true,
  },
  preview: {
    // The bench serves the build here.
    port: 5183,
    strictPort: true,
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'jsdom',
          include: ['src/**/*.test.ts', 'bench/**/*.test.ts'],
          exclude: ['src/**/*.browser.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'browser-webgpu',
          include: ['src/**/*.browser.test.ts'],
          browser: {
            enabled: true,
            headless: true,
            instances: [{ browser: 'chromium' }],
            provider,
            // Kept out of git (see .gitignore); read after a failure instead of driving the app by hand.
            screenshotDirectory: 'test-failures',
          },
        },
      },
    ],
    coverage: {
      exclude: ['src/**/*.test.ts', 'src/main.ts'],
      include: ['src/**/*.ts'],
      provider: 'v8',
    },
  },
});
