const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const puppeteer = require('puppeteer-core');
const root = process.env.DESIGN_ROOT || path.resolve(__dirname, '..');
(async () => {
  const browser = await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try {
    for (const theme of ['dark','light']) {
      const page = await browser.newPage();
      await page.setViewport({width:390,height:844});
      await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:theme==='dark'?'light':'dark'},{name:'prefers-reduced-motion',value:'reduce'}]);
      await page.evaluateOnNewDocument(value => {localStorage.setItem('saju_theme',value);localStorage.setItem('theme',value==='dark'?'light':'dark');},theme);
      await page.goto(pathToFileURL(path.join(root,'index.html')).href,{waitUntil:'load'});
      const result = await page.evaluate(() => ({html:getComputedStyle(document.documentElement).backgroundColor,body:getComputedStyle(document.body).backgroundColor,scheme:getComputedStyle(document.documentElement).colorScheme,meta:[...document.querySelectorAll('meta[name="theme-color"]')].filter(m=>!m.media||matchMedia(m.media).matches).map(m=>m.content)}));
      assert.equal(result.html,result.body,`${theme}: root backdrop does not match body`);
      assert.equal(result.scheme,theme,`${theme}: native color scheme is not explicit`);
      assert.ok(result.meta.includes(theme==='dark'?'#121410':'#f6f1ea'),`${theme}: meta follows OS instead of selected theme`);
      await page.click('#themeToggleBtn');
      const flipped=await page.evaluate(()=>({dark:document.documentElement.classList.contains('dark'),body:document.body.classList.contains('dark')}));
      assert.equal(flipped.dark,flipped.body,'theme toggle root and body diverge');
      assert.equal(await page.$$('.lookup-trigger').then(items=>items.length),3,'peer lookup actions must share one component');
      await page.evaluate(() => { if (!document.querySelector('#segGender .active')) document.querySelector('#segGender [data-val="M"]').click(); }); await page.click('#calcBtn');
      const fieldError = await page.$eval('#inBirth',field=>({invalid:field.getAttribute('aria-invalid'),linked:(field.getAttribute('aria-describedby')||'').split(' ').some(id=>document.getElementById(id)?.textContent.trim())}));
      assert.equal(fieldError.invalid,'true','invalid date must expose aria-invalid');
      assert.equal(fieldError.linked,true,'date error must be linked directly to field');
      await page.type('#inBirth','19890319');
      await page.evaluate(() => { if (!document.querySelector('#segGender .active')) document.querySelector('#segGender [data-val="M"]').click(); }); await page.click('#calcBtn');
      await page.waitForSelector('#view-result:not([hidden]) .name');
      assert.match(await page.$eval('#view-result .name',element=>element.textContent),/이 명식/,'unnamed result must have a natural title');
      await page.click('#tab-fortune');
      await page.waitForSelector('.unified-reading');
      assert.doesNotMatch(await page.$eval('#fortuneContent',element=>element.textContent),/이름 없음/,'placeholder name leaked into reading prose');
      await page.close();
    }
    console.log('Design10 presentation UI PASS: explicit selected theme on root/body/meta');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
