import { spawn } from 'node:child_process';
import { config } from 'dotenv';
import { createServer } from 'node:net';
config({ quiet: true });
for (const port of [Number(process.env.PORT || 3000), Number(process.env.API_PORT || 4000)]) {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', () =>
      reject(
        new Error(
          `BusinessOS port ${port} is already in use. Stop the existing app before restarting; do not open a portable database twice.`,
        ),
      ),
    );
    probe.listen(port, '127.0.0.1', () => probe.close(resolve));
  });
}
const production = process.argv.includes('--production');
const children = [];
let stopping = false;
function launch(args) {
  const child = spawn(process.execPath, args, {
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: production ? 'production' : 'development' },
  });
  children.push(child);
  child.on('exit', (code) => {
    if (!stopping) stop(code ?? 1);
  });
  return child;
}
function stop(code = 0) {
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500).unref();
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
launch(['--import', 'tsx', 'apps/server/src/index.ts']);
if (process.env.RUNTIME_MODE === 'postgres')
  launch(['--import', 'tsx', 'apps/worker/src/index.ts']);
launch([
  'node_modules/next/dist/bin/next',
  production ? 'start' : 'dev',
  'apps/web',
  '--hostname',
  '127.0.0.1',
  '--port',
  process.env.PORT || '3000',
]);
