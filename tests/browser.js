'use strict';
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fork}=require('node:child_process');
const assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'night-drive-test-'));
fs.copyFileSync('server.js',path.join(root,'server.js'));
fs.cpSync('docs',path.join(root,'docs'),{recursive:true});
const port=20000+Math.floor(Math.random()*20000),base='http://127.0.0.1:'+port;
const child=fork(path.join(root,'server.js'),[],{env:{...process.env,PORT:port,NIGHT_DRIVE_TEST:'1'}});
(async()=>{
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
    const errors=[];
    for(const web of [false,true]){
      const context=await browser.newContext({viewport:{width:1250,height:910},locale:'en-GB'});
      context.setDefaultTimeout(5000);
      context.on('page',p=>p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack.slice(0,350))}));
      if(web)await context.route('**/platform.js',r=>r.fulfill({path:path.resolve('docs/platform.js')}));
      await context.route('https://geocoding-api.open-meteo.com/**',r=>r.fulfill({json:{results:[{name:'London',country:'UK',latitude:51.51,longitude:-.12,timezone:'Europe/London'}]}}));
      const forecasts=[];
      await context.route('https://api.open-meteo.com/**',r=>{
        const latitude=new URL(r.request().url()).searchParams.get('latitude');
        forecasts.push(latitude);
        const snow=latitude==='55.75';
        return r.fulfill({json:{timezone:snow?'Europe/Moscow':'Europe/London',current:{temperature_2m:snow?-5.7:14,weather_code:snow?71:63,is_day:0,wind_speed_10m:5},daily:{sunrise:['2026-12-15T08:05'],sunset:['2026-12-15T15:52']}}});
      });
      let lookups=0;
      await context.route('https://get.geojs.io/**',r=>{
        lookups++;
        return r.fulfill({json:{city:'Paris',latitude:'48.8566',longitude:'2.3522',timezone:'Europe/Paris'}});
      });
      const page=await context.newPage();
      await page.goto(base+'/');
      const support='https://buymeacoffee.com/paell0';
      assert.equal(await page.locator('a.coffee').getAttribute('href'),support);
      const frame=page.frameLocator('iframe');
      await frame.locator('#idle-cpu').getByText('47').waitFor();
      await page.waitForTimeout(800);
      if(process.env.SHOTS&&!web)await page.screenshot({path:'panel.png'});
      if(process.env.SHOTS)await page.screenshot({path:'../'+(web?'web':'desktop')+'-panel.png',fullPage:true});
      if(web){
        assert.equal(await page.evaluate(()=>target(false)),base+'/');
        const dock=frame.locator('.idle-dock');
        const size=await dock.boundingBox();
        await frame.locator('#idle-pill-label').getByText('RAM',{exact:true}).waitFor({timeout:7500});
        await frame.locator('#idle-pill-label').getByText('PUMP',{exact:true}).waitFor({timeout:7500});
        assert.deepEqual(await dock.boundingBox(),size);
        assert.equal(await frame.locator('#idle-cpu').innerText(),'47');
        assert.equal(lookups,1);
        const lcd=await context.newPage();
        const calls=[];
        lcd.on('request',req=>calls.push(req.url()));
        await lcd.goto(base+'/?kraken=1');
        await lcd.waitForFunction(()=>window.nzxt?.v1?.onMonitoringDataUpdate&&document.querySelector('#idle-cpu'));
        assert.equal(await lcd.locator('form, a.coffee').count(),0);
        await lcd.evaluate(()=>window.nzxt.v1.onMonitoringDataUpdate({cpus:[{temperature:42}],gpus:[{name:'GPU',temperature:50}],kraken:{liquidTemperature:29}}));
        await lcd.waitForFunction(()=>document.querySelector('#idle-cpu')?.textContent==='42');
        assert.deepEqual(await lcd.evaluate(()=>['cpu','gpu','pill-val'].map(id=>document.getElementById('idle-'+id).textContent)),['42','50','29°']);
        await lcd.waitForFunction(()=>document.querySelector('#idle-weather-temp').textContent==='14°');
        assert.equal(lookups,2);
        assert(calls.some(url=>url.includes('latitude=48.86&longitude=2.35')));
        calls.length=0;
        await page.uncheck('#autoCity');
        await page.selectOption('#lang','de');
        await page.click('#save');
        await lcd.waitForFunction(()=>document.documentElement.lang==='de'&&document.querySelector('#ambient-canvas'));
        assert(!calls.some(url=>url.includes('/api/')||url.startsWith('https://')));
        assert.equal(lookups,2);
        await lcd.close();
        await page.check('#autoCity');
      }
      const screen=await context.newPage();
      await screen.goto(base+'/display.html');
      await screen.waitForFunction(()=>window.nzxt?.v1?.onMonitoringDataUpdate);
      assert.equal(await screen.locator('#idle-cpu').innerText(),'--');
      const colors=()=>frame.locator('.idle-dock').evaluate(el=>{
        const css=sel=>getComputedStyle(el.ownerDocument.querySelector(sel));
        return [css('.idle-date').color,css('.idle-dock').borderTopColor,css('.idle-dock').backgroundImage,
          css('.idle-ring-outer').boxShadow,css('.idle-label').color,css('.idle-value').textShadow];
      });
      const original=await colors();
      await page.locator('#hue').fill('120');
      await frame.locator('#ambient-canvas[style*="120deg"]').waitFor();
      const tinted=await colors();
      original.forEach((color,i)=>assert.notEqual(tinted[i],color,'theme element '+i));
      await page.selectOption('#lang','zh');
      await page.locator('#city').uncheck();
      await page.selectOption('#scene','coast');
      await page.locator('#gpu').uncheck();
      const before=forecasts.length;
      const ipBefore=lookups;
      await page.route('https://geocoding-api.open-meteo.com/**',r=>r.fulfill({json:{results:[{name:'Moscow',latitude:55.75,longitude:37.62,timezone:'Europe/Moscow'}]}}));
      await page.fill('#query','Moscow');await page.click('#find');await page.click('#results button');
      await frame.locator('#idle-weather-temp').getByText('-6°').waitFor();
      assert.equal(await frame.locator('#idle-weather-icon svg path').getAttribute('d').then(d=>d.startsWith('M12 2v20')),true);
      await page.unroute('https://geocoding-api.open-meteo.com/**');
      await page.fill('#query','London');await page.click('#find');await page.click('#results button');
      await frame.locator('#idle-weather-temp').getByText('14°').waitFor();
      assert.deepEqual(forecasts.slice(before),['55.75','51.51']);
      assert.equal(lookups,ipBefore);
      await page.selectOption('#month','2');await page.selectOption('#day','29');
      await page.selectOption('#events','off');
      await page.selectOption('#fps','24');
      await page.selectOption('#clock','12');
      await frame.locator('#idle-clock').getByText(/\b(AM|PM)$/).waitFor();
      await frame.locator('#ambient-canvas').evaluate(el=>el.ownerDocument.location.reload());
      await frame.locator('#idle-weather-temp').getByText('14°').waitFor();
      assert.equal(forecasts.length,before+2);
      await page.click('#save');
      await page.locator('#status').getByText('已保存').waitFor();
      if(web){
        const url=await page.evaluate(()=>target(false));
        const count=lookups;
        await page.evaluate(()=>localStorage.removeItem('night-drive:prefs'));
        await page.reload();
        await page.locator('#place').getByText('London, UK').waitFor();
        assert.equal(await page.inputValue('#month'),'2');
        assert.equal(await page.inputValue('#day'),'29');
        await screen.goto(url);
        await screen.waitForFunction(()=>document.querySelector('#idle-weather-temp').textContent==='14°');
        assert.deepEqual(await screen.evaluate(()=>[profile.city.name,profile.city.tz,screenTimeZone,screenSolar?.sunrise,profile.clock,profile.birthday]),['London, UK','Europe/London','Europe/London',8+5/60,'12','02-29']);
        assert.equal(lookups,count);
      }
      await screen.waitForFunction(()=>document.documentElement.lang==='zh'&&window.nzxt?.v1);
      await screen.waitForFunction(()=>document.querySelector('#idle-weather-temp').textContent==='14°');
      await screen.evaluate(()=>window.nzxt.v1.onMonitoringDataUpdate({cpus:[{temperature:51,load:.2}],gpus:[{name:'GPU',temperature:45,load:.3}],kraken:{liquidTemperature:31}}));
      assert.equal(await screen.locator('#idle-cpu').innerText(),'51');
      assert.equal(await screen.locator('.idle-dock').evaluate(el=>getComputedStyle(el).borderTopColor),tinted[1]);
      assert.equal(await screen.locator('#idle-gpu-box').isVisible(),false);
      await page.reload();assert.equal(await page.inputValue('#day'),'29');
      for(const lang of await page.locator('#lang option').evaluateAll(nodes=>nodes.map(n=>n.value))){
        await page.selectOption('#lang',lang);
        await page.setViewportSize({width:360,height:800});
        assert(await page.evaluate(()=>document.body.scrollWidth<=360),lang);
      }
      await page.selectOption('#lang','en');
      await page.waitForTimeout(600);
      if(process.env.SHOTS)await page.screenshot({path:'../mobile-panel.png',fullPage:true});
      if(web){
        const tour=await context.newPage();
        const calls=[];
        tour.on('request',req=>calls.push(req.url()));
        for(const lang of ['en','es']){
          await tour.goto(base+'/demo.html?lang='+lang);
          await tour.waitForFunction(()=>typeof document.querySelector('iframe').contentWindow.showScene==='function');
          const lcd=tour.frameLocator('iframe');
          await lcd.locator('#idle-cpu').getByText(/^4[3-9]$/).waitFor();
          await tour.waitForTimeout(780);
          if(process.env.SHOTS)await tour.screenshot({path:'../tour-'+lang+'.png'});
          assert.equal(await tour.locator('html').getAttribute('lang'),lang);
          assert.equal(await lcd.locator('html').getAttribute('lang'),lang);
          assert.equal(await tour.locator('a.coffee').getAttribute('href'),support);
          assert.equal(await tour.locator('a.coffee').innerText(),lang==='es'?'Invítame a un café':'Buy me a coffee');
          await tour.click('#auto');
          const demoDock=lcd.locator('.idle-dock');
          assert.equal(await demoDock.evaluate(el=>getComputedStyle(el).backdropFilter),'none');
          const demoDockSize=await demoDock.boundingBox();
          await tour.waitForTimeout(300);
          assert.deepEqual(await demoDock.boundingBox(),demoDockSize);
          for(const id of ['#roads button','#forward','select option']){
            const n=id==='#forward'?15:await tour.locator(id).count();
            for(let i=0;i<n;i++){
              await tour.evaluate(([id,i])=>{
                const el=document.querySelectorAll(id)[i]||document.querySelector(id);
                if(id==='select option'){el.selected=true;el.parentElement.onchange()}else el.click();
              },[id,i]);
              await tour.waitForTimeout(46);
            }
          }
          await tour.selectOption('#screenMode',{index:1});
          await lcd.locator('#track-title').getByText('Eclipse').waitFor({state:'attached'});
          await tour.selectOption('#eventId',{index:4});
          assert.equal(await tour.locator('#screenMode').evaluate(el=>el.selectedIndex),1);
          await lcd.locator('body.mode-spotify.musical').waitFor();
          // Music must not reset the selected encounter when toggled.
          for(const index of [0,1]){
            await tour.selectOption('#screenMode',{index});
            assert.equal(await tour.locator('#eventId').evaluate(el=>el.selectedIndex),4);
            await lcd.locator(index?'body.mode-spotify':'body.mode-idle').waitFor();
          }
          await tour.locator('#roads button').nth(3).click();
          await lcd.locator('body.mode-spotify.musical').waitFor();
          await tour.setViewportSize({width:370,height:820});
          assert(await tour.evaluate(()=>document.body.scrollWidth<=370));
          if(lang==='es'){
            for(const [scene,label] of [['beach','Playa'],['boardwalk','Paseo marítimo']]){
              await tour.goto(base+'/demo.html?lang=es&coast='+scene);
              await tour.locator('#roads button[aria-pressed=true]').filter({hasText:label}).waitFor();
              await lcd.locator('#idle-clock').getByText(scene==='beach'?'19:12':'22:30').waitFor();
              await tour.selectOption('#sky',{index:4});
              await tour.selectOption('#screenMode',{index:1});
              await lcd.locator('#track-title').getByText('Eclipse').waitFor({state:'attached'});
            }
            await tour.goto(base+'/demo.html?lang=es&holiday=halloween');
            await tour.waitForFunction(()=>document.querySelector('#holiday')?.selectedIndex===3);
            const sky=()=>tour.evaluate(()=>document.querySelector('iframe').contentDocument.querySelector('#ambient-canvas').getContext('2d').getImageData(471,286,1,1).data[0]);
            // A passing palm can cover the sampled pixel for several frames.
            await tour.waitForFunction(()=>document.querySelector('iframe').contentDocument
              .querySelector('#ambient-canvas').getContext('2d').getImageData(471,286,1,1).data[0]>100);
            await tour.goto(base+'/demo.html?lang=es&holiday=october');
            await tour.waitForFunction(()=>document.querySelector('#holiday')?.selectedIndex===7);
            await tour.waitForTimeout(600);
            assert(await sky()<100);
            await tour.selectOption('#holiday',{index:0});
            await tour.waitForTimeout(300);
            assert(await sky()<100);
          }
        }
        assert(!calls.some(url=>url.includes('/api/')||(url.startsWith('https://')&&!url.startsWith('https://get.geojs.io/v1/ip/geo.json'))));
        await tour.close();
      }
      await context.close();
      console.log(web?'Web passed':'Desktop passed');
    }
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    child.kill();
    fs.rmSync(root,{recursive:true,force:true,maxRetries:4});
  }
})().catch(err=>{console.error(err);process.exitCode=1});
