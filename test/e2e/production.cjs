// Production smoke checks: no hooks, no unwanted outbound requests; layout at effective PC sizes.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const file=path.resolve(process.argv[2]||'dist/sortownik.html');
(async()=>{
  const browser=await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {});
  try{
    for(const [width,height] of [[1440,900],[1646,1029],[2880,1800]]){
      const page=await browser.newPage({viewport:{width,height}});
      const errors=[], external=[];
      page.on('pageerror', e=>errors.push(e.message));
      page.on('console', m=>{if(m.type()==='error')errors.push(m.text());});
      await page.addInitScript(()=>{window.__autoConfirm=true;});
      await page.route('**/*',r=>{if(r.request().url().startsWith('http://localhost:5999/'))return r.fulfill({path:file,contentType:'text/html; charset=utf-8'});external.push(r.request().url());return r.abort();});
      await page.goto('http://localhost:5999/index.html');
      await page.waitForSelector('#dlgTitle',{state:'visible'});
      assert.match(await page.locator('#dlgTitle').textContent(),/Witaj/);
      assert.equal(await page.evaluate(()=>typeof window.__app),'undefined');
      await page.keyboard.press('Escape');
      await page.locator('#settingsBtn').click();
      await page.waitForSelector('#stNet');
      assert.equal(await page.locator('#stNet').isChecked(),false);
      assert.equal(await page.locator('#stOcr').isChecked(),false);
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
      assert.equal(overflow,false);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log('Production smoke OK:',width,height);
      await page.close();
    }
    const local=await browser.newPage({viewport:{width:1440,height:900}});
    const fileErrors=[], fileExternal=[];
    local.on('pageerror', e=>fileErrors.push(e.message));
    local.on('console', m=>{if(m.type()==='error')fileErrors.push(m.text());});
    await local.route(/^https?:\/\//,r=>{fileExternal.push(r.request().url());return r.abort();});
    await local.goto(require('node:url').pathToFileURL(file).href);
    await local.waitForSelector('#dlgTitle',{state:'visible'});
    await local.keyboard.press('Escape');
    await local.locator('#settingsBtn').click();
    await local.waitForSelector('#stNet');
    assert.equal(await local.evaluate(()=>isSecureContext&&typeof showDirectoryPicker==='function'),true);
    assert.deepEqual(fileErrors,[]);assert.deepEqual(fileExternal,[]);
    console.log('Production smoke OK: local file://');await local.close();
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
