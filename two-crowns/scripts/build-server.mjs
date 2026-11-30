// Bundles the authoritative server and the batch simulation runner for Node.
import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: false,
  packages: 'external',
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
};
await build({ ...common, entryPoints: ['src/server/main.ts'], outfile: 'dist-server/main.js' });
await build({ ...common, entryPoints: ['tests/batch/run-campaigns.ts'], outfile: 'dist-server/batch.js' });
await build({ ...common, entryPoints: ['tests/batch/worker.ts'], outfile: 'dist-server/batch-worker.js' });
console.log('server bundles written to dist-server/');
