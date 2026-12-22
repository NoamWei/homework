// Gives sw.js a new version name based on the app's files. Run after any change.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url), sw = new URL('sw.js', root);
let text = readFileSync(sw, 'utf8');
const files = [...text.match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]).filter(f => f !== './');
const hash = createHash('sha1');
for (const f of files) hash.update(readFileSync(new URL(f, root)));
text = text.replace(/const VERSION = '[^']*'/, `const VERSION = 'homework-${hash.digest('hex').slice(0, 8)}'`);
writeFileSync(sw, text);
console.log(text.match(/const VERSION = .*/)[0]);
