'use strict';
const params=new URLSearchParams(location.search);
const demo=params.has('demo') && window.parent!==window;
const preview=demo||(params.has('preview') && window.parent!==window);
const settingsPreview=preview&&!demo;
document.documentElement.classList.toggle('settings-preview',preview);
const local=desktop!==null&&!preview;
const linked=!desktop&&!preview&&params.get('kraken')==='1'&&!params.has('config')&&!location.hash;
const profile=linked?NightDrive.normalize(NightDrive.read('prefs',null)):demo?NightDrive.normalize({lang:params.get('demo')}):local?NightDrive.normalize(desktop.prefs):NightDrive.decode(params.get('config')||location.hash.slice(1).split('?')[0]);
const locale=NightDrive.language(profile);
const words=strings[locale];
document.documentElement.lang=locale;
// Rotate only the decorative palette, leaving alerts and album art intact.
if(profile.hue){
  const filter='hue-rotate('+profile.hue+'deg)';
  document.querySelector('#ambient-canvas').style.filter=filter;
  const root=document.documentElement;
  const style=getComputedStyle(root);
  const keys=Array.from(style).filter(key=>key.startsWith('--tone-'));
  if(keys.length){
    // Sample all colors once using the same hue rotation as the road.
    const swatch=document.createElement('canvas');
    swatch.width=keys.length;
    swatch.height=1;
    const paint=swatch.getContext('2d');
    paint.filter=filter;
    keys.forEach((key,i)=>{
      paint.fillStyle='rgb('+style.getPropertyValue(key)+')';
      paint.fillRect(i,0,1,1);
    });
    const pixels=paint.getImageData(0,0,keys.length,1).data;
    keys.forEach((key,i)=>root.style.setProperty(key,pixels.slice(i*4,i*4+3).join(',')));
  }
}
const installed=local?desktop.installed:NightDrive.read('installed',0)||Date.now();
if(!preview&&!local)NightDrive.write('installed',installed);
const firstDay=new Date(installed);
const isRoad=id=>profile.roads.includes(id);
for(const key of ['cpu','gpu','liquid']){
  if(!profile[key])for(const mode of ['idle','sp','gm']){
    document.getElementById(mode+'-'+key+'-box').hidden=true;
  }
}
document.getElementById('gm-ram').closest('.gm-mini').hidden=!profile.cycle||!profile.liquid;
document.querySelector('.gaming-bottom-pill').hidden=!profile.liquid;
for(const div of document.querySelectorAll('.idle-divider,.gm-divider,.sp-sep,.gm-mini-sep')){
  div.hidden=div.previousElementSibling.hidden||div.nextElementSibling.hidden;
}
for(const group of document.querySelectorAll('.idle-dock,.spotify-temps-card,.gaming-grid')){
  if(!group.querySelector('[id$="-box"]:not([hidden])'))group.hidden=true;
}
for(const el of document.querySelectorAll('.sp-label,.gm-mini-lbl,.idle-label')){
  if(el.textContent==='LÍQ')el.textContent=words.cool;
}
for(const el of document.querySelectorAll('.idle-load,.gm-sub'))el.textContent=words.load+' --%';
// Keep the estimate out of saved profiles and URLs.
const autoWeather=!local&&!preview&&!profile.city&&profile.autoCity;
let screenTimeZone=profile.city?.tz||null;
let screenLat=profile.city&&Number.isFinite(profile.city.lat)?profile.city.lat:null;
let screenSolar=null;
if(settingsPreview&&!screenTimeZone&&typeof parent.previewTimeZone==='function'){
  parent.previewTimeZone().then(tz=>{
    if(tz&&!screenTimeZone){screenTimeZone=tz;window.dispatchEvent(new Event('nd-tz'))}
  }).catch(()=>{});
}
let estimate=null,expires=0;
async function estimateCity(){
  if(estimate&&Date.now()<expires)return estimate;
  const response=await fetch('https://get.geojs.io/v1/ip/geo.json',{
    credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(5000)
  });
  if(!response.ok)return null;
  const {city,latitude,longitude}=await response.json();
  if(typeof city!=='string'||!city.trim()||
     ![latitude,longitude].every(v=>typeof v==='number'||(typeof v==='string'&&v.trim())))return null;
  estimate=NightDrive.normalize({city:{name:city,lat:Number(latitude),lon:Number(longitude)}}).city;
  if(estimate&&Number.isFinite(estimate.lat))screenLat=estimate.lat;
  expires=Date.now()+6*3600000;
  return estimate;
}
async function weatherReport(){
  if(demo)return null;
  const place=profile.city||(autoWeather?await estimateCity():null);
  if(!place)return null;
  const {lat,lon}=place;
  const w=settingsPreview && typeof parent.previewWeather==='function'
    ? await parent.previewWeather(lat,lon)
    : await NightDrive.currentWeather(lat,lon);
  let tzChanged=false;
  if(w.timezone&&w.timezone!==screenTimeZone){
    screenTimeZone=w.timezone;
    tzChanged=true;
  }
  if(Number.isFinite(w.sunrise)&&Number.isFinite(w.sunset)){
    if(!screenSolar||screenSolar.sunrise!==w.sunrise||screenSolar.sunset!==w.sunset){
      screenSolar={sunrise:w.sunrise,sunset:w.sunset};
      tzChanged=true;
    }
  }
  if(tzChanged)window.dispatchEvent(new Event('nd-tz'));
  return {available:true,temp:Math.round(w.temperature_2m),code:w.weather_code,isDay:!!w.is_day,wind:w.wind_speed_10m};
}
if(linked)window.addEventListener('storage',event=>{
  if(event.key==='night-drive:prefs')location.reload();
});
window.addEventListener('hashchange',()=>location.reload());
// Map enabled segments onto the original hour-long artwork timeline.
const durations=[900,900,900,810,90];
let cycleLength=0;
const segments=NightDrive.roads.map((key,i)=>({key,start:[0,900,1800,2700,3510][i],duration:durations[i],i}))
  .filter(s=>isRoad(s.key));
for(const seg of segments){seg.offset=cycleLength;cycleLength+=seg.duration}
function segmentAt(seconds){
  const pos=seconds%cycleLength;
  const seg=segments.find(v=>pos<v.offset+v.duration)||segments[0];
  return {seg,pos:pos-seg.offset,next:segments[(segments.indexOf(seg)+1)%segments.length]};
}
function landscapeTime(seconds){
  const {seg,pos}=segmentAt(seconds);
  return seg.start+pos;
}
function nextSign(seconds){
  const {seg,pos,next}=segmentAt(seconds);
  return {at:seconds+seg.duration-pos,name:words[next.key],code:String(next.i+1).padStart(2,'0')};
}
