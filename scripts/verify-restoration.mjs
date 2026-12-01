import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = path.resolve('.tmp-restoration/rendered');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const results = [];
const base = process.env.BASE || 'http://127.0.0.1:3100';
try {
 for (const width of [320,390,768,1024,1440,1920]) {
  const context = await browser.newContext({ viewport: { width, height: width===1920 ? 946 : 900 }, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  for (const route of ['index','menu','events','events-curves','shop']) {
   const result = {route,width,errors:[],states:[],screenshots:[]};
   const error = e => result.errors.push(e.message);
   page.on('pageerror',error);
   await page.goto(`${base}/${route}.html`,{waitUntil:'networkidle'});
   await page.evaluate(()=>document.fonts.ready);
   if(route==='index') await page.locator('.intro-close').click();
   const check = async name => {
    const state=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,broken:[...document.images].filter(im=>im.getBoundingClientRect().width&&im.complete&&!im.naturalWidth).map(im=>im.src)}));
    if(state.overflow>1) result.errors.push(`${name}: overflow ${state.overflow}`);
    if(state.broken.length) result.errors.push(`${name}: broken ${state.broken}`);
    result.states.push(name);
   };
   const shot=async(name,selector)=>{
    if(selector) {await page.locator(selector).first().scrollIntoViewIfNeeded();await page.waitForTimeout(200);}
    await check(name);
    const file=`${route}-${width}-${name}.png`;
    await page.screenshot({path:path.join(out,file),animations:'disabled'});result.screenshots.push(file);
   };
   await shot('entry');
   await page.locator('.menu-button').click();
   if(await page.locator('.main-nav').getAttribute('aria-hidden')!=='false') result.errors.push('Menu failed to open');
   if([390,1440,1920].includes(width)) await shot('navigation-open');
   await page.keyboard.press('Escape');
   await check('navigation');
   if(width>700) {
    await page.evaluate(()=>window.scrollTo({top:600,behavior:'instant'}));await page.waitForTimeout(150);
    if(await page.locator('.main-nav').getAttribute('aria-hidden')!=='true') result.errors.push('Scroll down did not hide navigation');
    await page.evaluate(()=>window.scrollTo({top:400,behavior:'instant'}));await page.waitForTimeout(150);
    if(await page.locator('.main-nav').getAttribute('aria-hidden')!=='false') result.errors.push('Scroll up did not reveal navigation');
    await page.keyboard.press('Escape');
   }
   if(route!=='shop') {
    await page.getByRole('button',{name:'جست‌وجو در سایت',exact:true}).click();
    await page.locator('#site-search').fill('لاته');
    if(!await page.locator('.search-panel li').count())result.errors.push('Cafe search no matches');
    await page.keyboard.press('Escape');await check('site-search');
   }
   if(route==='menu') {
    for(const button of await page.locator('.filter-bar button').all()) {await button.click();if(!await page.locator('[data-menu-item]').count())result.errors.push('Empty filter');}
    await page.locator('.filter-bar button').first().click();
    if(await page.locator('[data-menu-item]').count()!==54)result.errors.push('Menu data count changed');
    await check('all-filters');
    if([390,1440,1920].includes(width)){await shot('cards','.menu-collection');await shot('bottom','.menu-closing');}
   }
   if(route==='shop') {
    if([390,1440,1920].includes(width))await shot('women','#categories');
    await page.locator('.audience-tabs button').nth(1).click();
    if(await page.locator('.jewelry-card').count()!==3)result.errors.push('Men categories');
    if([390,1440,1920].includes(width))await shot('men','#categories');
    await page.locator('.jewelry-card').first().click();
    if(!await page.locator('#collection').count())result.errors.push('Collection route');
    await check('collection');
    await page.locator('.header-actions button').first().click();
    await page.locator('#shop-search').fill('ناموجود');
    if(!await page.locator('.empty-state').count())result.errors.push('Search empty state');
    await page.locator('#shop-search').fill('');
    await check('search');
    if([390,1440,1920].includes(width))await shot('editorial','.gallery-edit');
   }
   if(route==='events'||route==='events-curves'){
    for(const tab of await page.locator('.event-tabs button').all()){await tab.click();if(!await page.locator('.event-panel:not([hidden]) .event-card').count())result.errors.push('Empty event tab');}
    await check('all-event-tabs');
    if([390,1440,1920].includes(width))await shot('cards','.events-catalog');
   }
   if(route==='index'){
    if(await page.locator('.hero .story-frame').count()) result.errors.push('Story ornament leaked into hero');
    await page.evaluate(()=>{const hero=document.querySelector('.hero');window.scrollTo({top:hero.offsetTop+(hero.offsetHeight-innerHeight)*.72,behavior:'instant'});});
    await page.waitForTimeout(200);
    if([390,1440,1920].includes(width))await shot('hero-expanded');
    for(const selector of ['#menu','#events','#story','#reserve']) {
     await page.locator(selector).first().scrollIntoViewIfNeeded();await page.waitForTimeout(150);await check(selector);
     if([390,1440,1920].includes(width))await shot(selector.slice(1),selector);
    }
    for(const tab of await page.locator('.menu-preview .tabs button').all()){await tab.click();if(!await page.locator('#featured-panel .menu-row').count())result.errors.push('Empty featured tab');}
    await check('featured-tabs');
    await page.locator('[name=name]').fill('بازدید آزمایشی');
    await page.locator('[name=phone]').fill('۰۹۱۲۳۴۵۶۷۸۹');
    await page.locator('[name=date]').fill('2027-01-10');
    await page.locator('[name=time]').fill('18:30');
    await page.locator('#reserve button[type=submit]').click();
    if(!await page.locator('#reserve textarea').isVisible())result.errors.push('Reservation summary failed');
    await page.locator('[name=name]').fill('نام تازه');
    if(await page.locator('#reserve textarea').count())result.errors.push('Stale reservation summary');
    await check('reservation-prepare-reset');
   }
   results.push(result);page.off('pageerror',error);
  }
  await context.close();
 }
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 const page=await context.newPage();await page.goto(`${base}/index.html`);await page.locator('.intro-close').click();
 const reduced=await page.locator('.hero-message').evaluate(el=>getComputedStyle(el).opacity);
 results.push({route:'index',width:390,motion:'reduce',errors:reduced==='1'?[]:['Reduced-motion title hidden']});await context.close();
} finally { await browser.close(); }
await writeFile(path.join(out,'results.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify({cases:results.length,errors:results.filter(r=>r.errors.length),screenshots:results.reduce((n,r)=>n+(r.screenshots?.length||0),0)},null,2));
if(results.some(r=>r.errors.length))process.exitCode=1;
