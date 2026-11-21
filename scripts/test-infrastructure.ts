import 'dotenv/config';
import { spawn } from 'node:child_process';
if (!process.env.DATABASE_URL || !process.env.REDIS_URL)
  throw new Error('Set DATABASE_URL and REDIS_URL for a dedicated test environment.');
const child = spawn(
  process.execPath,
  ['node_modules/vitest/vitest.mjs', 'run', 'tests/infrastructure.test.ts'],
  {
    stdio: 'inherit',
    env: { ...process.env, RUN_INFRASTRUCTURE_TESTS: 'true', JOB_STEP_DELAY_MS: '10' },
  },
);
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
