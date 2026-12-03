import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

// The deep tier: run at checkpoints through npm run test:deep, never by npm test
export default defineConfig({
  resolve: {
    // No import map here: the docs modules' bare name must reach the same modules the tests import from src
    alias: [{ find: /^droplet-ui$/, replacement: fileURLToPath(new URL('./src/droplet-backdrop.ts', import.meta.url)) }],
  },
  test: {
    include: ['src/**/*.deep.test.ts', 'docs/**/*.deep.test.ts'],
    passWithNoTests: true,
    // The protected-bounds lens fixture takes 14–17 s in headless Firefox
    testTimeout: 30_000,
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [
        // The new headless mode, which gives WebGPU an adapter on Windows
        { browser: 'chromium', provider: playwright({ launchOptions: { channel: 'chromium' } }) },
        { browser: 'firefox' },
        { browser: 'webkit' },
      ],
    },
  },
});
