'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const config=require('../docs/config.js');
const strings=vm.runInNewContext(fs.readFileSync('docs/strings.js','utf8')+';strings');
test('the ten translations all cover the same UI',()=>{
  assert.equal(Object.keys(strings).length,10);
  for(const lang of Object.keys(config.languages)){
    assert.deepEqual(Object.keys(strings[lang]),Object.keys(strings.en));
    assert(Object.values(strings[lang]).every(x=>x.trim()));
  }
});
test('a default profile has no city or birthday and disables optional audio and Apple lookups',()=>{
  const c=config.normalize();
  assert.equal(c.city,null);assert.equal(c.birthday,'');assert(!c.apple&&!c.audio);
});
test('UTF-8 web profiles round-trip and invalid settings fall back safely',()=>{
  const valid=config.normalize({lang:'zh',units:'imperial',anyPlayer:true,city:{name:'北京市',lat:39.91,lon:116.4},birthday:'02-29',roads:['coast','peaks']});
  assert.deepEqual(config.decode(config.encode(valid)),valid);
  assert.equal(config.normalize({units:'kelvin'}).units,'metric');
  for(const v of ['04-31','02-30','12-00','00-15',123])assert.equal(config.normalize({birthday:v}).birthday,'');
  assert.deepEqual(config.decode('%%%'),config.defaults);
  assert.deepEqual(config.normalize({lang:'__proto__',car:'../',events:'bad',hue:900,fps:1,city:{name:'Bad',lat:1,lon:-200},roads:[]}),config.defaults);
});
test('each combination of landscapes routes signs to the next enabled destination',()=>{
  const body=fs.readFileSync('docs/display.js','utf8').split('// Map enabled')[1].split('\n').slice(1).join('\n');
  for(let mask=1;mask<32;mask++){
    const roads=config.roads.filter((_,i)=>mask&(1<<i));
    const {cycleLength,segmentAt,nextSign}=vm.runInNewContext(body+';({cycleLength,segmentAt,nextSign})',{NightDrive:config,words:strings.en,isRoad:id=>roads.includes(id)});
    if(mask===31)assert.equal(cycleLength,3600);
    for(let i=0;i<cycleLength*2;i+=47){
      const sign=nextSign(i);
      assert(sign.at>i);
      assert.equal(sign.name,strings.en[segmentAt(sign.at).seg.key]);
    }
  }
});
