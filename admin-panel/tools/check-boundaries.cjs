const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const admin = path.resolve(__dirname, '..');
const root = path.dirname(admin);
const original = JSON.parse(fs.readFileSync(path.join(__dirname, 'original-files.json'), 'utf8'));
const altered = [], missing = [], added = [];
function scan(dir, base = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'admin-panel'].includes(entry.name)) continue;
    const rel = path.join(base, entry.name), file = path.join(dir, entry.name);
    if (entry.isDirectory()) scan(file, rel);
    else if (entry.isFile()) {
      if (!(rel in original)) added.push(rel);
      else if (crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== original[rel]) altered.push(rel);
    }
  }
}
scan(root);
for (const rel of Object.keys(original)) if (!fs.existsSync(path.join(root, rel))) missing.push(rel);
const result = { checkedFiles: Object.keys(original).length, altered, missing, added, dependencyAndGitDirectoriesExcluded: true };
fs.writeFileSync(path.join(admin, 'verification/boundaries.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
if (altered.length || missing.length || added.length) process.exitCode = 1;
