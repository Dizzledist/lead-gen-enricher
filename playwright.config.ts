import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:3100', headless: true, trace: 'retain-on-failure' },
  webServer: {
    command: 'node scripts/dev.mjs',
    url: 'http://127.0.0.1:3100/api/workspaces/dizzle/snapshot',
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      PORT: '3100',
      API_PORT: '4100',
      API_BASE_URL: 'http://127.0.0.1:4100',
      DATA_DIR: `.data/e2e-${process.pid}`,
      RUNTIME_MODE: 'portable',
      LOCAL_DEMO: 'true',
      JOB_STEP_DELAY_MS: '200',
      BUSINESSOS_TEST_FIXTURES: 'true',
      SERPAPI_API_KEY: '',
      OPENMART_API_KEY: '',
      NEXT_DIST_DIR: '.next-e2e',
    },
  },
});
