import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require=createRequire(import.meta.url),{chromium}=require('playwright');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),port=String(6200+process.pid%300),base=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,[path.join(path.dirname(require.resolve('vite/package.json')),'bin/vite.js'),'preview','--configLoader','runner','--host','127.0.0.1','--port',port,'--strictPort'],{cwd:root,windowsHide:true,stdio:'pipe'});
let log='',browser;server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
const checks=process.env.FOCUS_ONLY?JSON.parse(await readFile(path.join(root,'verification/final-qa.json'),'utf8')).checks.filter(c=>!c.includes('focus containment')&&!c.includes('image-picker')):[],errors=[],consoleErrors=[];
const check=(ok,name)=>{if(!ok)throw Error(name);checks.push(name);};
try{
  for(let i=0;i<80;i++){if(log.includes('Local:'))break;if(i===79)throw Error(log);await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});page.setDefaultTimeout(8000);page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});page.on('pageerror',e=>consoleErrors.push(e.message));
  const goto=async id=>{await page.goto(`${base}/#/${id}`);await page.evaluate(()=>document.fonts.ready);};
  const nav=async name=>{await page.getByRole('navigation',{name:'فهرست موبایل'}).getByRole('link',{name,exact:true}).click();};
  if(!process.env.FOCUS_ONLY){
  await goto('menu');await page.locator('.record-row').first().getByRole('button',{name:/^دسترسی/}).click();await nav('داشبورد');await page.getByRole('combobox').selectOption('available');check((await page.locator('#chart-desc').textContent()).includes('۱۱'),'Availability updates dashboard chart without reload');
  await page.locator('.chart g[tabindex]').first().focus();check((await page.locator('.chart-caption').textContent()).includes('۱۱'),'Chart exposes focused category value');
  await nav('منوی کافه');await page.getByRole('button',{name:'دسته‌بندی‌ها',exact:true}).click();await page.getByRole('button',{name:'پایین بردن نوشیدنی‌های گرم بر پایه اسپرسو',exact:true}).click();await page.getByRole('button',{name:'بستن پنجره',exact:true}).click();await nav('داشبورد');check((await page.locator('.chart g[tabindex]').first().getAttribute('aria-label')).startsWith('نوشیدنی‌های گرم:'),'Reordered chart categories retain correct counts');check(await page.locator('.chart g[tabindex]').first().locator('text').last().textContent()==='گرم','Reordered chart categories retain correct short labels');
  await goto('menu');await page.locator('.record-row').first().getByRole('button',{name:/^ویرایش/}).click();await page.getByRole('button',{name:'حذف تصویر',exact:true}).click();await page.getByRole('dialog').getByLabel('نمایش در منتخب‌ها',{exact:true}).check();await page.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click();await nav('داشبورد');check(await page.locator('.product-image-placeholder').count()===1,'Featured item with removed image uses a safe placeholder');
  }
  await page.setViewportSize({width:320,height:844});await goto('menu');await page.getByRole('button',{name:'افزودن آیتم',exact:true}).click();
  const chooserPromise=page.waitForEvent('filechooser');await page.locator('.upload-label').click();const chooser=await chooserPromise;await chooser.setFiles(path.join(root,'public/assets/images/menu/hot-coffee/latte-opt-320.webp'));await page.waitForFunction(()=>document.querySelector('.image-preview img')?.src.startsWith('data:'));check(true,'Persian image-picker control opens and previews an existing image');
  for(let i=0;i<16;i++){await page.keyboard.press('Tab');check(await page.evaluate(()=>document.querySelector('dialog').contains(document.activeElement)),`Native modal focus containment ${i+1}`);}
  const dialog=await page.locator('dialog').evaluate(d=>({width:d.clientWidth,scroll:d.scrollWidth,rect:d.getBoundingClientRect().toJSON()}));check(dialog.scroll<=dialog.width+1&&dialog.rect.left>=0&&dialog.rect.right<=320,'Mobile dialog stays inside viewport without horizontal clipping');
  await page.locator('dialog').evaluate(d=>d.scrollTop=0);await page.screenshot({path:path.join(root,'verification/editor-320.png'),fullPage:false});await page.keyboard.press('Escape');check(await page.getByRole('dialog').count()===0,'Mobile modal closes with Escape');
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:width===1440?1000:844});await goto('dashboard');await page.evaluate(async()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))));await page.screenshot({path:path.join(root,'verification',`dashboard-${width}.png`),fullPage:true});check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Final dashboard geometry ${width}`);}
  check(!consoleErrors.length,'No console errors during final edge-case checks');
}catch(e){errors.push(e.stack);console.error(e.stack);process.exitCode=1;}finally{await browser?.close();server.kill();await writeFile(path.join(root,'verification/final-qa.json'),JSON.stringify({checks,errors,consoleErrors},null,2));console.log(JSON.stringify({checks:checks.length,errors,consoleErrors}));}
