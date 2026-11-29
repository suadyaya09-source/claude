// Bundles everything into one self-contained page: no network needed once it is open.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const font = readFileSync('node_modules/@fontsource/aref-ruqaa/files/aref-ruqaa-arabic-400-normal.woff2').toString('base64');
const res = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: ['es2020', 'safari15'], write: false, legalComments: 'none' });
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const head = `<title>ورقة رسم</title>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="theme-color" content="#3b3128">
<meta name="robots" content="noindex">
<style>
@font-face { font-family: "Aref Ruqaa"; src: url(data:font/woff2;base64,${font}) format("woff2"); font-display: block; }
:root { --table: #3b3128; --paper: #ebdfc4; --ink: #1a1f34; color-scheme: light; }
html, body { height: 100%; margin: 0; background: var(--table); color: var(--ink); overflow: hidden; overscroll-behavior: none; }
body { touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
#app { position: relative; width: 100%; height: 100%; overflow: hidden; background: var(--table); }
#app canvas { position: absolute; left: 0; top: 0; display: block; touch-action: none; outline: none; }
#app .gl { z-index: 1; }
#app .ui { z-index: 2; pointer-events: none; }
#app .bg { z-index: 3; pointer-events: none; }
#app .sheet:not(.bg) { z-index: 4; }
.fontwarm { position: absolute; opacity: 0; pointer-events: none; font-family: "Aref Ruqaa"; }
</style>`;
const body = `<div id="app"></div><span class="fontwarm" aria-hidden="true">ارسم</span>
<script>${js}</script>`;

mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', `<!doctype html>\n<html lang="ar" dir="rtl">\n<head>\n<meta charset="utf-8">\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>\n`);
writeFileSync('dist/artifact.html', `${head}\n${body}\n`);
console.log('built', (js.length / 1024).toFixed(0) + ' KB js');
