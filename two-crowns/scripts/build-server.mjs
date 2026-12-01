// Bundles the authoritative server and the batch simulation runner for Node.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';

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
// The production image installs runtime dependencies only: the server must never
// import a package that is only a devDependency (e.g. React through client code).
const deps = new Set(Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).dependencies ?? {}));
const builtins = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
const code = readFileSync('dist-server/main.js', 'utf8');
const bad = new Set();
const specs = [
  ...[...code.matchAll(/^\s*import\s+(?:[\w$*{}\s,]+?\s+from\s+)?["']([^"'\n]+)["']/gm)].map((m) => m[1]),
  ...[...code.matchAll(/\b(?:require|import)\(\s*["']([^"'\n]+)["']\s*\)/g)].map((m) => m[1]),
];
for (const spec of specs) {
  if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:')) continue;
  const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
  if (!deps.has(pkg) && !builtins.has(spec) && !builtins.has(pkg)) bad.add(spec);
}
if (bad.size) {
  console.error(`dist-server/main.js imports packages that are not runtime dependencies: ${[...bad].join(', ')}`);
  process.exit(1);
}
console.log('server bundles written to dist-server/ (runtime imports checked)');
