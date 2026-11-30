import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const types = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/site.css': ['site.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/portrait.jpg': ['portrait.jpg', 'image/jpeg', true],
  '/logo.png': ['logo.png', 'image/png', true],
};
const assets = Object.fromEntries(Object.entries(types).map(([path, [file, type, binary]]) =>
  [path, { type, binary, data: readFileSync('public/' + file, binary ? 'base64' : 'utf8') }]));
const source = readFileSync('studio.mjs', 'utf8').replace("import { assets } from './assets.mjs';", '');
mkdirSync('dist/server', { recursive: true });
writeFileSync('dist/server/index.js', 'const assets = ' + JSON.stringify(assets) + ';\n' + source);
