'use strict';
const NightDrive = (() => {
  const languages = {en:'English', es:'Español', fr:'Français', de:'Deutsch', it:'Italiano', pt:'Português', nl:'Nederlands', pl:'Polski', ru:'Русский', zh:'简体中文'};
  const vehicles = [
    ['countach','Countach',0,'car-sprite.png'],['porsche','911 Turbo',1000,'car-overtake.png'],
    ['f40','F40',2500,'car-overtake-2.png'],['r34','Skyline R34',5000,'r34.svg'],
    ['rx7','RX-7',10000,'rx7.svg'],['nova','Nova GT',25000,'nova.svg'],['pearl','Pearl',50000,'pearl.svg']
  ].map(([id,name,km,file])=>({id,name,km,src:'assets/'+file}));
  const roads=['palms','city','coast','peaks','tunnel'];
  const defaults={lang:'auto',units:'metric',hue:0,city:null,autoCity:true,birthday:'',car:'countach',events:'calm',roads,
    cpu:true,gpu:true,liquid:true,cycle:true,fps:30,calendar:true,music:'road',anyPlayer:false,audio:false,apple:false};
  function normalize(input){
    const c=input && typeof input==='object' ? input : {};
    const out={...defaults};
    for(const k of Object.keys(defaults)) if(typeof defaults[k]==='boolean'&&typeof c[k]==='boolean')out[k]=c[k];
    if(Object.hasOwn(languages,c.lang))out.lang=c.lang;
    if(['metric','imperial'].includes(c.units))out.units=c.units;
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
    if(p&&typeof p.name==='string'&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180)
      out.city={name:p.name.slice(0,90),lat:+p.lat.toFixed(2),lon:+p.lon.toFixed(2)};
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
  async function currentWeather(lat,lon){
    const url=new URL('https://api.open-meteo.com/v1/forecast');
    url.search=new URLSearchParams({latitude:lat,longitude:lon,current:'temperature_2m,weather_code,is_day,wind_speed_10m'});
    const response=await fetch(url,{referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
    if(!response.ok)throw Error('Weather unavailable');
    const w=(await response.json()).current;
    if(!Number.isFinite(w?.temperature_2m)||!Number.isInteger(w.weather_code))throw Error('Incomplete weather data');
    return w;
  }
  return {languages,vehicles,roads,defaults,normalize,language,encode,decode,read,write,currentWeather};
})();
if(typeof module!=='undefined')module.exports=NightDrive;
