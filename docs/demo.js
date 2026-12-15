'use strict';
const $=id=>document.getElementById(id);
const en=new URLSearchParams(location.search).get('lang')!=='es', tx=s=>s.split('|')[en?1:0]||s.split('|')[0];
document.documentElement.lang=en?'en':'es';
$('lead').textContent=tx('Explora la autopista que diseñé para la pantalla de mi refrigeración líquida. Cambia la hora o provoca una tormenta.|Explore the highway I built for my liquid cooler’s display. Change the time or start a storm.');
$('foot').textContent=tx('Datos simulados. Spotify se muestra sin audio. Cada tramo dura 15 minutos en la Kraken. Aquí puedes saltar de uno a otro.|Simulated data. Spotify runs silently. Each stretch lasts 15 minutes on the Kraken. Jump between them here.');
$('routeTitle').textContent=tx('Carretera|Road');$('timeTitle').textContent=tx('Hora del día|Time of day');
$('back').ariaLabel=tx('Anterior|Previous');$('forward').ariaLabel=tx('Siguiente|Next');
const roads=['Palmeras|Palms','Ciudad|City','Playa|Beach','Sierra|Mountains','Túnel|Tunnel','Puente|Bridge','Curvas|Bends','Valle secreto|Hidden valley','Paseo marítimo|Boardwalk'];
const menus={
 sky:['Clima|Weather','Despejado|Clear','Nubes|Clouds','Viento|Wind','Niebla|Fog','Lluvia|Rain','Tormenta|Storm','Nieve|Snow','Tras la lluvia|Wet road'],
 vehicle:['Garaje|Garage','Countach','911 Turbo','F40','Skyline R34','RX-7','Nova GT','Perla|Pearl'],
 screenMode:['Pantalla|Display','Viaje|Drive','Spotify · Ruta|Spotify · Road','Spotify · Portada|Spotify · Cover','Fin de canción|Track ending','Gaming','Aparcamiento|Parked','Sin señal|No signal','CPU caliente|Hot CPU'],
 eventId:['Eventos|Events','Sin evento|None','Pórtico|Road sign','Gasolinera|Gas station','Nitro','Adelantamiento|Overtaking','De frente|Oncoming','Cambio de carril|Lane change','Aurora','Estrellas fugaces|Meteors','Avión|Plane','Satélite|Satellite','Cometa|Comet','OVNI|UFO','Luciérnagas|Fireflies','Deseo|Wish','Destello|Flare','Kilometraje|Mileage','Eclipse total|Total eclipse','Bandada|Birds','Banco de niebla|Mountain mist','Llegada a la ciudad|City approach','Salida del túnel|Tunnel exit'],
 holiday:['Calendario|Calendar','Día normal|Normal day','Navidad|Christmas','Reyes|Three Kings','Halloween · 31 oct|Halloween · Oct 31','Año Nuevo|New Year','Cumpleaños|Birthday','Aniversario|Anniversary','Octubre · Adornos|October · Decorations'],
 session:['Sesión|Session','En marcha|Driving','Arranque|Startup','Bienvenida|Welcome','Reanudar|Resume','Apagado|Shutdown']};
let road=0,seq=0,autoRun=!matchMedia('(prefers-reduced-motion: reduce)').matches,epoch=0,manualTime=false;
const nowLocal=new Date();
let baseYear=nowLocal.getFullYear(),baseMonth=nowLocal.getMonth();
$('day').value=nowLocal.getDate();
$('hours').value=nowLocal.getHours()*60+nowLocal.getMinutes();
const events=['','sign','station','nitro','traffic_overtake','traffic_oncoming','lane','aurora','meteor','plane','sat','comet','ufo','fireflies','wish','flare','km','total','flock','mist','arrival','exit'];
function option(id){return $(id).selectedIndex}
function demoDate(){const d=new Date(baseYear,baseMonth,Number($('day').value));d.setHours(0,Number($('hours').value),0,Date.now()%60000);return d}
$('coffee').textContent=tx('Invítame a un café|Buy me a coffee');
$('settings').textContent=tx('Configurar mi Kraken →|Configure my Kraken →');
$('language').href=en?'?lang=es':'?lang=en';
$('language').textContent=en?'Español':'English';
function renderScene(){
 const d=demoDate();
 $('moon').textContent=tx('Fase lunar|Moon phase');$('dayLabel').textContent=d.toLocaleDateString(en?'en-US':'es-ES',{month:'short',day:'numeric'});$('now').textContent=d.toTimeString().slice(0,5);
 [...$('roads').children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===road)));
 $('screen').contentWindow.showScene?.({time:+d,road,id:events[option('eventId')],m:option('screenMode'),s:option('session'),c:option('sky'),holiday:option('holiday'),vehicle:option('vehicle')});
}
// Road, time, weather, event, display, holiday, session, car
const tour=[[0,Number($('hours').value),0,1],[0,1150,0,20],[1,1150,5],[5,395],[2,1152],[8,1365,7,0,1,0,0,1],[3,1360,0,7],[4,1230,0,21],[6,1120,0,3,0,0,0,2],[0,1310,0,2],[1,1300,0,0,2],[7,1350],[0,1290,6,0,0,1],[2,1190,0,0,5],[0,445,0,0,0,0,1]];
const menuKeys=Object.keys(menus);
function manual(id){
 autoRun=false;
 if(id==='screenMode'&&$('screen').contentWindow.toggleRoadMusic?.(option(id))){
   statusLine(id);
   return;
 }
 if(id==='session'||id==='holiday'||id==='eventId'||id==='screenMode'||id==='roads'||id==='sky'){
   for(const k of ['session','holiday','eventId','screenMode']){
     if(k===id)continue;
     if(k==='screenMode'&&option(k)===1&&['eventId','roads','sky'].includes(id))continue;
     if(k==='eventId'&&id==='screenMode'&&option(id)===1)continue;
     $(k).selectedIndex=0;
   }
   if(id==='eventId'&&option(id)){manualTime=true;if([4,5,7].includes(road))road=0;$('sky').selectedIndex=0;$('hours').value=1330}
   if(id==='eventId'){
    const event=events[option(id)];
    if(event==='flock')$('hours').value=425;
    if(event==='mist')road=3;
    if(event==='arrival')road=0;
    if(event==='exit')road=4;
   }
   if(id==='holiday'){manualTime=true;$('sky').selectedIndex=0;road=0;$('hours').value=1310}
 }
 renderScene();statusLine(id);
}
for(const [id,[label,...list]] of Object.entries(menus)){
 const el=document.createElement('div'),lab=document.createElement('label'),sel=document.createElement('select');
 sel.id=lab.htmlFor=id;lab.className='legend';lab.textContent=tx(label);
 list.forEach(x=>sel.add(new Option(tx(x))));sel.onchange=()=>manual(id);el.append(lab,sel);$('options').append(el);
}
roads.forEach((name,i)=>{const b=document.createElement('button');b.textContent=tx(name);b.onclick=()=>{road=i;manual('roads')};$('roads').append(b)});
function statusLine(id){
 $('counter').textContent=autoRun?String(seq+1).padStart(2,'0')+' / '+tour.length:tx('Manual|Manual');
 const active=id&&menus[id]?id:['session','holiday','eventId','screenMode','sky'].find(k=>option(k));
 $('current').textContent=tx(roads[road])+(active?' · '+$(active).selectedOptions[0].text:'');
 $('auto').textContent=autoRun?tx('Ⅱ  Pausar recorrido|Ⅱ  Pause tour'):tx('▶  Ver recorrido|▶  Play tour');
 $('fill').style.transform='scaleX(0)';
}
function visit(n){
 seq=(n+tour.length)%tour.length;const [r,time,w,e,m,h,s,v]=tour[seq];road=r;$('hours').value=time;
 [w,v,m,e,h,s].forEach((x,i)=>$(menuKeys[i]).selectedIndex=x||0);
 epoch=performance.now();renderScene();statusLine();
}
$('day').oninput=$('hours').oninput=()=>{manualTime=true;manual('hours')};
fetch('https://get.geojs.io/v1/ip/geo.json',{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(5000)})
  .then(r=>r.ok?r.json():null)
  .then(d=>{
    const tz=typeof d?.timezone==='string'?d.timezone.trim():'';
    if(!tz)return;
    const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{
      timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
    }).formatToParts(new Date()).map(x=>[x.type,Number(x.value)]));
    baseYear=p.year;baseMonth=p.month-1;
    const ipMins=p.hour*60+p.minute;
    tour[0][1]=ipMins;
    if(!manualTime){
      $('day').value=p.day;
      if(seq===0){$('hours').value=ipMins;renderScene()}
    }
  }).catch(()=>{});
$('back').onclick=()=>visit(seq-1);$('forward').onclick=()=>visit(seq+1);
$('auto').onclick=()=>{autoRun=!autoRun;if(autoRun)visit(seq);else statusLine()};
$('screen').onload=()=>{
  visit(seq);
  const query=new URLSearchParams(location.search);
  const holidayParam=query.get('holiday');
  const coast=query.get('coast');
  if(!holidayParam&&(coast==='beach'||coast==='boardwalk')){
    manualTime=true;
    road=coast==='boardwalk'?8:2;
    $('hours').value=road===8?1350:1152;
    manual('roads');
  }
  if(holidayParam==='halloween'||holidayParam==='october'){
    $('holiday').selectedIndex=holidayParam==='october'?7:3;
    manual('holiday');
  }
};
$('screen').src='display.html?demo='+document.documentElement.lang;
visit(0);
setInterval(()=>{if(!autoRun||document.hidden)return;const t=(performance.now()-epoch)/8500;if(t>=1)visit(seq+1);else $('fill').style.transform='scaleX('+t+')'},90);
