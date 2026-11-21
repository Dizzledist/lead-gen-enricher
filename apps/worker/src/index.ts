import 'dotenv/config';
import { connectDatabase } from '@businessos/db';
import { createWorker } from '../../server/src/queue';
import { runtimeConfig } from '../../server/src/config';
runtimeConfig();
if (process.env.RUNTIME_MODE !== 'postgres')
  throw new Error(
    'The separate worker requires postgres mode. Portable mode runs its worker in the API process.',
  );
// The API is the migration owner; workers wait for its readiness before reading tables.
let ready = false;
for (let attempt = 0; attempt < 60 && !ready; attempt++) {
  ready = await fetch(`http://127.0.0.1:${process.env.API_PORT ?? 4000}/health`)
    .then((r) => r.ok)
    .catch(() => false);
  if (!ready) await new Promise((resolve) => setTimeout(resolve, 1000));
}
if (!ready) throw new Error('API did not become ready. Apply migrations and start the API first.');
const db = await connectDatabase();
const worker = createWorker(db);
console.log('BusinessOS BullMQ worker ready.');
async function stop() {
  await worker.close();
  await db.close();
  process.exit(0);
}
process.on('SIGTERM', () => {
  void stop();
});
process.on('SIGINT', () => {
  void stop();
});
