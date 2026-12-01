import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = String(5800 + process.pid % 300);
const server = spawn(process.execPath, [path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js'), 'preview', '--configLoader', 'runner', '--host', '127.0.0.1', '--port', port, '--strictPort'], {cwd:root,windowsHide:true,stdio:'pipe'});
let log=''; server.stdout.on('data', d=>log+=d);server.stderr.on('data',d=>log+=d);
let browser;
try {
  for(let i=0;i<80;i++){if(log.includes('Local:'))break;if(i===79)throw Error(log);await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch({channel:'msedge',headless:true});
  for(const width of [320,1440]) {
    const context=await browser.newContext({viewport:{width,height:900},hasTouch:width===320,isMobile:width===320});
    const page=await context.newPage();
    for(const route of ['menu','events','collections','content','settings']) {
      await page.goto(`http://127.0.0.1:${port}/#/${route}`);await page.evaluate(()=>document.fonts.ready);
      await page.evaluate(async()=>{document.querySelectorAll('img').forEach(i=>i.loading='eager');await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));});
      await page.screenshot({path:path.join(root,'verification',`${route}-${width}-viewport.png`),fullPage:false});
    }
    if(width===320){await page.goto(`http://127.0.0.1:${port}/#/menu`);await page.getByRole('button',{name:'افزودن آیتم',exact:true}).click();await page.getByRole('dialog').locator('input[type=file]').setInputFiles({name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('not an image')});if(!await page.getByRole('alert').isVisible())throw Error('Image validation');await page.getByRole('dialog').getByLabel('نام',{exact:true}).fill('لاته');await page.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click();if(!await page.getByText('یک قیمت بیشتر از صفر بنویسید.',{exact:true}).isVisible())throw Error('Price validation');await page.screenshot({path:path.join(root,'verification','editor-validation-320.png'),fullPage:false});await page.keyboard.press('Escape');}
    await context.close();
  }
  console.log('Captured all management surfaces at 320 and 1440; rejected invalid image and invalid price.');
} finally {await browser?.close();server.kill();}
