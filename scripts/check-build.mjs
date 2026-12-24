import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const output = path.resolve(process.argv[2] || 'dist');
const base = process.argv[3] || '/';
if (!base.startsWith('/') || !base.endsWith('/')) throw new Error('Base must start and end with /.');
const missing = new Set();
let references = 0;

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map((entry) => entry.isDirectory()
    ? files(path.join(directory, entry.name)) : path.join(directory, entry.name)))).flat();
}

async function check(file, origin) {
  references++;
  try { if (!(await stat(file)).isFile()) throw new Error('Not a file'); }
  catch { missing.add(`${origin}: ${path.relative(output, file)}`); }
}

// Inspect all content references, including media that browsers load lazily.
const publicAssets = new Set();
for (const file of await files('src')) {
  if (!/\.(?:tsx?|css)$/.test(file)) continue;
  const source = await readFile(file, 'utf8');
  for (const match of source.matchAll(/["'`]\/assets\/([^"'`]+)["'`]/g)) publicAssets.add(match[1]);
}
for (const asset of publicAssets) await check(path.join(output, 'assets', asset), 'Source media');

for (const route of ['index', 'home', 'menu', 'events', 'events-curves', 'shop']) {
  const file = path.join(output, `${route}.html`);
  await check(file, 'Entry point');
  let html;
  try { html = await readFile(file, 'utf8'); } catch { continue; }
  let bundles = 0;
  for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^(?:https?:|data:|#|tel:|mailto:)/.test(url)) continue;
    const cleanUrl = url.split(/[?#]/)[0];
    if (!cleanUrl) continue;
    const baseNoSlash = base.length > 1 ? base.slice(0, -1) : base;
    if (cleanUrl === baseNoSlash) continue;
    if (cleanUrl.startsWith('/') && !cleanUrl.startsWith(base)) {
      missing.add(`${route}.html: URL outside deployment base: ${url}`);
      continue;
    }
    const relative = cleanUrl.startsWith(base) ? cleanUrl.slice(base.length) : cleanUrl;
    if (!relative) continue;
    await check(path.resolve(output, relative), `${route}.html`);
    if (relative.startsWith('assets/')) bundles++;
  }
  if (bundles < 2) missing.add(`${route}.html: missing generated script or stylesheet`);
}

for (const route of ['index', 'menu', 'events']) {
  const file = path.join(output, 'cafe-menu-events-main', `${route}.html`);
  await check(file, 'Nested legacy entry');
  try {
    const html = await readFile(file, 'utf8');
    if (!html.includes(`../${route}.html`) || !html.includes('destination.search=location.search') || !html.includes('destination.hash=location.hash')) {
      missing.add(`Nested ${route}: redirect must preserve queries and fragments`);
    }
  } catch { /* Reported by check above. */ }
}

for (const file of (await files(output)).filter((file) => file.endsWith('.css'))) {
  const css = await readFile(file, 'utf8');
  for (const [, url] of css.matchAll(/url\(["']?([^\s"')]+)["']?\)/g)) {
    if (/^(?:data:|https?:|#)/.test(url)) continue;
    if (url.startsWith('/') && !url.startsWith(base)) {
      missing.add(`${path.basename(file)}: URL outside deployment base: ${url}`);
      continue;
    }
    await check(url.startsWith('/') ? path.join(output, url.slice(base.length)) : path.resolve(path.dirname(file), url), path.basename(file));
  }
}

if (missing.size) {
  console.error([...missing].join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Verified 6 routes plus 3 nested aliases, ${publicAssets.size} unique source media assets, and ${references} file references for ${base}`);
}
