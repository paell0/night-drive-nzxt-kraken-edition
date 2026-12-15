'use strict';
const NightDrive = (() => {
  const languages = {en:'English', es:'Español', fr:'Français', de:'Deutsch', it:'Italiano', pt:'Português', nl:'Nederlands', pl:'Polski', ru:'Русский', zh:'简体中文'};
  const vehicles = [
    ['countach','Countach',0,'car-sprite.png'],['porsche','911 Turbo',1000,'car-overtake.png'],
    ['f40','F40',2500,'car-overtake-2.png'],['r34','Skyline R34',5000,'r34.svg'],
    ['rx7','RX-7',10000,'rx7.svg'],['nova','Nova GT',25000,'nova.svg'],['pearl','Pearl',50000,'pearl.svg']
  ].map(([id,name,km,file])=>({id,name,km,src:'assets/'+file}));
  const roads=['palms','city','coast','peaks','tunnel'];
  const defaults={lang:'auto',units:'metric',clock:'24',hue:0,city:null,autoCity:true,birthday:'',car:'countach',events:'calm',roads,
    cpu:true,gpu:true,liquid:true,cycle:true,fps:30,calendar:true,music:'road',anyPlayer:false,audio:false,apple:false};
  function normalize(input){
    const c=input && typeof input==='object' ? input : {};
    const out={...defaults};
    for(const k of Object.keys(defaults)) if(typeof defaults[k]==='boolean'&&typeof c[k]==='boolean')out[k]=c[k];
    if(Object.hasOwn(languages,c.lang))out.lang=c.lang;
    if(['metric','imperial'].includes(c.units))out.units=c.units;
    if(['24','12'].includes(c.clock))out.clock=c.clock;
    if(Number.isInteger(c.hue)&&Math.abs(c.hue)<=180)out.hue=c.hue;
    if([15,20,24,30,45,60].includes(c.fps))out.fps=c.fps;
    if(['off','rare','calm','often'].includes(c.events))out.events=c.events;
    if(['off','road','cover'].includes(c.music))out.music=c.music;
    if(vehicles.some(v=>v.id===c.car))out.car=c.car;
    const picked=roads.filter(r=>Array.isArray(c.roads)&&c.roads.includes(r));
    if(picked.length)out.roads=picked;
    if(typeof c.birthday==='string'&&/^\d\d-\d\d$/.test(c.birthday)){
      const [m,d]=c.birthday.split('-').map(Number);
      if(m>=1&&m<=12&&d>=1&&d<=new Date(2000,m,0).getDate())out.birthday=c.birthday;
    }
    const p=c.city;
    if(p&&typeof p.name==='string'&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180){
      const tz=validTimeZone(p.tz);
      out.city={name:p.name.slice(0,90),lat:+p.lat.toFixed(2),lon:+p.lon.toFixed(2),...(tz?{tz}:{})};
    }
    return out;
  }
  function language(c){
    const code=c.lang==='auto'?navigator.language.split('-')[0]:c.lang;
    return Object.hasOwn(languages,code)?code:'en';
  }
  function encode(c){
    return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(normalize(c))))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  }
  function decode(str){
    try{
      if(!str||str.length>4096)return normalize();
      return normalize(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(str.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0)))));
    }catch{return normalize()}
  }
  function read(key,fallback){
    try{return JSON.parse(localStorage.getItem('night-drive:'+key))??fallback}catch{return fallback}
  }
  function write(key,data){
    try{localStorage.setItem('night-drive:'+key,JSON.stringify(data));return true}catch{return false}
  }
  function validTimeZone(tz){
    if(typeof tz!=='string')return null;
    const clean=tz.trim();
    if(!clean||clean.length>64)return null;
    try{new Intl.DateTimeFormat('en-US',{timeZone:clean}).format(new Date());return clean}catch{return null}
  }
  function parseSolarHour(iso){
    if(typeof iso!=='string')return null;
    const m=iso.match(/T(\d\d):(\d\d)/);
    if(!m)return null;
    const h=Number(m[1])+Number(m[2])/60;
    return Number.isFinite(h)&&h>=0&&h<=24?h:null;
  }
  async function currentWeather(lat,lon){
    const url=new URL('https://api.open-meteo.com/v1/forecast');
    url.search=new URLSearchParams({
      latitude:lat,longitude:lon,timezone:'auto',forecast_days:1,
      current:'temperature_2m,weather_code,is_day,wind_speed_10m',
      daily:'sunrise,sunset'
    });
    const response=await fetch(url,{referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
    if(!response.ok)throw Error('Weather unavailable');
    const data=await response.json();
    const w=data.current;
    if(!Number.isFinite(w?.temperature_2m)||!Number.isInteger(w.weather_code))throw Error('Incomplete weather data');
    const timezone=validTimeZone(data.timezone);
    const sunrise=parseSolarHour(data.daily?.sunrise?.[0]);
    const sunset=parseSolarHour(data.daily?.sunset?.[0]);
    const out={...w};
    if(timezone)out.timezone=timezone;
    if(sunrise!==null&&sunset!==null&&sunrise>=1&&sunrise<=11.5&&sunset>=12.5&&sunset<=23.5&&sunset-sunrise>=2){
      out.sunrise=sunrise;out.sunset=sunset;
    }
    return out;
  }
  let tzPromise=null,tzExpires=0;
  function ipTimeZone(){
    if(tzPromise&&Date.now()<tzExpires)return tzPromise;
    try{
      const saved=JSON.parse(sessionStorage.getItem('night-drive:iptz')||'null');
      if(saved&&typeof saved.tz==='string'&&Date.now()<saved.exp){
        tzExpires=saved.exp;
        tzPromise=Promise.resolve(saved.tz);
        return tzPromise;
      }
    }catch{}
    tzExpires=Date.now()+6*3600000;
    tzPromise=fetch('https://get.geojs.io/v1/ip/geo.json',{
      credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(5000)
    }).then(r=>r.ok?r.json():null).then(d=>{
      const tz=typeof d?.timezone==='string'?d.timezone.trim():'';
      if(!tz)return null;
      new Intl.DateTimeFormat('en-US',{timeZone:tz}).format(new Date());
      try{sessionStorage.setItem('night-drive:iptz',JSON.stringify({tz,exp:tzExpires}))}catch{}
      return tz;
    }).catch(()=>null);
    return tzPromise;
  }
  function zonedDate(tz,now=new Date()){
    if(!tz)return now;
    try{
      const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{
        timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',
        hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
      }).formatToParts(now).map(x=>[x.type,Number(x.value)]));
      return new Date(p.year,p.month-1,p.day,p.hour,p.minute,p.second,now.getMilliseconds());
    }catch{return now}
  }
  return {languages,vehicles,roads,defaults,normalize,language,encode,decode,read,write,currentWeather,validTimeZone,ipTimeZone,zonedDate};
})();
if(typeof module!=='undefined')module.exports=NightDrive;
