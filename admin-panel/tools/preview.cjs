// Local built-frontend preview only; no backend or persistent service setup.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const file = path.join(root, 'verification/preview.log');
const descriptor = fs.openSync(file, 'w');
const child = spawn(process.execPath, [path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js'), 'preview', '--configLoader', 'runner', '--host', '127.0.0.1', '--port', '5188', '--strictPort'], {cwd:root,detached:true,windowsHide:true,stdio:['ignore',descriptor,descriptor]});
child.unref();
fs.closeSync(descriptor);
let attempts = 0;
const timer = setInterval(() => {
  const log = fs.readFileSync(file, 'utf8');
  if (log.includes('Local:')) { clearInterval(timer); console.log(JSON.stringify({pid:child.pid,url:'http://127.0.0.1:5188',ready:true})); }
  else if (++attempts >= 50 || log.includes('error')) { clearInterval(timer); console.error(log); process.exitCode=1; }
}, 100);
