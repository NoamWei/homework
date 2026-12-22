// Gives sw.js the list of the app's files and a new version name. Run after any change.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url), sw = new URL('sw.js', root);
let text = readFileSync(sw, 'utf8');
const dir = d => readdirSync(new URL(d, root), { withFileTypes: true }).flatMap(e => e.isDirectory() ? dir(`${d}${e.name}/`) : [`${d}${e.name}`]);
const files = ['index.html', 'app.js', 'zip.js', 'style.css', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', ...dir('reader/'), ...dir('vendor/')]
  .filter(f => /\.(html|js|css|webmanifest|png|wasm|pfb|ttf)$/.test(f)).sort();
const hash = createHash('sha1');
for (const f of files) hash.update(readFileSync(new URL(f, root)));
text = text.replace(/const VERSION = '[^']*'/, `const VERSION = 'homework-${hash.digest('hex').slice(0, 8)}'`);
text = text.replace(/const FILES = \[[^\]]*\]/, `const FILES = [${['./', ...files].map(f => `'${f}'`).join(', ')}]`);
writeFileSync(sw, text);
console.log(text.match(/const VERSION = .*/)[0]);
