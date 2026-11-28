// Minimal static server for dist/ (and the private dashboard with --dashboard).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const port = Number((args.find((a) => a.startsWith('--port=')) || '--port=8080').split('=')[1]);
const dashboard = args.includes('--dashboard');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.txt': 'text/plain' };
const mounts = dashboard ? [['/dashboard/', path.join(ROOT, 'dashboard')], ['/out/', path.join(ROOT, 'out')], ['/manifest/', path.join(ROOT, 'manifest')], ['/', path.join(ROOT, 'dist')]] : [['/', path.join(ROOT, 'dist')]];
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const [prefix, dir] = mounts.find(([p]) => url.startsWith(p));
  let file = path.join(dir, url.slice(prefix.length));
  if (!file.startsWith(dir)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(fs.existsSync(path.join(ROOT, 'dist/404.html')) ? fs.readFileSync(path.join(ROOT, 'dist/404.html')) : 'not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}).listen(port, () => console.log(`serving ${dashboard ? 'dashboard at http://localhost:' + port + '/dashboard/ and ' : ''}dist at http://localhost:${port}/`));
