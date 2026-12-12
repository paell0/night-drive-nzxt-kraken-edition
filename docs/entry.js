// CAM loads the same URL in its settings and LCD windows. Keep the display
// in the top-level window so CAM's injected monitoring callback stays intact.
(async function start(){
  const lcd=new URLSearchParams(location.search).get('kraken')==='1';
  function script(src){
    return new Promise((resolve,reject)=>{
      const element=document.createElement('script');
      element.src=src;
      element.onload=resolve;
      element.onerror=reject;
      document.body.append(element);
    });
  }
  if(!lcd){
    await script('panel.js');
    return;
  }
  window.nzxt ??= {};
  window.nzxt.v1 ??= {};
  let sample;
  const buffer=data=>{sample=data};
  window.nzxt.v1.onMonitoringDataUpdate=buffer;
  try{
    const response=await fetch('display.html');
    if(!response.ok)throw Error('Missing screen');
    const template=new DOMParser().parseFromString(await response.text(),'text/html');
    const screen=template.getElementById('screen');
    if(!screen)throw Error('Invalid screen');
    document.body.className='mode-idle';
    document.body.replaceChildren(screen);
    await script('display.js');
    await script('app.js');
    const handle=window.nzxt.v1.onMonitoringDataUpdate;
    if(sample&&handle!==buffer)handle(sample);
  }catch{
    // A temporary connection failure should not leave the LCD blank.
    setTimeout(()=>location.reload(),6000);
  }
})();
