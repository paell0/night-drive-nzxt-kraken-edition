'use strict';
const $=id=>document.getElementById(id);
const {vehicles,roads,languages,normalize,language,read,write,encode}=NightDrive;
const urlProfile=new URLSearchParams(location.search).get('config')||location.hash.slice(1);
let draft=desktop?normalize(desktop.prefs):urlProfile?NightDrive.decode(urlProfile):normalize(read('prefs',null));
function syncAddress(){
  if(desktop)return;
  const url=new URL(location.href);
  url.searchParams.delete('config');
  url.hash=encode(draft)===encode(NightDrive.defaults)?'':encode(draft);
  if(url.href!==location.href)history.replaceState(null,'',url);
}
// Reuse a city's report across preview reloads when editing colors or scenery.
let forecast;
function previewWeather(lat,lon){
  if(!forecast||forecast.lat!==lat||forecast.lon!==lon||Date.now()>=forecast.expires){
    const request=NightDrive.currentWeather(lat,lon);
    forecast={lat,lon,request,expires:Date.now()+10*60*1000};
    request.catch(()=>{if(forecast?.request===request)forecast=null});
  }
  return forecast.request;
}
function previewTimeZone(){
  if(draft.city)return Promise.resolve(draft.city.tz||null);
  return draft.autoCity?NightDrive.ipTimeZone():Promise.resolve(null);
}
window.previewTimeZone=previewTimeZone;
const km=desktop?desktop.km:Infinity;
let text,locale,delay,version=0;
const form=document.querySelector('form');
const frame=document.querySelector('iframe');
const selects=['lang','units','clock','events','music','car','fps'];
const flags=['cpu','gpu','liquid','cycle','calendar','anyPlayer','audio','apple'];
const names=key=>text[key]||key.toUpperCase();
function options(id,values,value){
  $(id).replaceChildren(...values.map(([key,label,locked])=>{
    const o=new Option(label,key);
    o.disabled=!!locked;return o;
  }));
  $(id).value=value;
}
function checks(group,keys){
  $(group).replaceChildren(...keys.map(k=>{
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';input.id=k;
    input.checked=group==='roads'?draft.roads.includes(k):draft[k];
    label.append(input,names(k));return label;
  }));
}
function days(){
  const m=+$('month').value,day=$('day').value;
  const max=new Date(2000,m,0).getDate();
  options('day',[['',text.day],...Array.from({length:max},(_,i)=>[i+1,i+1])],+day<=max?day:'');
  $('day').disabled=!m;
}
function render(){
  locale=language(draft);text=strings[locale];document.documentElement.lang=locale;
  document.getElementById("tour").href="demo.html?lang="+(locale==="es"?"es":"en");
  for(const node of document.querySelectorAll('[data-t]'))node.textContent=names(node.dataset.t);
  $('edition').textContent=desktop?'WINDOWS':'WEB';
  $('musicOptions').hidden=!desktop;
  options('lang',[['auto',text.auto],...Object.entries(languages)],draft.lang);
  options('units',[['metric',text.metric],['imperial',text.imperial]],draft.units);
  options('clock',[['24',text.h24],['12',text.h12]],draft.clock);
  options('fps',[15,20,24,30,45,60].map(f=>[f,f+' FPS']),draft.fps);
  options('events',['off','rare','calm','often'].map(v=>[v,text[v]]),draft.events);
  options('music',['off','road','cover'].map(v=>[v,text[v]]),draft.music);
  const distUnit=draft.units==='imperial'?' mi':' km';
  const distVal=n=>Math.floor(draft.units==='imperial'?n*0.621371:n).toLocaleString(locale)+distUnit;
  $('mileage').textContent=desktop?distVal(km):'';
  options('car',vehicles.map(v=>[v.id,v.name+(km<v.km?' · '+distVal(v.km):''),km<v.km]),draft.car);
  $('hue').value=draft.hue;
  checks('sensors',['cpu','gpu','liquid','cycle']);checks('roads',roads);
  checks('season',['calendar']);checks('extras',['anyPlayer','audio','apple']);
  const [m,d]=draft.birthday.split('-').map(Number);
  options('month',[['',text.month],...Array.from({length:12},(_,i)=>[i+1,new Date(2000,i,1).toLocaleDateString(locale,{month:'short'})])],m||'');
  days();$('day').value=d||'';
  for(const id of ['month','day','scene','query'])$(id).ariaLabel=text[id]||text[id==='scene'?'roads':'search'];
  $('query').placeholder=text.search;
  $('results').replaceChildren();refresh();
}
function target(isPreview){
  if(!desktop&&!isPreview&&encode(draft)===encode(NightDrive.defaults))return new URL('./',location.href).href;
  const u=new URL('display.html',location.href);
  if(isPreview){u.searchParams.set('preview','1');u.searchParams.set('scene',$('scene').value)}
  if(!desktop||isPreview)u.hash=encode(draft);
  return u.href;
}
function refresh(){
  $('message').textContent=$('status').textContent='';
  $('url').hidden=true;
  $('degrees').textContent=draft.hue+'°';
  document.documentElement.style.setProperty('--preview-hue',draft.hue+'deg');
  $('cycle').disabled=!draft.liquid;
  $('month').disabled=!draft.calendar;
  $('day').disabled=!draft.calendar||!$('month').value;
  $('anyPlayer').disabled=$('apple').disabled=$('audio').disabled=draft.music==='off';
  $('locationOptions').hidden=!!desktop||!!draft.city;
  $('autoCity').checked=draft.autoCity;
  if(!draft.city)forecast=null;
  $('place').hidden=!draft.city;
  $('place').firstElementChild.textContent=draft.city?.name||'';
  options('scene',draft.roads.map(k=>[k,text[k]]),draft.roads.includes($('scene').value)?$('scene').value:draft.roads[0]);
  const basic=!desktop&&!new URL(target(false)).hash;
  $('quick').hidden=!basic;
  $('privacy').hidden=!!desktop||basic;
  $('open').href='nzxt-cam://action/load-web-integration?url='+encodeURIComponent(target(false));
  clearTimeout(delay);
  delay=setTimeout(()=>{
    const next=target(true);
    if(frame.src!==next){frame.src=next}
  },160);
}
function change(e){
  const id=e.target.id;
  if(id==='query')return;
  if(id==='month'){days();$('day').value=$('month').value?'1':''}
  const picked=roads.filter(r=>$(r).checked);
  if(!picked.length){e.target.checked=true;return}
  draft.roads=picked;
  for(const k of flags)draft[k]=$(k).checked;
  for(const k of selects)draft[k]=$(k).value;
  draft.fps=+draft.fps;draft.hue=+$('hue').value;
  draft.birthday=$('month').value&&$('day').value?['month','day'].map(k=>$(k).value.padStart(2,'0')).join('-'):'';
  draft.autoCity=$('autoCity').checked;
  syncAddress();
  if(id==='lang'||id==='units')render();else refresh();
}
form.onchange=change;
$('hue').oninput=change;$('scene').onchange=refresh;
$('query').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('find').click()}};
$('find').onclick=async()=>{
  const q=$('query').value.trim(),seq=++version;
  if(q.length<2){$('results').textContent=text.empty;return}
  $('results').textContent='…';
  try{
    const url=new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.search=new URLSearchParams({name:q,count:5,language:locale});
    const r=await fetch(url,{signal:AbortSignal.timeout(9000)});
    if(!r.ok)throw Error();
    const data=await r.json();if(seq!==version)return;
    $('results').textContent=data.results?.length?'':text.empty;
    for(const place of data.results||[]){
      const button=document.createElement('button');button.type='button';
      button.textContent=[place.name,place.admin1,place.country].filter(Boolean).join(', ');
      button.onclick=()=>{
        draft.city=normalize({city:{name:button.textContent,lat:place.latitude,lon:place.longitude,tz:place.timezone}}).city;
        $('results').replaceChildren();$('query').value='';syncAddress();refresh();
      };
      $('results').append(button);
    }
  }catch{if(seq===version)$('results').textContent=text.error}
};
$('place').lastElementChild.onclick=()=>{draft.city=null;syncAddress();refresh()};
$('reset').onclick=()=>{version++;draft=normalize();syncAddress();$('query').value='';render()};
async function save(){
  draft=normalize(draft);
  if(desktop){
    const r=await fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft)});
    if(!r.ok)throw Error();
  }else{syncAddress();if(!write('prefs',draft))throw Error()}
  $('status').textContent=text.saved;
}
form.onsubmit=async e=>{e.preventDefault();try{await save()}catch{$('status').textContent=text.error}};
$('copy').onclick=async()=>{
  try{await save()}catch{if(desktop){$('message').textContent=text.error;return}}
  try{await navigator.clipboard.writeText(target(false));$('message').textContent=text.copied}
  catch{$('url').value=target(false);$('url').hidden=false;$('url').select()}
};
$('open').onclick=async e=>{
  if(!desktop)return;
  e.preventDefault();
  try{await save();location.href=$('open').href}catch{$('message').textContent=text.error}
};
render();
