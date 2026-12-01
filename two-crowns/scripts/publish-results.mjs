// Copies the latest test outputs into docs/test-results and writes the batch
// report into README.md (between the BATCH-RESULTS markers).
import { readFileSync, writeFileSync, mkdirSync, existsSync, createReadStream, createWriteStream } from 'node:fs';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';

const OUT = 'docs/test-results';
mkdirSync(OUT, { recursive: true });
const batchDir = process.argv[2] ?? 'tests/out/batch-10000';
const report = readFileSync(`${batchDir}/report.md`, 'utf8');
writeFileSync(`${OUT}/batch-10000-report.md`, report);
writeFileSync(`${OUT}/batch-10000-summary.json`, readFileSync(`${batchDir}/summary.json`));
await pipeline(createReadStream(`${batchDir}/campaigns.jsonl`), createGzip({ level: 9 }), createWriteStream(`${OUT}/batch-10000-campaigns.jsonl.gz`));
if (existsSync('tests/out/e2e/results.json')) writeFileSync(`${OUT}/e2e-results.json`, readFileSync('tests/out/e2e/results.json'));

const body = report.replace(/^# Batch simulation report\n/, '');
const section = `### Batch simulation: 10,000 campaigns\n\nRaw per-campaign results: \`docs/test-results/batch-10000-campaigns.jsonl.gz\`; aggregate: \`docs/test-results/batch-10000-summary.json\`.\n\nEach campaign is a complete headless game. Both crowns are played by bots with one of ten strategies (adaptive, aggressive, peaceful, extreme taxation, reckless borrowing, military neglect, diplomatic isolation, mutual cooperation, hostility towards the other crown, irrational). Campaigns use a different seed each, all four difficulties, and lengths from 2 to 30 years. "Survived" means the crown still rules at the end (not fallen, not in exile). "Thriving" means it survived, holds at least as many provinces as at the start, and its stability is 50 or more.\n${body}\n`;
const readme = readFileSync('README.md', 'utf8');
const marker = /<!-- BATCH-RESULTS -->[\s\S]*?(<!-- \/BATCH-RESULTS -->|$(?![\s\S]))/;
const next = readme.includes('<!-- BATCH-RESULTS -->')
  ? readme.replace(/<!-- BATCH-RESULTS -->(?:[\s\S]*?<!-- \/BATCH-RESULTS -->)?/, `<!-- BATCH-RESULTS -->\n${section}<!-- /BATCH-RESULTS -->`)
  : readme;
writeFileSync('README.md', next);
console.log('published to', OUT);
void marker;
