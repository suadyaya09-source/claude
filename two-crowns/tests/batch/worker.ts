import { parentPort } from 'node:worker_threads';
import { runCampaign, type Job } from './campaign';
parentPort!.on('message', (job: Job | null) => {
  if (!job) return process.exit(0);
  try {
    parentPort!.postMessage({ ok: true, result: runCampaign(job) });
  } catch (e) {
    parentPort!.postMessage({ ok: false, job, error: (e as Error).stack ?? String(e) });
  }
});
