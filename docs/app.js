(function () {
  'use strict';

  let demoTime=0,demoWeather=null,jump=null;
  const screenDate=()=>demo&&demoTime?new Date(demoTime+Date.now()%60000):(typeof screenTimeZone==='string'&&screenTimeZone?NightDrive.zonedDate(screenTimeZone):new Date());
  const els = {
    idleDate: document.getElementById('idle-date'),
    idleClock: document.getElementById('idle-clock'),
    idleWeatherWrap: document.getElementById('idle-weather-wrap'),
    idleWeatherIcon: document.getElementById('idle-weather-icon'),
    idleWeatherTemp: document.getElementById('idle-weather-temp'),
    idleCpu: document.getElementById('idle-cpu'),
    idleGpu: document.getElementById('idle-gpu'),
    idleCpuLoad: document.getElementById('idle-cpu-load'),
    idleGpuLoad: document.getElementById('idle-gpu-load'),
    idleCpuBox: document.getElementById('idle-cpu-box'),
    idleGpuBox: document.getElementById('idle-gpu-box'),
    idleLiquidBox: document.getElementById('idle-liquid-box'),
    idlePillContent: document.getElementById('idle-pill-content'),
    idlePillIcon: document.getElementById('idle-pill-icon'),
    idlePillLabel: document.getElementById('idle-pill-label'),
    idlePillVal: document.getElementById('idle-pill-val'),

    spCpu: document.getElementById('sp-cpu'),
    spGpu: document.getElementById('sp-gpu'),
    spLiquid: document.getElementById('sp-liquid'),
    spCpuBox: document.getElementById('sp-cpu-box'),
    spGpuBox: document.getElementById('sp-gpu-box'),
    spLiquidBox: document.getElementById('sp-liquid-box'),
    spProgressFill: document.getElementById('sp-progress-fill'),

    gmCpu: document.getElementById('gm-cpu'),
    gmGpu: document.getElementById('gm-gpu'),
    gmCpuBox: document.getElementById('gm-cpu-box'),
    gmGpuBox: document.getElementById('gm-gpu-box'),
    gmCpuBar: document.getElementById('gm-cpu-bar'),
    gmGpuBar: document.getElementById('gm-gpu-bar'),
    gmCpuLoad: document.getElementById('gm-cpu-load'),
    gmGpuLoad: document.getElementById('gm-gpu-load'),
    gmLiquid: document.getElementById('gm-liquid'),
    gmLiquidBox: document.getElementById('gm-liquid-box'),
    gmRam: document.getElementById('gm-ram'),

    afkWeekday: document.getElementById('afk-weekday'),
    afkHours: document.getElementById('afk-hours'),
    afkMins: document.getElementById('afk-mins'),
    afkDateFull: document.getElementById('afk-date-full'),
    afkWeatherPill: document.getElementById('afk-weather-pill'),
    afkWeatherIcon: document.getElementById('afk-weather-icon'),
    afkWeatherTemp: document.getElementById('afk-weather-temp'),

    titleWrap: document.getElementById('title-wrap'),
    artistWrap: document.getElementById('artist-wrap'),
    trackTitle: document.getElementById('track-title'),
    trackArtist: document.getElementById('track-artist'),
    coverA: document.getElementById('cover-a'),
    coverB: document.getElementById('cover-b'),
    coverVideoA: document.getElementById('cover-video-a'),
    coverVideoB: document.getElementById('cover-video-b'),
    spotifyBackdrop: document.getElementById('spotify-backdrop'),
    canvas: document.getElementById('ambient-canvas'),
  };

  const SP_PROG_CIRC = 296.57;     // 2 * pi * 47.2

  let activeCoverSlot = 'a';
  let currentCoverUrl = '';
  let currentVideoUrl = '';
  let activeVideoSlot = 'a';
  let videoCrossfading = false;
  let lastTitleText = '';
  let lastArtistText = '';
  let lastPlayingTimestamp = 0;
  let isSpotifyMode = false;
  let musicTrees=0, firstMusicEvent=false;
  let currentMode = 'idle'; // 'idle' | 'gaming' | 'afk' | 'spotify'
  let spotifyWanted = false;
  let systemIdleSec = 0;
  let systemLocked = false;
  let isGamingActive = false;
  let gamingHighSince = 0;
  let gamingLowSince = 0;
  let simulationLocked = false;

  const AFK_THRESHOLD_SEC = 300; // 5 minutes without mouse/keyboard
  const GAMING_ENTER_MS = 4000;
  const GAMING_EXIT_MS = 8000;

  const timeline = {
    playing: false,
    positionSec: 0,
    durationSec: 0,
    updatedAt: Date.now(),
  };

  const PAUSE_GRACE_MS = 2600;

  // =========================================================
  // 1. NZXT CAM WEB INTEGRATION API + THERMAL & LOAD STATES
  // =========================================================
  function pickPrimaryGpu(gpus) {
    if (!Array.isArray(gpus) || gpus.length === 0) return null;
    if (gpus.length === 1) return gpus[0];

    const integratedPattern = /intel|uhd|iris|radeon\(tm\) graphics|microsoft basic/i;
    const dedicated = gpus.find((g) => g && g.name && !integratedPattern.test(g.name));
    if (dedicated) return dedicated;

    const withTemp = gpus.find((g) => g && typeof g.temperature === 'number');
    return withTemp || gpus[0];
  }

  function formatTemp(val) {
    if (typeof val !== 'number' || Number.isNaN(val)) return '--';
    const v = profile.units === 'imperial' ? (val * 9) / 5 + 32 : val;
    return String(Math.round(v));
  }

  function formatDist(kmVal, decimals = 1) {
    const imp = profile.units === 'imperial';
    const v = imp ? kmVal * 0.621371 : kmVal;
    return v.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + (imp ? ' mi' : ' km');
  }

  function normalizeLoadPct(val) {
    if (typeof val !== 'number' || Number.isNaN(val)) return null;
    const pct = val <= 1 ? val * 100 : val;
    return Math.max(0, Math.min(100, Math.round(pct)));
  }

  function applyThermalClass(el, temp, warmAt, hotAt) {
    if (!el) return;
    const isHot = typeof temp === 'number' && !Number.isNaN(temp) && temp >= hotAt;
    const isWarm = typeof temp === 'number' && !Number.isNaN(temp) && temp >= warmAt && !isHot;
    el.classList.toggle('temp-hot', isHot);
    el.classList.toggle('temp-warm', isWarm);
  }

  // Reactive intensity + bottom pill metrics
  const metricsState = {
    cpuTemp: null,
    gpuTemp: null,
    liquidTemp: null,
    cpuLoad: 0,
    gpuLoad: 0,
    ramPct: null,
    pumpRpm: null,
    heatFactor: 0, // 0 (calm idle) -> 1 (high load / warm)
  };

  function updateHeatFactor() {
    const maxLoad = Math.max(metricsState.cpuLoad || 0, metricsState.gpuLoad || 0) / 100;
    const maxTemp = Math.max(metricsState.cpuTemp || 35, metricsState.gpuTemp || 35);
    const tempNorm = Math.max(0, Math.min(1, (maxTemp - 42) / 40));
    metricsState.heatFactor = Math.max(0, Math.min(1, Math.max(maxLoad, tempNorm)));
  }

  // Bottom Pill Cycling: LÍQUIDO -> RAM -> BOMBA (only metrics with real data)
  const PILL_ICONS = {
    liquid:
      '<svg class="drop-icon" viewBox="0 0 24 24" fill="none">' +
      '<path d="M12 2.75C12 2.75 5.5 10.1 5.5 14.5C5.5 18.09 8.41 21 12 21C15.59 21 18.5 18.09 18.5 14.5C18.5 10.1 12 2.75 12 2.75Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    ram:
      '<svg class="drop-icon" viewBox="0 0 24 24" fill="none">' +
      '<rect x="3" y="7" width="18" height="10" rx="2" stroke="currentColor" stroke-width="2"/>' +
      '<path d="M7 7V4M12 7V4M17 7V4M7 20V17M12 20V17M17 20V17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    pump:
      '<svg class="drop-icon" viewBox="0 0 24 24" fill="none">' +
      '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/>' +
      '<circle cx="12" cy="12" r="2.2" fill="currentColor"/>' +
      '<path d="M12 5.5C14.4 5.5 15.6 7.4 14.5 9.5M18.5 12C18.5 14.4 16.6 15.6 14.5 14.5M12 18.5C9.6 18.5 8.4 16.6 9.5 14.5M5.5 12C5.5 9.6 7.4 8.4 9.5 9.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  };

  let activePillKey = 'liquid';

  function getAvailablePillKeys() {
    const keys = ['liquid'];
    if(!profile.cycle)return keys;
    if (typeof metricsState.ramPct === 'number') keys.push('ram');
    if (typeof metricsState.pumpRpm === 'number' && metricsState.pumpRpm > 0) keys.push('pump');
    return keys;
  }

  let lastPillKey, lastPillValue;
  function showPill(key, label, value) {
    if (lastPillKey !== key) {
      els.idlePillIcon.innerHTML = PILL_ICONS[key];
      els.idlePillLabel.textContent = label;
      lastPillKey = key;
    }
    if (lastPillValue !== value) {
      els.idlePillVal.innerHTML = value;
      lastPillValue = value;
    }
  }

  function renderIdlePill() {
    if (activePillKey === 'ram' && typeof metricsState.ramPct === 'number') {
      showPill('ram', 'RAM', `${metricsState.ramPct}<span class="idle-pill-unit">%</span>`);
      els.idleLiquidBox.classList.remove('temp-warm', 'temp-hot');
      return;
    }

    if (activePillKey === 'pump' && typeof metricsState.pumpRpm === 'number' && metricsState.pumpRpm > 0) {
      const rpmStr = metricsState.pumpRpm >= 1000
        ? `${(metricsState.pumpRpm / 1000).toFixed(1)}k`
        : String(Math.round(metricsState.pumpRpm));
      showPill('pump', words.pump, `${rpmStr}`);
      els.idleLiquidBox.classList.remove('temp-warm', 'temp-hot');
      return;
    }

    activePillKey = 'liquid';
    showPill('liquid', words.cool, `${formatTemp(metricsState.liquidTemp)}<span class="idle-deg">°</span>`);
    applyThermalClass(els.idleLiquidBox, metricsState.liquidTemp, 42, 48);
  }

  function cycleIdlePill() {
    if (isSpotifyMode && !highway) return;
    const keys = getAvailablePillKeys();
    if (keys.length <= 1) return;

    const nextIdx = (keys.indexOf(activePillKey) + 1) % keys.length;
    const nextKey = keys[nextIdx];
    if(preview){
      activePillKey=nextKey;
      renderIdlePill();
      return;
    }
    els.idlePillContent.classList.add('is-swapping');
    setTimeout(() => {
      activePillKey = nextKey;
      renderIdlePill();
      els.idlePillContent.classList.remove('is-swapping');
    }, 340);
  }
  setInterval(cycleIdlePill, 5500);

  function applyLoads(cpuLoadRaw, gpuLoadRaw) {
    const cpuPct = normalizeLoadPct(cpuLoadRaw);
    const gpuPct = normalizeLoadPct(gpuLoadRaw);

    metricsState.cpuLoad = cpuPct !== null ? cpuPct : 0;
    metricsState.gpuLoad = gpuPct !== null ? gpuPct : 0;
    updateHeatFactor();
    updateGamingState();

    showLoad(cpuPct, els.idleCpuLoad, els.gmCpuLoad, els.gmCpuBar);
    showLoad(gpuPct, els.idleGpuLoad, els.gmGpuLoad, els.gmGpuBar);
  }

  function showLoad(percent, idle, gaming, bar) {
    const label = words.load + ' ' + (percent ?? '--') + '%';
    if (idle.textContent !== label) idle.textContent = label;
    if (gaming.textContent !== label) gaming.textContent = label;
    bar.style.width = (percent ?? 0) + '%';
  }

  function updateGamingState() {
    const now = Date.now();
    const isHigh = metricsState.gpuLoad >= 65 || metricsState.cpuLoad >= 80;
    const isLow = metricsState.gpuLoad < 45 && metricsState.cpuLoad < 65;

    if (!isGamingActive) {
      if (isHigh) {
        if (!gamingHighSince) gamingHighSince = now;
        if (now - gamingHighSince >= GAMING_ENTER_MS) {
          isGamingActive = true;
          gamingLowSince = 0;
          evaluateActiveMode();
        }
      } else {
        gamingHighSince = 0;
      }
    } else {
      if (isLow) {
        if (!gamingLowSince) gamingLowSince = now;
        if (now - gamingLowSince >= GAMING_EXIT_MS) {
          isGamingActive = false;
          gamingHighSince = 0;
          evaluateActiveMode();
        }
      } else {
        gamingLowSince = 0;
      }
    }
  }

  function applyTemps(cpu, gpu, liquid) {
    const c = formatTemp(cpu);
    const g = formatTemp(gpu);
    const l = formatTemp(liquid);

    metricsState.cpuTemp = typeof cpu === 'number' && !Number.isNaN(cpu) ? cpu : null;
    metricsState.gpuTemp = typeof gpu === 'number' && !Number.isNaN(gpu) ? gpu : null;
    metricsState.liquidTemp = typeof liquid === 'number' && !Number.isNaN(liquid) ? liquid : null;
    updateHeatFactor();

    els.idleCpu.textContent = c;
    els.idleGpu.textContent = g;

    els.spCpu.textContent = c;
    els.spGpu.textContent = g;
    els.spLiquid.textContent = l;

    els.gmCpu.textContent = c;
    els.gmGpu.textContent = g;
    els.gmLiquid.textContent = l;
    els.gmRam.textContent = typeof metricsState.ramPct === 'number' ? String(metricsState.ramPct) : '--';

    // Subtle thermal color warnings (CPU/GPU: 75 warm, 85 hot; Liquid: 42 warm, 48 hot)
    applyThermalClass(els.idleCpuBox, cpu, 75, 85);
    applyThermalClass(els.spCpuBox, cpu, 75, 85);
    applyThermalClass(els.gmCpuBox, cpu, 75, 85);

    applyThermalClass(els.idleGpuBox, gpu, 75, 85);
    applyThermalClass(els.spGpuBox, gpu, 75, 85);
    applyThermalClass(els.gmGpuBox, gpu, 75, 85);

    applyThermalClass(els.spLiquidBox, liquid, 42, 48);
    applyThermalClass(els.gmLiquidBox, liquid, 42, 48);
    renderIdlePill();
  }

  let sensorTime=0;
  setInterval(()=>{
    if(!settingsPreview && sensorTime && Date.now()-sensorTime>10000){
      handleMonitoringData({});
      sensorTime=0;
      gamingHighSince=gamingLowSince=0;
      isGamingActive=false;
      evaluateActiveMode();
    }
  },1000);
  function handleMonitoringData(data) {
    if(data?.kraken||data?.cpus?.length||data?.gpus?.length)liveCAM=true;
    sensorTime=Date.now();
    metricsState.ramPct=null;
    metricsState.pumpRpm=null;
    if (!data) data={};
    const cpuObj = Array.isArray(data.cpus) && data.cpus[0] ? data.cpus[0] : null;
    const primaryGpu = pickPrimaryGpu(data.gpus);
    const cpu = cpuObj ? cpuObj.temperature : null;
    const gpu = primaryGpu ? primaryGpu.temperature : null;
    const liquid = data.kraken ? data.kraken.liquidTemperature : null;

    if (data.ram && typeof data.ram.totalSize === 'number' && data.ram.totalSize > 0 && typeof data.ram.inUse === 'number') {
      metricsState.ramPct = Math.max(0, Math.min(100, Math.round((data.ram.inUse / data.ram.totalSize) * 100)));
    }
    if (data.kraken) {
      const rpm = data.kraken.pumpSpeed ?? data.kraken.pumpRpm ?? data.kraken.rpm ?? null;
      if (typeof rpm === 'number' && !Number.isNaN(rpm) && rpm > 0) {
        metricsState.pumpRpm = rpm;
      }
    }

    applyTemps(cpu, gpu, liquid);
    applyLoads(cpuObj ? cpuObj.load : null, primaryGpu ? primaryGpu.load : null);
  }

  window.nzxt = window.nzxt || {};
  window.nzxt.v1 = window.nzxt.v1 || {};
  window.nzxt.v1.onMonitoringDataUpdate = handleMonitoringData;

  // =========================================================
  // 2. CLOCK, DATE & LOCAL WEATHER
  // =========================================================

  let lastRenderedMinute = -1;

  function updateClock(now = new Date()) {
    const mins = now.getMinutes();
    if (mins === lastRenderedMinute) return;
    lastRenderedMinute = mins;

    const rawH = now.getHours();
    const is12 = profile.clock === '12';
    const hNum = is12 ? (rawH % 12 || 12) : rawH;
    const hh = is12 ? String(hNum) : String(hNum).padStart(2, '0');
    const mm = String(mins).padStart(2, '0');
    const suffix = is12 ? (rawH >= 12 ? ' PM' : ' AM') : '';
    els.idleClock.textContent = `${hh}:${mm}${suffix}`;
    els.idleDate.textContent = `${now.toLocaleDateString(locale,{weekday:'short'}).toLocaleUpperCase(locale)} ${now.getDate()}`;

    els.afkHours.textContent = String(hNum).padStart(2, '0');
    els.afkMins.textContent = mm;
    els.afkWeekday.textContent = now.toLocaleDateString(locale,{weekday:'long'}).toLocaleUpperCase(locale);
    els.afkDateFull.textContent = now.toLocaleDateString(locale,{day:'numeric',month:'short'}).toLocaleUpperCase(locale);
  }
  updateClock(screenDate());
  setInterval(() => updateClock(screenDate()), 1000);
  window.addEventListener('nd-tz', () => {
    const d = screenDate();
    lastRenderedMinute = -1;
    updateClock(d);
    if (typeof palette === 'function') { tint = palette(d); lastTint = Date.now(); }
  });

  function getWeatherSvg(code, isDay) {
    if (code === 0 || code === 1) {
      if (isDay) {
        return '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="4.5" stroke="currentColor" stroke-width="2"/><path d="M12 2.5V5M12 19V21.5M4.5 12H2M22 12H19.5M5.6 5.6L7.4 7.4M16.6 16.6L18.4 18.4M18.4 5.6L16.6 7.4M7.4 16.6L5.6 18.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';
      }
      return '<svg viewBox="0 0 24 24" fill="none"><path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }
    if ([71,73,75,77,85,86].includes(code)) return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2v20M3 7l18 10M3 17L21 7M9 5l3 3 3-3M9 19l3-3 3 3"/></svg>';
    if (code===45 || code===48) return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 6h13M3 10h18M6 14h13M4 18h12"/></svg>';
    if (code >= 51 && code <= 82) {
      return '<svg viewBox="0 0 24 24" fill="none"><path d="M7 15h10a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 6.8 8.3 3.5 3.5 0 0 0 7 15Z" stroke="currentColor" stroke-width="1.9"/><path d="M9 18l-1 2.5M13 18l-1 2.5M17 18l-1 2.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    }
    if (code >= 95) {
      return '<svg viewBox="0 0 24 24" fill="none"><path d="M7 14h10a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 6.8 7.3 3.5 3.5 0 0 0 7 14Z" stroke="currentColor" stroke-width="1.9"/><path d="M13 14l-2.5 4h2.5l-1.5 3.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" fill="none"><path d="M7 17h10.5a4 4 0 0 0 .4-7.98A5.5 5.5 0 0 0 7.1 10.2 3.5 3.5 0 0 0 7 17Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  const weatherMood = {
    isRaining: false, snow:false, fog:false, wind:0,
    isStorm: false,
    cloudCover: 0, // 0 = clear, 0.45 = partly cloudy, 1.0 = overcast / rain / storm
  };

  async function pollWeather() {
    try {
      const w=demo?demoWeather:await weatherReport();
      if (w && w.available && typeof w.temp === 'number') {
        outdoor=w.temp;
        const iconSvg = getWeatherSvg(w.code, w.isDay);
        els.idleWeatherIcon.innerHTML = iconSvg;
        const wt = formatTemp(w.temp);
        els.idleWeatherTemp.textContent = `${wt}°`;
        els.idleWeatherWrap.classList.remove('is-hidden');

        els.afkWeatherIcon.innerHTML = iconSvg;
        els.afkWeatherTemp.textContent = `${wt}°`;
        els.afkWeatherPill.classList.remove('is-hidden');

        const code = typeof w.code === 'number' ? w.code : 0;
        weatherMood.snow = [71,73,75,77,85,86].includes(code);
        weatherMood.fog = code===45 || code===48;
        weatherMood.wind = Math.max(0,Math.min(80,Number(w.wind)||0));
        weatherMood.isRaining = (code>=51 && code<=67) || (code>=80 && code<=82) || code>=95;
        weatherMood.isStorm = code >= 95;
        if (code === 0 || code === 1) {
          weatherMood.cloudCover = 0;
        } else if (code === 2) {
          weatherMood.cloudCover = 0.45;
        } else {
          weatherMood.cloudCover = 1.0;
        }
      }
    } catch (_) {
      // Ignore transient weather failures
    }
  }
  pollWeather();
  if(!demo&&(profile.city||autoWeather))setInterval(pollWeather,1200000);

  // =========================================================
  // 3. ADAPTIVE ACCENT COLOR FROM ALBUM COVER
  // =========================================================
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 24;
  sampleCanvas.height = 24;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return [h * 360, s, l];
  }

  function setSpotifyAccent(hue, sat, light) {
    albumHue=hue;
    const h = Math.round(hue);
    const s = Math.round(sat * 100);
    const l = Math.round(light * 100);
    const root = document.documentElement.style;
    root.setProperty('--sp-accent', `hsl(${h}, ${s}%, ${l}%)`);
    root.setProperty('--sp-accent-soft', `hsla(${h}, ${s}%, ${l}%, 0.36)`);
    root.setProperty('--sp-accent-glow', `hsla(${h}, ${s}%, ${l}%, 0.78)`);
  }

  function resetSpotifyAccent() {
    albumHue=272;
    for(const key of ['--sp-accent','--sp-accent-soft','--sp-accent-glow']){
      document.documentElement.style.removeProperty(key);
    }
  }

  function extractCoverAccent(img) {
    try {
      sampleCtx.clearRect(0, 0, 24, 24);
      sampleCtx.drawImage(img, 0, 0, 24, 24);
      const data = sampleCtx.getImageData(0, 0, 24, 24).data;

      let bestScore = 0;
      let bestH = 272;
      let bestS = 0.8;
      let bestL = 0.72;

      // 18 hue buckets (20 deg each) to find the dominant vibrant color
      const buckets = Array.from({ length: 18 }, () => ({ weight: 0, hSin: 0, hCos: 0, s: 0, l: 0 }));

      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a < 200) continue;
        const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
        if (s < 0.22 || l < 0.14 || l > 0.88) continue;

        const vibrancy = s * s * (1 - Math.abs(l - 0.52) * 1.25);
        if (vibrancy <= 0.05) continue;

        const idx = Math.floor(h / 20) % 18;
        const rad = (h * Math.PI) / 180;
        const b = buckets[idx];
        b.weight += vibrancy;
        b.hSin += Math.sin(rad) * vibrancy;
        b.hCos += Math.cos(rad) * vibrancy;
        b.s += s * vibrancy;
        b.l += l * vibrancy;
      }

      for (const b of buckets) {
        if (b.weight > bestScore) {
          bestScore = b.weight;
          let angle = (Math.atan2(b.hSin, b.hCos) * 180) / Math.PI;
          if (angle < 0) angle += 360;
          bestH = angle;
          bestS = Math.max(0.62, Math.min(0.92, b.s / b.weight));
          bestL = Math.max(0.64, Math.min(0.78, b.l / b.weight));
        }
      }

      if (bestScore > 0.25) {
        setSpotifyAccent(bestH, bestS, bestL);
      } else {
        resetSpotifyAccent();
      }
    } catch (_) {
      resetSpotifyAccent();
    }
  }

  // =========================================================
  // 4. SMOOTH MARQUEE FOR LONG TITLES / ARTISTS
  // =========================================================
  function updateMarquee(wrap, inner) {
    if (!wrap || !inner) return;
    wrap.classList.remove('is-scrolling');
    inner.style.removeProperty('--scroll-dist');
    inner.style.removeProperty('--scroll-dur');

    requestAnimationFrame(() => {
      const overflow = inner.scrollWidth - wrap.clientWidth;
      if (overflow > 6) {
        const padAllowance = Math.round(wrap.clientWidth * 0.12);
        const dist = overflow + padAllowance;
        const dur = Math.max(7.5, Math.min(20, 4.5 + dist / 26));
        inner.style.setProperty('--scroll-dist', `${dist}px`);
        inner.style.setProperty('--scroll-dur', `${dur.toFixed(1)}s`);
        wrap.classList.add('is-scrolling');
      }
    });
  }

  window.addEventListener('resize', () => {
    if (isSpotifyMode) {
      updateMarquee(els.titleWrap, els.trackTitle);
      updateMarquee(els.artistWrap, els.trackArtist);
    }
  });

  // =========================================================
  // 5. SPOTIFY NOW-PLAYING POLLING & CIRCULAR PROGRESS
  // =========================================================
  let stream=null, lastBeat=0, fadeUntil=0;
  const levels=new Float32Array(12), targets=new Float32Array(12);
  const spectrum=document.getElementById('spectrum'), ring=spectrum.getContext('2d');
  const bars=document.querySelectorAll('.eq-bars span');
  function listen(active) {
    if(stream) stream.close();
    stream=null;
    targets.fill(0); levels.fill(0);
    if(!local||!profile.audio||!active||simulationLocked)return;
    stream=new EventSource('/api/spectrum');
    stream.onmessage=e=>{
      const row=e.data.split(',').map(Number);
      if(row.length===12 && row.every(Number.isFinite)){
        targets.set(row); lastBeat=performance.now();
      }
    };
  }
  function drawSpectrum(ts,dt) {
    if(demo){
      lastBeat=ts;
      for(let i=0;i<12;i++)targets[i]=14+28*(1+Math.sin(ts*.006+i*.83))*(.5+.5*Math.cos(ts*.012+i*.33))**.6+22*(.5+.5*Math.cos(ts*.012))**6;
    }
    if(ts-lastBeat>350) targets.fill(0);
    ring.clearRect(0,0,640,640);
    ring.strokeStyle='rgba(247,237,255,.7)'; ring.lineCap='round';ring.lineWidth=2;
    for(let i=0;i<12;i++)
      levels[i]+=(targets[i]-levels[i])*(1-Math.exp(-dt*(levels[i]<targets[i]?22:6)));
    bars.forEach((bar,i)=>bar.style.transform='scaleY('+(.16+levels[3*i]*.009)+')');
    ring.beginPath();
    for(let i=0;i<96;i++){
      const angle=Math.PI*i/48, band=Math.abs((i%24)-12);
      const power=levels[Math.min(band,11)]/100;
      if(power<.015) continue;
      const x=Math.sin(angle), y=Math.cos(angle), r=294-17*power;
      ring.moveTo(320+294*x,320+294*y); ring.lineTo(320+r*x,320+r*y);
    }
    ring.stroke();
  }
  // Preserve the last decoded frame while swapping the video source.
  const snapshot=document.getElementById('last-frame');
  let releaseFrame;
  function holdFrame(){
    const video=activeVideoSlot==='a'?els.coverVideoA:els.coverVideoB;
    if(!els.spotifyBackdrop.classList.contains('has-video') || video.readyState<2) return;
    const size=Math.min(video.videoWidth,video.videoHeight);
    if(!size) return;
    snapshot.getContext('2d').drawImage(video,(video.videoWidth-size)/2,(video.videoHeight-size)/2,size,size,0,0,640,640);
    snapshot.style.transition='none'; snapshot.style.opacity='1';
    clearTimeout(releaseFrame);
    releaseFrame=setTimeout(()=>{
      snapshot.style.transition='opacity 1.1s ease-in-out'; snapshot.style.opacity='0';
    },120);
  }

  function applyModeClass(nextMode) {
    if (currentMode === nextMode) return;
    currentMode = nextMode;
    isSpotifyMode = nextMode === 'spotify';
    firstMusicEvent=isSong();
    listen(isSpotifyMode);
    if(isSpotifyMode && !highway){activePillKey="liquid";renderIdlePill()}
    fadeUntil=performance.now()+1550;

    document.body.classList.toggle('mode-idle', nextMode === 'idle');
    document.body.classList.toggle('mode-gaming', nextMode === 'gaming');
    document.body.classList.toggle('mode-afk', nextMode === 'afk');
    document.body.classList.toggle('mode-spotify', nextMode === 'spotify');

    if (isSpotifyMode) {
      updateMarquee(els.titleWrap, els.trackTitle);
      updateMarquee(els.artistWrap, els.trackArtist);
      const activeVid = activeVideoSlot === 'a' ? els.coverVideoA : els.coverVideoB;
      if (currentVideoUrl && activeVid.paused) {
        activeVid.play().catch(() => {});
      }
    } else {
      if (!els.coverVideoA.paused) els.coverVideoA.pause();
      if (!els.coverVideoB.paused) els.coverVideoB.pause();
    }
  }

  function evaluateActiveMode() {
    let nextMode = 'idle';
    if (systemLocked) {
      nextMode = 'afk';
    } else if (spotifyWanted) {
      nextMode = 'spotify';
    } else if (systemIdleSec >= AFK_THRESHOLD_SEC && !isGamingActive) {
      nextMode = 'afk';
    } else if (isGamingActive && (profile.cpu||profile.gpu||profile.liquid)) {
      nextMode = 'gaming';
    }
    applyModeClass(nextMode);
  }

  function setMode(spotifyActive) {
    spotifyWanted = Boolean(spotifyActive);
    evaluateActiveMode();
  }

  function resetVideoElement(vid) {
    vid.classList.remove('active');
    try {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    } catch (_) {}
  }

  function clearAnimatedCover() {
    currentVideoUrl = '';
    videoCrossfading = false;
    els.spotifyBackdrop.classList.remove('has-video');
    resetVideoElement(els.coverVideoA);
    resetVideoElement(els.coverVideoB);
  }

  function setAnimatedCover(url) {
    if (!url) {
      if (currentVideoUrl) {holdFrame(); clearAnimatedCover();}
      return;
    }
    if (url === currentVideoUrl) {
      const activeVid = activeVideoSlot === 'a' ? els.coverVideoA : els.coverVideoB;
      if (isSpotifyMode && activeVid.paused) {
        activeVid.play().catch(() => {});
      }
      return;
    }

    holdFrame();
    currentVideoUrl = url;
    videoCrossfading = false;
    activeVideoSlot = 'a';
    els.spotifyBackdrop.classList.remove('has-video');
    els.coverVideoA.classList.remove('active');
    els.coverVideoB.classList.remove('active');

    els.coverVideoA.src = url;
    els.coverVideoA.currentTime = 0;
    els.coverVideoA.load();
    els.coverVideoA.play().catch(() => {});

    // Preload standby buffer for seamless crossfade loop
    els.coverVideoB.src = url;
    els.coverVideoB.currentTime = 0;
    els.coverVideoB.load();
  }

  function bindCoverVideoEvents(vid, slot) {
    vid.addEventListener('playing', () => {
      if (!currentVideoUrl || vid.src !== currentVideoUrl) return;
      if (slot === activeVideoSlot) {
        vid.classList.add('active');
        els.spotifyBackdrop.classList.add('has-video');
      }
    });

    vid.addEventListener('timeupdate', () => {
      if (!isSpotifyMode || !currentVideoUrl || slot !== activeVideoSlot || videoCrossfading) return;
      const dur = vid.duration;
      if (!dur || Number.isNaN(dur) || dur < 2.2) return;

      const fadeLead = Math.min(0.9, dur * 0.22);
      if (dur - vid.currentTime <= fadeLead) {
        const nextSlot = slot === 'a' ? 'b' : 'a';
        const nextVid = nextSlot === 'a' ? els.coverVideoA : els.coverVideoB;
        if (nextVid.readyState >= 2) {
          videoCrossfading = true;
          nextVid.currentTime = 0;
          nextVid.play().then(() => {
            activeVideoSlot = nextSlot;
            nextVid.classList.add('active');
            vid.classList.remove('active');
            setTimeout(() => {
              if (activeVideoSlot === nextSlot) {
                try {
                  vid.pause();
                  vid.currentTime = 0;
                } catch (_) {}
              }
              videoCrossfading = false;
            }, 900);
          }).catch(() => {
            videoCrossfading = false;
          });
        }
      }
    });

    vid.addEventListener('ended', () => {
      if (!currentVideoUrl || slot !== activeVideoSlot) return;
      vid.currentTime = 0;
      vid.play().catch(() => {});
    });

    vid.addEventListener('error', () => {
      if (slot === activeVideoSlot) {
        els.spotifyBackdrop.classList.remove('has-video');
      }
    });
  }

  bindCoverVideoEvents(els.coverVideoA, 'a');
  bindCoverVideoEvents(els.coverVideoB, 'b');

  function setCoverImage(url) {
    if (!url || url === currentCoverUrl) return;
    currentCoverUrl = url;

    const nextSlot = activeCoverSlot === 'a' ? 'b' : 'a';
    const nextImg = nextSlot === 'a' ? els.coverA : els.coverB;
    const prevImg = activeCoverSlot === 'a' ? els.coverA : els.coverB;

    const preload = new Image();
    preload.crossOrigin = 'anonymous';
    preload.onload = () => {
      if(currentCoverUrl!==url) return;
      extractCoverAccent(preload);
      nextImg.src = url;
      nextImg.classList.add('visible');
      prevImg.classList.remove('visible');
      activeCoverSlot = nextSlot;
    };
    preload.onerror=()=>{if(currentCoverUrl===url)currentCoverUrl='';};
    preload.src = url;
  }

  function updateSpotifyProgressBar() {
    if (!isSpotifyMode || !timeline.durationSec || timeline.durationSec <= 0) {
      els.spProgressFill.setAttribute('stroke-dashoffset', String(SP_PROG_CIRC));
      return;
    }
    let elapsed = timeline.positionSec;
    if (timeline.playing) {
      elapsed += Math.max(0, (Date.now() - timeline.updatedAt) / 1000);
    }
    const ratio = Math.max(0, Math.min(1, elapsed / timeline.durationSec));
    const offset = SP_PROG_CIRC * (1 - ratio);
    els.spProgressFill.setAttribute('stroke-dashoffset', offset.toFixed(2));
  }

  function applyNowPlaying(data, immediate = false) {
    const now = Date.now();
    if (data && typeof data.idleSec === 'number') {
      systemIdleSec = data.idleSec;
    }
    if (data && typeof data.isLocked === 'boolean') {
      systemLocked = data.isLocked;
    }

    const hasTrack = Boolean(data && data.title);
    const playing = Boolean(data && data.playing && hasTrack);

    if (playing) {
      lastPlayingTimestamp = now;
      const newTitle = data.title || '';
      const newArtist = data.artist || '';

      if (newTitle !== lastTitleText) {
        lastTitleText = newTitle;
        els.trackTitle.textContent = newTitle;
        updateMarquee(els.titleWrap, els.trackTitle);
      }
      if (newArtist !== lastArtistText) {
        lastArtistText = newArtist;
        els.trackArtist.textContent = newArtist;
        updateMarquee(els.artistWrap, els.trackArtist);
      }

      timeline.playing = true;
      timeline.positionSec = typeof data.positionSec === 'number' ? data.positionSec : 0;
      timeline.durationSec = typeof data.durationSec === 'number' ? data.durationSec : 0;
      timeline.updatedAt = typeof data.timelineUpdatedAt === 'number' ? data.timelineUpdatedAt : now;

      if (data.coverUrl) {
        setCoverImage(data.coverUrl);
      } else if (currentCoverUrl) {
        currentCoverUrl="";
        els.coverA.classList.remove("visible");
        els.coverB.classList.remove("visible");
        resetSpotifyAccent();
      }
      setAnimatedCover(data.animatedCoverUrl || '');
      setMode(true);
    } else {
      timeline.playing = false;
      if (immediate || now - lastPlayingTimestamp > PAUSE_GRACE_MS) {
        setMode(false);
      }
    }
  }

  async function pollSpotify() {
    if (simulationLocked) return;
    try {
      const res = await fetch('/api/now-playing', { cache: 'no-store' });
      if (!res.ok) throw Error();
      const data = await res.json();
      applyNowPlaying(data, false);
    } catch (_) {
      if (Date.now()-lastPlayingTimestamp>12000) setMode(false);
    }
  }

  if(local){pollSpotify();setInterval(pollSpotify,1200)}

  // =========================================================
  // 6. AMBIENT DARK OBSIDIAN & AMETHYST CANVAS + 60FPS LOOP
  // =========================================================
  const ctx = els.canvas.getContext('2d');
  let cw = 640;
  let ch = 640;

  function resizeCanvas() {
    // All projected geometry is in the native 640-square coordinate system.
    cw=ch=640;
    els.canvas.width = cw;
    els.canvas.height = ch;
  }
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  // Deterministic Mulberry32 PRNG for truly organic, non-lattice star placement
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const rand = mulberry32(917630);
  const starField = [];

  // Layer 1: 95 faint deep-space pinpoint stars
  for (let i = 0; i < 95; i++) {
    const x = rand();
    const y = rand() * 0.505;
    // Keep slightly clear of eclipse core
    if (Math.hypot(x - 0.5, y - 0.455) < 0.145) continue;
    starField.push({
      x,
      y,
      r: 0.001 + rand() * 0.0011,
      baseA: 0.14 + rand() * 0.34,
      twinkleSpd: 0.6 + rand() * 1.6,
      phase: rand() * Math.PI * 2,
      hero: false,
      tint: rand() < 0.65 ? '245, 240, 255' : rand() < 0.85 ? '216, 180, 254' : '196, 210, 255',
    });
  }

  // Layer 2: 36 medium crisp twinkling stars
  for (let i = 0; i < 36; i++) {
    const x = 0.05 + rand() * 0.9;
    const y = 0.04 + rand() * 0.45;
    if (Math.hypot(x - 0.5, y - 0.455) < 0.165) continue;
    starField.push({
      x,
      y,
      r: 0.0018 + rand() * 0.0014,
      baseA: 0.42 + rand() * 0.4,
      twinkleSpd: 0.9 + rand() * 2.1,
      phase: rand() * Math.PI * 2,
      hero: false,
      tint: rand() < 0.7 ? '255, 252, 255' : '225, 200, 255',
    });
  }

  // Layer 3: 8 hero jewel stars with subtle 4-point diffraction cross-glints
  for (let i = 0; i < 8; i++) {
    const side = i % 2 === 0 ? 0.11 + rand() * 0.24 : 0.65 + rand() * 0.24;
    const y = 0.11 + rand() * 0.33;
    starField.push({
      x: side,
      y,
      r: 0.0024 + rand() * 0.0012,
      baseA: 0.72 + rand() * 0.25,
      twinkleSpd: 0.8 + rand() * 1.1,
      phase: rand() * Math.PI * 2,
      hero: true,
      tint: i % 3 === 0 ? '255, 255, 255' : '238, 224, 255',
    });
  }

  // Occasional subtle shooting star in the upper sky
  const shootingStar = {
    active: false,
    nextAt: 4.5,
    x: 0.2,
    y: 0.15,
    vx: 0.28,
    vy: 0.11,
    life: 0,
    maxLife: 0.75,
  };

  let lastFrameTs = 0;
  let ambientPhase = 0;
  let smoothHeat = 0;

  // =========================================================
  // RANDOM CINEMATIC EVENTS DIRECTOR (Highway + Sky)
  // =========================================================
  const evt = {
    active: null, // 'nitro' | 'lane' | 'meteor' | 'lightning' | 'flare'
    t: 0,
    dur: 0,
    nextIn: profile.events==="rare"?60:18, // Single unified calm timer shared by ALL events & traffic
    lastType: '',
    // Persistent lane state (-1 = left, 0 = center, 1 = right)
    laneTarget: 0,
    lanePos: 0,
    laneVel: 0,
    laneReturnIn: 0,
    blinkSide: 0,
    // Event-specific params
    side: 1,
    speedBoost: 0,
    lightningPts: [],
    meteors: [],
    flareAngle: -0.7,
  };

  function resetCalmCooldown() {
    // Guaranteed 25–45 seconds of pure tranquil cruising between ANY two happenings
    evt.nextIn=(25+Math.random()*20)*({rare:2.5,calm:1,often:.55,off:Infinity}[profile.events]);
    quietSince=driveTime;
  }

  function generateLightningBolt(startX, startY, endY) {
    const pts = [{ x: startX, y: startY }];
    let cx = startX;
    let cy = startY;
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      cy = startY + ((endY - startY) * i) / steps;
      cx += (Math.random() - 0.5) * 0.055;
      pts.push({ x: cx, y: cy });
    }
    return pts;
  }

  function triggerRandomEvent(force) {
    // Use the next scheduled slot, never restart the cooldown on track changes.
    const arrival=!force && firstMusicEvent;
    if(arrival)firstMusicEvent=false;
    else if(!force&&newEvent())return;
    // Unified pool: ~45% varied traffic car (3 overtake + 3 oncoming), ~55% sky/car event
    const pool = arrival ? ['traffic_overtake','traffic_oncoming'] : ['traffic_overtake', 'traffic_oncoming', 'nitro', 'lane', 'meteor', 'lightning', 'flare'];
    const candidates = pool.filter(p=>p!==evt.lastType && (p!=='lightning'||weatherMood.isStorm) && (p!=='meteor'||(!weatherMood.cloudCover && tint.stars>.3)));
    const pick = force||candidates[Math.floor(Math.random() * candidates.length)];
    evt.lastType = pick;

    if (pick === 'traffic_overtake' || pick === 'traffic_oncoming') {
      const openSides = [-1, 1].filter((s) => s !== evt.laneTarget);
      if (openSides.length > 0) {
        const side = openSides[Math.floor(Math.random() * openSides.length)];
        const isOvertake = pick === 'traffic_overtake';
        const fleet = isOvertake ? overtakeFleet : oncomingFleet;
        let idx = Math.floor(Math.random() * fleet.length);
        if (isOvertake && idx === lastOvertakeIdx) idx = (idx + 1) % fleet.length;
        if (!isOvertake && idx === lastOncomingIdx) idx = (idx + 1) % fleet.length;
        if (isOvertake) lastOvertakeIdx = idx;
        else lastOncomingIdx = idx;

        trafficCars.push({
          type: isOvertake ? 'overtake' : 'oncoming',
          side,
          model: fleet[idx],
          delay:isOvertake && Math.random()<.30 ? 1.2 : 0,
          progress: 0,
          speed: fleet[idx].speed * (0.82 + Math.random() * 0.16),
        });
      }
      return;
    }

    evt.active = pick;
    evt.t = 0;

    if (pick === 'nitro') {
      evt.dur = 3.6;
    } else if (pick === 'lane') {
      evt.dur = 2.6;
      if (evt.laneTarget === 0) {
        evt.side = Math.random() < 0.5 ? -1 : 1;
        evt.blinkSide = evt.side;
        evt.laneReturnIn = 22 + Math.random() * 14;
      } else {
        evt.side = 0;
        evt.blinkSide = -evt.laneTarget;
        evt.laneReturnIn = 0;
      }
    } else if (pick === 'meteor') {
      evt.dur = 4.2;
      const dir = Math.random() < 0.5 ? 1 : -1;
      evt.meteors = Array.from({ length: 5 }, (_, i) => ({
        delay: i * 0.42 + Math.random() * 0.25,
        dur: 0.7 + Math.random() * 0.3,
        x: dir > 0 ? 0.10 + Math.random() * 0.35 : 0.55 + Math.random() * 0.35,
        y: 0.07 + Math.random() * 0.20,
        vx: dir * (0.36 + Math.random() * 0.14),
        vy: 0.13 + Math.random() * 0.08,
      }));
    } else if (pick === 'lightning') {
      evt.dur = 0.75;
      const sx = Math.random() < 0.5 ? 0.18 + Math.random() * 0.18 : 0.64 + Math.random() * 0.18;
      evt.lightningPts = generateLightningBolt(sx, 0.06, 0.48);
    } else if (pick === 'flare') {
      evt.dur = 2.8;
      evt.flareAngle = -Math.PI * (0.2 + Math.random() * 0.6);
    }
  }

  function stepRandomEvents(dtSec) {
    // Smooth lane position interpolation + velocity for realistic suspension body roll
    const prevLane = evt.lanePos;
    evt.lanePos += (evt.laneTarget - evt.lanePos) * Math.min(1, dtSec * 2.2);
    evt.laneVel = dtSec > 0 ? (evt.lanePos - prevLane) / dtSec : 0;

    // Smooth nitro boost ramp
    const targetBoost = (evt.active === 'nitro' && evt.t < evt.dur * 0.78) ? 1.35 : 0;
    evt.speedBoost += (targetBoost - evt.speedBoost) * Math.min(1, dtSec * 3.2);

    if (evt.active) {
      evt.t += dtSec;
      if (evt.active === 'lane' && evt.t >= 0.85) {
        evt.laneTarget = evt.side;
      }
      if (evt.t >= evt.dur) {
        evt.active = null;
        evt.blinkSide = 0;
        resetCalmCooldown();
      }
      return;
    }

    // Never count down or fire anything while a traffic car is on screen
    if (trafficCars.length > 0) return;

    // Gentle auto-return to center lane after cruising calmly in a side lane
    if (evt.laneTarget !== 0) {
      evt.laneReturnIn -= dtSec;
      if (evt.laneReturnIn <= 0) {
        evt.active = 'lane';
        evt.t = 0;
        evt.dur = 2.6;
        evt.side = 0;
        evt.blinkSide = -evt.laneTarget;
        return;
      }
    }

    if(profile.events==='off'||flock>=0||(demo&&!isSong()))return;
    evt.nextIn -= dtSec;
    if (evt.nextIn <= 0) {
      triggerRandomEvent();
    }
  }

  // Unify car sprites into sleek minimalist obsidian-stealth silhouettes while keeping glowing LED lights vivid!
  function buildMinimalCarCanvas(img) {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);

    const src = g.getImageData(0, 0, w, h);
    const out = g.createImageData(w, h);
    const sd = src.data;
    const od = out.data;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const a = sd[i + 3];
        if (a < 24) continue;

        const r = sd[i];
        const gr = sd[i + 1];
        const b = sd[i + 2];
        const maxC = Math.max(r, gr, b);
        const minC = Math.min(r, gr, b);
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
        const lum = (r + gr + b) / 3;

        // Detect outer silhouette edge (2px) for subtle minimalist neon rim
        const aL = x >= 2 ? sd[i - 8 + 3] : 0;
        const aR = x < w - 2 ? sd[i + 8 + 3] : 0;
        const aU = y >= 2 ? sd[i - w * 8 + 3] : 0;
        const aD = y < h - 2 ? sd[i + w * 8 + 3] : 0;
        const isEdge = Math.min(aL, aR, aU, aD) < 100;

        // Preserve emissive LED taillights (vivid magenta/red/cyan) and bright headlights (high lum)
        const isEmissiveLight =
          (sat > 0.36 && maxC > 135) ||   // glowing purple/magenta/red/cyan LEDs
          (lum > 188);                    // bright ice-white headlights & LED cores

        if (isEmissiveLight) {
          od[i] = r;
          od[i + 1] = gr;
          od[i + 2] = b;
          od[i + 3] = a;
        } else if (isEdge) {
          // Clean minimalist amethyst silhouette contour
          od[i] = 178;
          od[i + 1] = 128;
          od[i + 2] = 246;
          od[i + 3] = Math.round(a * 0.72);
        } else {
          // Compress busy bodywork details into a calm, sleek dark obsidian-violet tone
          const tone = Math.pow(lum / 255, 1.45);
          od[i] = Math.round(9 + tone * 34);
          od[i + 1] = Math.round(6 + tone * 20);
          od[i + 2] = Math.round(18 + tone * 58);
          od[i + 3] = a;
        }
      }
    }

    g.putImageData(out, 0, 0);
    return c;
  }

  // High-craft stylized synthwave sprite fleet (unified into minimalist obsidian + neon style)
  function loadSprite(src, extra = {}) {
    const img = new Image();
    const entry = Object.assign({ img, minimal: null, ready: false }, extra);
    img.onload = () => {
      try {
        entry.minimal = buildMinimalCarCanvas(img);
      } catch (_) {
        entry.minimal = img;
      }
      entry.ready = true;
    };
    img.src = src;
    return entry;
  }

  const carSpriteEntry = loadSprite('assets/car-sprite.png');

  const overtakeFleet = [
    loadSprite('assets/car-overtake.png',   { widthMult: 0.60, speed: 0.37, glow: 'rgba(244, 63, 94, 0.52)' }),   // Porsche 911 Turbo
    loadSprite('assets/car-overtake-2.png', { widthMult: 0.62, speed: 0.41, glow: 'rgba(251, 113, 133, 0.52)' }), // Ferrari F40/Testarossa
    loadSprite('assets/car-overtake-3.png', { widthMult: 0.30, speed: 0.52, glow: 'rgba(56, 189, 248, 0.58)' }),  // Cyberbike (fast!)
  ];

  const oncomingFleet = [
    loadSprite('assets/car-oncoming.png',   { widthMult: 0.60, speed: 0.42, beam: 'rgba(224, 231, 255, 0.40)' }), // Skyline GT-R
    loadSprite('assets/car-oncoming-2.png', { widthMult: 0.58, speed: 0.38, beam: 'rgba(255, 252, 240, 0.42)' }), // Classic Porsche 911
    loadSprite('assets/car-oncoming-3.png', { widthMult: 0.63, speed: 0.46, beam: 'rgba(186, 230, 253, 0.44)' }), // Cyber Wedge Diablo
  ];

  // Render our 4 pro-illustrated palm PNGs as silky, backlit obsidian-violet silhouettes (zero sawtooth noise, zero childish shapes!)
  function buildSilkyPalmCanvas(img) {
    const pad = 18;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const c = document.createElement('canvas');
    c.width = w + pad * 2;
    c.height = h + pad * 2;
    const g = c.getContext('2d');

    // Step 1: Create a clean smooth gradient-filled silhouette of the real palm
    const mask = document.createElement('canvas');
    mask.width = w;
    mask.height = h;
    const mg = mask.getContext('2d');
    mg.drawImage(img, 0, 0, w, h);
    mg.globalCompositeOperation = 'source-in';
    const fillGrad = mg.createLinearGradient(0, 0, 0, h);
    fillGrad.addColorStop(0, '#231147');    // soft backlit dark amethyst crown
    fillGrad.addColorStop(0.45, '#130829'); // deep obsidian-violet mid
    fillGrad.addColorStop(1, '#070311');    // abyssal obsidian trunk base
    mg.fillStyle = fillGrad;
    mg.fillRect(0, 0, w, h);

    // Step 2: Draw with a soft, smooth amethyst backlight halo (eliminates all jaggedness!)
    g.save();
    g.shadowColor = 'rgba(192, 132, 252, 0.52)';
    g.shadowBlur = 11;
    g.drawImage(mask, pad, pad);
    g.restore();

    // Subtle crisp top-rim tint pass for clean separation against the dark sky/grid
    g.save();
    g.globalAlpha = 0.88;
    g.drawImage(mask, pad, pad);
    g.restore();

    // Place lights on opaque leaves, never in the gaps between branches.
    const pixels=mg.getImageData(0,0,w,h).data;
    const random=mulberry32(w*17+h);
    // Prefer a lower leaf near the road with room below for the ornament.
    let best=-Infinity;
    for(let i=14;i<80;i+=2){
      const x=Math.floor(w*i/100);
      let y=Math.floor(h*.46);
      while(y>0 && pixels[(y*w+x)*4+3]<170)y--;
      if(y<h*.09||y>=h*.45)continue;
      let gap=0;
      for(let j=1;j<=6;j++){
        for(const dx of [-.045,0,.045]){
          const row=Math.floor(y+h*(.08+j*.033)),col=Math.floor(x+h*dx);
          if(col>=0&&col<w&&pixels[(row*w+col)*4+3]<100)gap++;
        }
      }
      const score=gap+3*y/h-6*Math.abs(i/100-.29);
      if(score>best){best=score;c.hook={u:(x+pad)/c.width,v:(y+pad)/c.height}}
    }
    c.bulbs=[];
    for(let i=0;i<800 && c.bulbs.length<20;i++){
      const x=Math.floor(w*(.07+.86*random())), y=Math.floor(h*(.035+.31*random()));
      if(pixels[(y*w+x)*4+3]<170)continue;
      const u=(x+pad)/c.width,v=(y+pad)/c.height;
      if(c.bulbs.every(b=>Math.hypot(u-b.u,v-b.v)>.074)) c.bulbs.push({u,v});
    }
    return c;
  }

  function palmLights(sprite,left,width,height,t){
    if(!festive || !sprite.bulbs)return;
    const size=Math.min(1.75,Math.max(.7,height*.011));
    const opacity=ctx.globalAlpha;
    ctx.save();
    sprite.bulbs.slice(0,christmas?20:12).forEach(({u,v},i)=>{
      const x=left+width*u,y=(v-1)*height;
      ctx.globalAlpha=opacity*(.84+.16*Math.sin(t*1.3+i*2.7));
      const gold=(kings||christmas)&&i%3===0;
      aura(x,y,size*(christmas?5:3.8),gold?'#ffd998ae':'#dfbbffb8');
      dot(x,y,size,gold?'#ffebba':i%2?'#fffaff':'#ce9fff');
    });
    ctx.restore();
  }

  function loadSilkyPalm(src, extra = {}) {
    const img = new Image();
    const entry = Object.assign({ img, wire: null, ready: false }, extra);
    img.onload = () => {
      try {
        entry.wire = buildSilkyPalmCanvas(img);
      } catch (_) {
        entry.wire = img;
      }
      entry.ready = true;
    };
    img.src = src;
    return entry;
  }

  const palmSprites = [
    loadSilkyPalm('assets/palm-sprite.png', { anchorX: 0.38 }), // 0: Classic curved coastal palm
    loadSilkyPalm('assets/palm-2.png',      { anchorX: 0.48 }), // 1: Twin double palm cluster
    loadSilkyPalm('assets/palm-3.png',      { anchorX: 0.50 }), // 2: Tall fuller royal palm
    loadSilkyPalm('assets/palm-4.png',      { anchorX: 0.12 }), // 3: Wind-swept arched coconut palm
  ];

  // 6 distinct silky backlit palm profiles
  const palmProfiles = [
    { idx: 0, hMult: 1.00, wMult: 1.00, tilt: 0.00, cluster: false },
    { idx: 1, hMult: 1.04, wMult: 1.02, tilt: 0.00, cluster: false },
    { idx: 2, hMult: 1.14, wMult: 0.92, tilt: 0.02, cluster: false },
    { idx: 3, hMult: 1.00, wMult: 1.02, tilt: 0.00, cluster: false },
    { idx: 2, hMult: 0.78, wMult: 1.15, tilt: -0.05, cluster: false },
    { idx: 1, hMult: 1.02, wMult: 1.00, tilt: 0.03, cluster: true },
  ];

  // Relaxed, well-spaced asymmetric palm boulevard (10 palms: 5 left + 5 right, 6 distinct profiles)
  // f runs 0 -> 1.28 so palms glide completely past the circular edge before respawning (zero pop!)
  const PALM_MAX_F = 1.28;
  const PALM_SLOTS = 10;
  const palmInstances = Array.from({ length: PALM_SLOTS }, (_, i) => ({
    slot:i, side: i % 2 === 0 ? -1 : 1,
    f: ((i / PALM_SLOTS) + (i % 2 === 0 ? 0.01 : 0.055)) * PALM_MAX_F,
    profile: i % palmProfiles.length,
    heightScale: 0.90 + ((i * 37) % 100) / 100 * 0.22,
    extraOffset: ((i * 53) % 100) / 100 * 0.042,
  }));

  // Calm single-vehicle traffic pool (varied across all 6 models, never saturated)
  const trafficCars = [];
  let lastOvertakeIdx = -1;
  let lastOncomingIdx = -1;

  function stepTrafficAndPalms(dtSec) {
    const roadSpeed = 0.115 * (1 + smoothHeat * 0.4 + evt.speedBoost * 1.45);

    // Advance palms independently all the way off-screen before respawning at horizon
    for (const p of palmInstances) {
      p.f += dtSec * roadSpeed;
      if (p.f >= PALM_MAX_F) {
        p.f -= PALM_MAX_F;
        // Reserve a fresh slot only after its previous tree has left the screen.
        p.roadside = evt.site === p && (evt.active==='station'||evt.active==='sign');
        p.profile = Math.floor(Math.random() * palmProfiles.length);
        p.heightScale = 0.88 + Math.random() * 0.26;
        p.extraOffset = Math.random() * 0.045;
      }
    }

    // Release the event when the whole roadside object has cleared the circle.
    if(evt.site?.roadside && plotPosition(evt.site)>=(evt.active==='sign'?1.22:.93) && (evt.active==='station'||evt.active==='sign')){
      evt.active=null;
      evt.site=null;
      resetCalmCooldown();
    }

    // Advance active traffic vehicle and start full calm cooldown once it leaves
    for (let i = trafficCars.length - 1; i >= 0; i--) {
      const c = trafficCars[i];
      if(c.delay>0){c.delay-=dtSec;continue}
      c.progress += dtSec * c.speed * (1 + evt.speedBoost * 0.35);
      if (c.progress >= 1) {
        trafficCars.splice(i, 1);
        resetCalmCooldown();
      }
    }
  }

  // Pre-rendered organic wispy FBM night-cloud strata (realistic backlit overcast sky, zero cartoon lumps!)
  function hash2D(x, y) {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  }
  function valueNoise2D(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2D(ix, iy);
    const b = hash2D(ix + 1, iy);
    const c = hash2D(ix, iy + 1);
    const d = hash2D(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function cloudFbm(x, y) {
    let v = 0;
    let amp = 0.52;
    for (let i = 0; i < 4; i++) {
      v += amp * valueNoise2D(x, y);
      x = x * 2.04 + 13.7;
      y = y * 2.04 - 7.3;
      amp *= 0.5;
    }
    return v;
  }

  function buildWispyCloudStrip(seedOffset, widthPx, heightPx) {
    const c = document.createElement('canvas');
    c.width = widthPx;
    c.height = heightPx;
    const g = c.getContext('2d');
    const img = g.createImageData(widthPx, heightPx);
    const d = img.data;

    for (let y = 0; y < heightPx; y++) {
      const ny = y / heightPx;
      // Soft vertical envelope: denser in upper-mid sky, feathered to 0 at top & bottom
      const vEnv = Math.sin(Math.pow(ny, 0.85) * Math.PI);
      for (let x = 0; x < widthPx; x++) {
        // Horizontally tileable angle mapping so the cloud bank loops seamlessly forever!
        const ang = (x / widthPx) * Math.PI * 2;
        const tx = Math.cos(ang) * 1.45 + seedOffset;
        const tz = Math.sin(ang) * 1.45 + seedOffset * 0.7;
        const n = cloudFbm(tx + ny * 0.5, ny * 3.2 + tz * 0.65);

        const density = Math.max(0, (n - 0.44) * 2.35) * vEnv;
        if (density <= 0.01) continue;

        // Subtle eclipse under-lighting on the lower wisps of the cloud bank
        const rim = Math.max(0, Math.min(1, ny * 1.35)) * Math.max(0, 1 - density * 0.85);
        const idx = (y * widthPx + x) * 4;
        d[idx] = Math.round(14 + rim * 120);
        d[idx + 1] = Math.round(8 + rim * 68);
        d[idx + 2] = Math.round(32 + rim * 175);
        d[idx + 3] = Math.min(235, Math.round(density * 225));
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  const cloudLayerFar = buildWispyCloudStrip(3.1, 256, 96);
  const cloudLayerNear = buildWispyCloudStrip(11.7, 256, 96);

  function drawSkyClouds(t, cover, lightningFlash) {
    if (cover <= 0.02) return;
    const horY = ch * 0.495;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, cw, horY);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;

    const layers = [
      { img: cloudLayerFar,  spd: 0.012, y: ch * 0.02, h: horY * 0.88, alpha: 0.72 * cover },
      { img: cloudLayerNear, spd: 0.021, y: ch * 0.08, h: horY * 0.86, alpha: (cover < 0.7 ? 0.35 : 0.82) * cover },
    ];

    for (const L of layers) {
      const tileW = cw * 1.35;
      const offset = ((t * L.spd) % 1) * tileW;
      ctx.globalAlpha = Math.min(0.95, L.alpha);
      ctx.drawImage(L.img, -offset, L.y, tileW, L.h);
      ctx.drawImage(L.img, tileW - offset - 1, L.y, tileW, L.h);

      // Brief internal amethyst flash illuminating cloud wisps during lightning
      if (lightningFlash > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = Math.min(0.7, lightningFlash * 0.55 * cover);
        ctx.drawImage(L.img, -offset, L.y, tileW, L.h);
        ctx.drawImage(L.img, tileW - offset - 1, L.y, tileW, L.h);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function drawStarfield(t, dtSec) {
    // Hide stars completely when overcast/rainy; dim them when partly cloudy
    if (weatherMood.cloudCover >= 0.9) return;
    const starVis = tint.stars*(1 - weatherMood.cloudCover * 0.75);
    const horY = ch * 0.495;

    seasonalStars(t,starVis);
    for (let i = 12; i < starField.length; i++) {
      const s = starField[i];
      const px = s.x * cw;
      const py = s.y * ch;
      if (py > horY - ch * 0.015) continue;

      const twinkle = 0.48 + 0.52 * Math.sin(t * s.twinkleSpd * 1.7 + s.phase);
      // Soft atmospheric fade right near the horizon
      const horFade = py > horY - ch * 0.09 ? Math.max(0, (horY - py) / (ch * 0.09)) : 1;
      const a = Math.min(0.98, s.baseA * twinkle * horFade * starVis);
      if (a <= 0.02) continue;

      const r = Math.max(0.7, s.r * cw);

      if (s.hero) {
        // Soft halo + delicate 4-point optical diffraction glint
        const halo = ctx.createRadialGradient(px, py, 0, px, py, r * 4.5);
        halo.addColorStop(0, `rgba(${s.tint}, ${a.toFixed(3)})`);
        halo.addColorStop(0.35, `rgba(216, 180, 254, ${(a * 0.35).toFixed(3)})`);
        halo.addColorStop(1, 'rgba(139, 92, 246, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(px, py, r * 4.5, 0, Math.PI * 2);
        ctx.fill();

        const spike = r * (3.6 + twinkle * 2.2);
        ctx.save();
        ctx.strokeStyle = `rgba(${s.tint}, ${(a * 0.65).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.7, cw * 0.0012);
        ctx.beginPath();
        ctx.moveTo(px - spike, py);
        ctx.lineTo(px + spike, py);
        ctx.moveTo(px, py - spike);
        ctx.lineTo(px, py + spike);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = `rgba(${s.tint}, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Rare silky shooting star
    if (evt.active || special || trafficCars.length || parked || weatherMood.cloudCover || tint.stars<.3) {shootingStar.active=false;return;}
    if (!shootingStar.active) {
      if (t >= shootingStar.nextAt) {
        const fromLeft = Math.random() > 0.45;
        shootingStar.active = true;
        shootingStar.life = 0;
        shootingStar.maxLife = 0.65 + Math.random() * 0.35;
        shootingStar.x = fromLeft ? 0.14 + Math.random() * 0.25 : 0.62 + Math.random() * 0.24;
        shootingStar.y = 0.10 + Math.random() * 0.18;
        shootingStar.vx = (fromLeft ? 1 : -1) * (0.34 + Math.random() * 0.16);
        shootingStar.vy = 0.12 + Math.random() * 0.09;
      }
    } else {
      shootingStar.life += dtSec;
      const p = shootingStar.life / shootingStar.maxLife;
      if (p >= 1) {
        shootingStar.active = false;
        shootingStar.nextAt = t + 6 + Math.random() * 7;
      } else {
        const headX = (shootingStar.x + shootingStar.vx * shootingStar.life) * cw;
        const headY = (shootingStar.y + shootingStar.vy * shootingStar.life) * ch;
        const tailLen = cw * 0.085;
        const spd = Math.hypot(shootingStar.vx, shootingStar.vy);
        const tailX = headX - (shootingStar.vx / spd) * tailLen;
        const tailY = headY - (shootingStar.vy / spd) * tailLen;
        const fade = Math.sin(p * Math.PI);

        const sg = ctx.createLinearGradient(tailX, tailY, headX, headY);
        sg.addColorStop(0, 'rgba(216, 180, 254, 0)');
        sg.addColorStop(0.7, `rgba(216, 180, 254, ${(fade * 0.45).toFixed(3)})`);
        sg.addColorStop(1, `rgba(255, 255, 255, ${(fade * 0.92).toFixed(3)})`);
        ctx.strokeStyle = sg;
        ctx.lineWidth = Math.max(1.2, cw * 0.0024);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(headX, headY);
        ctx.stroke();
      }
    }
  }

  // Hour, zenith, horizon, reflected light, star visibility. Interpolate in local time.
  const dayKeys = [
    [0,0x020107,0x0e0621,0x9864ec,1], [5.5,0x020107,0x0e0621,0x9864ec,1],
    [7,0x130c28,0x894970,0xffbbd9,.44], [8,0x201438,0x976492,0xffcee6,.22],
    [10,0x1a1334,0x73669e,0xeee7ff,.07], [17.5,0x1a1334,0x73669e,0xeee7ff,.07],
    [19.5,0x170b2d,0x994969,0xffb982,.35], [21,0x030208,0x130829,0xd8b4fe,1],
    [23,0x030208,0x130829,0xd8b4fe,1], [24,0x020107,0x0e0621,0x9864ec,1]
  ];
  const ease = x => { x=Math.min(1,Math.max(0,x)); return x*x*(3-2*x); };
  // Bright stars in Orion, Leo, the Summer Triangle and Great Square.
  // J2000 positions and apparent magnitudes from Hipparcos via D3-Celestial.
  const catalogue=[[88.7929,7.4071,0.45],[81.2828,6.3497,1.64],[83.0017,-0.2991,2.25],[84.0534,-1.2019,1.69],[85.1897,-1.9426,1.74],[78.6345,-8.2016,0.18],[86.9391,-9.6696,2.07],[152.093,11.9672,1.36],[154.9931,19.8415,2.01],[168.5271,20.5237,2.56],[177.2649,14.5721,2.14],[154.1726,23.4173,3.43],[148.1909,26.007,3.88],[146.4628,23.7743,2.97],[168.56,15.4296,3.33],[-80.7653,38.7837,0.03],[-62.3042,8.8683,0.76],[-49.642,45.2803,1.25],[-13.8098,15.2053,2.49],[-19.2494,30.2212,2.93],[3.309,15.1836,2.83],[2.0969,29.0904,2.07]];
  let skyMinute=-1, visibleStars=[];
  function seasonalStars(t,visibility){
    if(visibility<.2)return;
    const ms=skyClock(),minute=Math.floor(ms/60000);
    if(minute!==skyMinute){
      skyMinute=minute;visibleStars=[];
      const rad=Math.PI/180,lat=(profile.city?.lat??estimate?.lat??45)*rad;
      const sidereal=(280.46061837+360.98564736629*(ms/86400000-10957.5)+(profile.city?.lon??estimate?.lon??0))%360;
      for(const [ra,dec,mag] of catalogue){
        const h=(sidereal-ra)*rad,d=dec*rad;
        const up=Math.sin(lat)*Math.sin(d)+Math.cos(lat)*Math.cos(d)*Math.cos(h);
        if(up<.04)continue;
        const west=Math.cos(d)*Math.sin(h),south=Math.sin(lat)*Math.cos(d)*Math.cos(h)-Math.cos(lat)*Math.sin(d);
        const x=320+Math.atan2(west,south)*188,y=311-Math.asin(up)*188;
        if(x>0&&x<640)visibleStars.push([x,y,1.58-mag*.22,ease(up*5)]);
      }
    }
    ctx.save();
    for(const [x,y,r,a] of visibleStars){
      ctx.globalAlpha=visibility*a*(.73+.12*Math.sin(t*.8+x));
      if(r>1.12)aura(x,y,6,'#cfb8ff88');
      dot(x,y,r,'#eee4ff');
    }
    ctx.restore();
  }
  function skyClock(){return demo?+screenDate():Date.now()}
  let highBeam=0, flock=-1, lastFlock=-1;
  function morning(t,dt){
    const ms=skyClock(),period=Math.floor(ms/240000);
    if(!demo&&period!==lastFlock){
      lastFlock=period;
      const hour=new Date(ms).getHours();
      if(profile.events!=="off"&&hour>=6&&hour<9&&mulberry32(period)()<.24&&!evt.active&&!trafficCars.length&&!weatherMood.cloudCover&&!arch&&!special&&!parked){flock=0;evt.nextIn=Math.max(evt.nextIn,25)}
    }
    if(flock<0)return;
    flock+=dt/21;
    if(flock>1||weatherMood.cloudCover||arch){flock=-1;return}
    ctx.save();ctx.globalAlpha=.6*ease(flock*5)*ease((boot-4)/2)*ease((1-flock)*5);
    for(let i=0;i<5;i++){
      const x=52+530*flock-16*Math.ceil(i/2),y=202-54*flock+(i%2?1:-1)*Math.ceil(i/2)*7;
      const wing=3*Math.sin(16*t+i*1.6);
      ctx.beginPath();ctx.moveTo(x-5,y-wing);ctx.quadraticCurveTo(x-2,y-2,x,y+1);
      ctx.quadraticCurveTo(x+2,y-2,x+5,y-wing);ctx.strokeStyle='#170e2b';ctx.lineWidth=1.35;ctx.stroke();
    }
    ctx.restore();
  }
  function beacon(t,route,y){
    const strength=route.coast*(1-bridgeAlpha)*(1-secret)*(1-parked);
    if(strength<=0)return;
    ctx.save();ctx.translate(477,y);ctx.globalAlpha=strength;
    const swing=Math.sin(t*.54), reach=160*swing;
    if(tint.stars>.2){
      ctx.save();ctx.globalAlpha*=.18*tint.stars*Math.abs(swing);
      const ray=ctx.createLinearGradient(0,-39,reach,-55);
      ray.addColorStop(0,'#ffe5f9');ray.addColorStop(1,'#cab6ff00');
      ctx.fillStyle=ray;ctx.beginPath();ctx.moveTo(0,-41);ctx.lineTo(reach,-78);
      ctx.lineTo(reach,-32);ctx.lineTo(0,-37);ctx.fill();ctx.restore();
    }
    ctx.fillStyle='#100922';ctx.strokeStyle='#8866a2';ctx.lineWidth=1.1;
    ctx.beginPath();ctx.moveTo(-44,0);ctx.lineTo(-18,-5);ctx.lineTo(-7,-6);ctx.lineTo(-4,-35);ctx.lineTo(4,-35);ctx.lineTo(7,-6);ctx.lineTo(27,-4);ctx.lineTo(45,0);ctx.closePath();ctx.fill();ctx.stroke();
    line(-6,-35,6,-35,'#b390d3',1.5);line(-4,-43,4,-43,'#a781cb',1.4);
    aura(0,-39,10+4*Math.cos(t*.54),'#ffe3fdad');dot(0,-39,2,'#fff0dc');ctx.restore();
  }
  function mountainMist(t,route,y){
    const phase=(driveTime%116)/116;
    const strength=route.peaks*(1-arch)*ease(phase*12)*ease((.28-phase)*10);
    if(strength<=0||weatherMood.fog)return;
    ctx.save();ctx.globalAlpha=.25*strength;ctx.translate(0,y-18+phase*197);ctx.scale(1,.21+phase*.54);
    for(let i=0;i<3;i++)aura(94+i*225+55*Math.sin(.28*t+i),i*9,205,'#d7c6f6cc');
    ctx.restore();
  }
  // Bake the feathered edges once, then shear the light along the road.
  const beamTexture=document.createElement('canvas');
  beamTexture.width=88;beamTexture.height=90;
  {
    const g=beamTexture.getContext('2d');
    for(let i=0;i<90;i++){
      const p=i/90,r=42-32*p;
      const soft=g.createLinearGradient(44-r,0,44+r,0);
      soft.addColorStop(0,'#c4caff00');soft.addColorStop(.5,'#c4caff');soft.addColorStop(1,'#c4caff00');
      g.globalAlpha=ease(p*3)*ease((1-p)*2);g.fillStyle=soft;g.fillRect(0,i,88,1);
    }
  }
  function headlights(route,dt){
    const traffic=trafficCars.some(c=>c.type==='oncoming');
    const target=traffic||weatherMood.fog||weatherMood.isRaining?0:ease((tint.stars-.42)*2)*(1-route.city)*(1-arch)*(1-parked)*speed();
    highBeam+=(target-highBeam)*(1-Math.exp(-dt*(target<highBeam?14:1.55)));
    if(highBeam<.01)return;
    ctx.save();ctx.globalCompositeOperation='screen';ctx.globalAlpha=.145*highBeam;
    for(const side of [-1,1]){
      const near=320+turn(.29)+evt.lanePos*70+side*22;
      const far=320+turn(.045)+evt.lanePos*27+side*18;
      ctx.save();ctx.transform(1,0,(near-far)/90,1,far,320);
      ctx.drawImage(beamTexture,-44,0);ctx.restore();
    }
    ctx.restore();
  }
  // One seam every four grid cycles. The rear axle crosses at the sprite's contact patch.
  function jointPhase(t){return (t*.34%4)-.56}
  function compression(t,carH){
    const u=(jointPhase(t)-((640*(.642-.495)+.48*carH)/323.2)**(1/2.15))/.34;
    return u>0&&u<1?2.6*Math.exp(-5*u)*Math.sin(17*u)*(1-parked):0;
  }


  function solarKeys() {
    if (demo || typeof screenSolar !== 'object' || !screenSolar) return dayKeys;
    const sr = screenSolar.sunrise, ss = screenSolar.sunset;
    const pre = Math.max(.25, sr - 1.5);
    const morn = Math.min(sr + 1, (sr + ss) / 2 - .5);
    const dayStart = Math.min(sr + 2.5, (sr + ss) / 2 - .1);
    const dayEnd = Math.max(ss - 1.8, (sr + ss) / 2 + .1);
    const post = Math.min(23.75, ss + 1.5);
    return [
      [0,0x020107,0x0e0621,0x9864ec,1], [pre,0x020107,0x0e0621,0x9864ec,1],
      [sr,0x130c28,0x894970,0xffbbd9,.44], [morn,0x201438,0x976492,0xffcee6,.22],
      [dayStart,0x1a1334,0x73669e,0xeee7ff,.07], [dayEnd,0x1a1334,0x73669e,0xeee7ff,.07],
      [ss,0x170b2d,0x994969,0xffb982,.35], [post,0x030208,0x130829,0xd8b4fe,1],
      [24,0x020107,0x0e0621,0x9864ec,1]
    ];
  }

  function palette(now) {
    const keys=solarKeys();
    const hour=now.getHours()+now.getMinutes()/60+now.getSeconds()/3600;
    const i=keys.findIndex(k=>k[0]>hour), a=keys[Math.max(0,i-1)], b=keys[i<0?keys.length-1:i];
    const span=Math.max(.001,b[0]-a[0]);
    const f=ease((hour-a[0])/span);
    function blend(n) {
      return [16,8,0].map(shift=>Math.round(((a[n]>>shift)&255)*(1-f)+((b[n]>>shift)&255)*f)).join(',');
    }
    return {top:blend(1), horizon:blend(2), light:blend(3), stars:a[4]+(b[4]-a[4])*f};
  }

  // Cache distant silhouettes. The road, car and eclipse never reset between locations.
  const windowsLit=[];
  function makeHorizon(city) {
    const canvas=document.createElement('canvas');
    canvas.width=1280; canvas.height=256;
    const g=canvas.getContext('2d'), rand=mulberry32(city?783:123);
    g.scale(2,2);
    for(let layer=0;layer<2;layer++){
      const fill=g.createLinearGradient(0,12,0,128);
      fill.addColorStop(0,layer?'#130925':'#392354');
      fill.addColorStop(1,layer?'#080514':'#211038');
      g.fillStyle=fill;
      if(city){
        for(let x=-6;x<640;){
          const w=6+rand()*15, side=ease((Math.abs(x-320)-46)/170);
          const h=4+side*(14+rand()**2*(layer?52:85)), y=128-h;
          g.fillStyle=fill; g.fillRect(x,y,w,h);
          if(h>44){
            g.fillRect(x+w*.24,y-5,w*.52,6);
            g.fillRect(x+w*.65,y-15,1,11);
            g.fillStyle='#d3b6ff'; g.fillRect(x+w*.65,y-15,1,1);
          }
          g.fillStyle='rgba(195,153,255,.52)'; g.fillRect(x,y,.8,h);
          g.fillRect(x,y,w,.7);
          for(let j=y+4;j<127;j+=4) for(let k=x+2;k<x+w-2;k+=3)
            if(rand()<.21){
              if(layer && windowsLit.length<90 && Math.floor(k*13+j*3)%4===0)windowsLit.push([k,j]);
              else g.fillRect(k,j,1.3,.85);
            }
          x+=w+rand()*2;
        }
      } else {
        const ridge=[];
        for(let x=-20;x<=680;x+=20){
          const flank=ease((Math.abs(x-305)-38)/180);
          const h=4+flank*(layer?41:75)*(1+.31*Math.sin(x*.038+layer*7)+rand()*.45);
          ridge.push([x,128-h]);
        }
        g.beginPath(); g.moveTo(-20,128);
        for(const [x,y] of ridge) g.lineTo(x,y);
        g.lineTo(680,128); g.fill();
        g.strokeStyle='rgba(199,157,255,.62)'; g.lineWidth=.85; g.stroke();
        g.strokeStyle='rgba(171,108,250,.34)'; g.lineWidth=.62;
        for(let j=0;j<ridge.length-1;j++){
          const [x,y]=ridge[j], [u,v]=ridge[j+1];
          const dx=(x-320)*.28;
          for(let k=0;k<6;k++){
            const f=k/6, q=(k+1)/6;
            g.beginPath(); g.moveTo(x+dx*f,y+(128-y)*f);
            g.lineTo(u+(u-320)*.28*f,v+(128-v)*f);
            g.lineTo(x+dx*q,y+(128-y)*q); g.stroke();
          }
        }
      }
    }
    return canvas;
  }
  const gridRays=document.createElement('canvas');
  gridRays.width=gridRays.height=640;
  {
    const g=gridRays.getContext('2d'),cx=320,horY=316.8;
    // Perspective vanishing lines spanning the entire circle width edge-to-edge
    for (let i = -24; i <= 24; i++) {
      const topX = cx + i * (cw * 0.024);
      const bx = cx + i * (cw * 0.175);
      const lg = g.createLinearGradient(topX, horY, bx, ch);
      lg.addColorStop(0, 'rgba(168, 85, 247, 0.16)');
      lg.addColorStop(1, 'rgba(192, 132, 252, 0.62)');
      g.strokeStyle = lg;
      g.lineWidth = Math.max(1.0, cw * 0.0022);
      g.beginPath();
      g.moveTo(topX, horY);
      g.lineTo(bx, ch);
      g.stroke();
    }

  }
  const skyline=makeHorizon(true), mountains=makeHorizon(false);
  let driveTime=0, tint=palette(new Date()), lastTint=0;
  function routeAt(seconds) {
    const s=landscapeTime(seconds);
    if(segments.length!==5){
      const {seg,pos,next}=segmentAt(seconds);
      const mix=ease((pos-seg.duration+Math.min(50,seg.duration*.35))/Math.min(50,seg.duration*.35));
      const weights={palms:0,city:0,coast:0,peaks:0,tunnel:0};
      weights[seg.key]=1-mix;weights[next.key]+=mix;
      return weights;
    }
    const section=(start,end)=>ease((s-start+45)/96)*ease((end-s)/55);
    return {city:section(855,1845), coast:section(1755,2745),
      peaks:section(2655,3570), tunnel:ease((s-3510)/24)*ease((3600-s)/24)};
  }
  function distantScene(route,y) {
    ctx.save();
    for(const [img,alpha] of [[skyline,route.city],[mountains,route.peaks]]) {
      if(alpha<=0) continue;
      ctx.globalAlpha=alpha*.92;
      const height=ch*.2*(.49+.51*alpha);
      ctx.drawImage(img,0,y-height,cw,height);
      if(img===skyline){
        ctx.fillStyle='#ddbcff';
        for(const [x,v] of windowsLit){
          ctx.globalAlpha=alpha*(.32+.46*tint.stars)*ease(.48+.92*Math.sin(ambientPhase*(.09+.00032*x)+v*7+x));
          ctx.fillRect(x,y-height+v*height/128,1.4,.95);
        }
      }
    }
    ctx.restore();
  }
// Beach and boardwalk share the road projection. Use distance for objects
// and the animation clock for waves, so the shore follows the car on curves.
const coastPaths=new Map();
function boardwalkAt(seconds){
  return ease((Math.abs(seconds%300-150)-59)/32);
}
function shoreline(t,y,visibility,objects){
 const night=tint.stars>.6, rain=weatherMood.isRaining||weatherMood.snow;
 const travel=driveTime+8, board=boardwalkAt(driveTime);
 const foam=night?'#83e3ff':'#ffdddc',rim=night?'#ce95ff':'#ffb998',ink='#211231';
 const xAt=(d,side)=>320+turn(d)+side*(51+780*d+Math.min(1,d*14)*(16*Math.sin(16*d+t*.44)+5*Math.sin(39*d-t*.48)));
 const Y=d=>y+(640-y)*d;
 const shape=(d,fill,stroke=rim,w=1.35)=>{
   let p=coastPaths.get(d);
   if(!p){
     p=new Path2D(d);
     coastPaths.set(d,p);
   }
   if(fill){ctx.fillStyle=fill;ctx.fill(p)}
   if(stroke){ctx.lineWidth=w;ctx.strokeStyle=stroke;ctx.stroke(p)}
 };
 ctx.save();ctx.globalAlpha=visibility;ctx.lineJoin='round';ctx.lineCap='round';
 if(!objects){
  const sand=ctx.createLinearGradient(0,y,0,585);
  sand.addColorStop(0,night?'#593562':'#b36777');sand.addColorStop(.52,night?'#291937':'#573050');sand.addColorStop(1,'#150c24');
  ctx.beginPath();
  for(const a of [-1,1])for(let i=0;i<=70;i++){let d=(a<0?i:70-i)/70;ctx.lineTo(xAt(d,a),Y(d))}
  ctx.closePath();ctx.fillStyle=sand;ctx.fill();
  ctx.save();ctx.clip();
  const rng=mulberry32(890);
  for(let i=0;i<94;i++){
   let d=(rng()+t*.025)%1,x=320+(rng()-.5)*(100+1550*d);
   line(x,Y(d*d),x+1+d*6,Y(d*d),'#ffdfec36',.65);
  }
  for(const a of [-1,1])for(let i=1;i<5;i++){
   line(320+a*36,y,320+a*(280+145*i),640,'#f8bce627',1);
  }
  for(let i=0;i<10;i++){let d=((i+t*.34%1)/10)**2.15;line(0,Y(d),640,Y(d),'#f0abdb32',1)}
  ctx.restore();
  for(const a of [-1,1]){
   for(let j=0;j<4;j++){
    ctx.beginPath();
    for(let i=0;i<=70;i++){
     let d=i*.006, drift=(rain?13:7)*Math.sin(t*1.35-8*d+j*1.4);
     ctx.lineTo(xAt(d,a)+a*(j*22+drift)*Math.min(1,d*14),Y(d));
    }
    ctx.lineWidth=j?1.15:2.6;ctx.strokeStyle=foam+(j?'59':'e5');ctx.stroke();
   }
   for(let i=0;i<38;i++){
    let d=i*.009;dot(xAt(d,a)+a*(rng()*14+Math.sin(t*1.35-8*d)*7),Y(d)+rng()*2,.4+rng(),foam+'99');
   }
  }
  if(board>0){
   ctx.save();ctx.globalAlpha*=board;
   for(const a of [-1,1]){
    ctx.beginPath();
    for(const l of [1,-1])for(let i=0;i<=32;i++){const d=(l===1?i:32-i)/32;ctx.lineTo(320+turn(d)+a*(39+d*(l===1?355:255)),Y(d))}
    ctx.closePath();ctx.fillStyle='#331c39';ctx.fill();ctx.strokeStyle=rim;ctx.lineWidth=1;ctx.stroke();
    for(let i=0;i<30;i++){const d=((i+t*1.02%1)/30)**2.15;line(320+turn(d)+a*(39+d*255),Y(d),320+turn(d)+a*(39+d*355),Y(d),'#cc92a45c',1)}
   }
   ctx.restore();
  }
  ctx.restore();return;
 }
 const moment=travel%90;
 const quiet=!evt.active&&!trafficCars.length&&!special;
 const passage=Math.floor(travel/90);
 const boat=ease(moment/4)*ease((29-moment)/5)*(1-board);
 if(board>0){
   ctx.save();ctx.globalAlpha*=board;
   for(let i=0;i<8;i++){const x=8+i*14;line(x,y+21,x,y+34-i*1.25,ink,3);line(x,y+18,x,y+23,rim,1)}
   line(0,y+23,109,y+19,ink,5);line(0,y+21,109,y+17,rim,1.3);
   line(96,y+18,96,y-8,ink,2);dot(96,y-9,1.8,'#ffdea4');
   ctx.restore();
 }
 if(!rain&&quiet&&passage%3===1&&moment>30&&moment<35){
  const u=(moment-30)/5;
  ctx.save();ctx.beginPath();ctx.rect(5,0,180,y+21);ctx.clip();ctx.translate(42+86*u,y+35-39*Math.sin(Math.PI*u));ctx.rotate((u-.5)*2.9);
  shape('M-16 5Q-11 -3 -5 -5L-9 -10Q-3 -10 1 -6Q10 -7 14 -2L19 -1Q13 3 6 0Q-5 -2 -16 5L-22 8L-19 3L-24 0Z',ink,'#dfcbff',1);ctx.restore();
 }else if(!rain&&boat>0){
  ctx.save();ctx.globalAlpha*=boat;ctx.translate(98+24*Math.sin(t*.09),y+9+Math.sin(t*1.5));ctx.rotate(.04*Math.sin(t));
  shape('M-16 -4H17L11 0H-10Z',ink,rim,1);
  line(0,-4,0,-33,rim,1);
  shape('M-2 -31L-14 -7H-2Z M3 -25L12 -8H3Z',night?'#392346':'#c47b97',rim,.9);
  if(night){aura(0,-31,8,'#ffb07099');dot(0,-31,1.3,'#ffedcd')}
  ctx.restore();
  if(!night&&passage%2)for(let i=0;i<3;i++){ctx.save();ctx.translate(145+32*Math.sin(t*.24)+i*19,210+i*9+6*Math.cos(t*.61+i));const v=Math.sin(3*t+i)*4;ctx.beginPath();ctx.moveTo(-8,v);ctx.quadraticCurveTo(-4,-3,0,2);ctx.quadraticCurveTo(4,-3,8,v);ctx.strokeStyle='#f9d5ea';ctx.lineWidth=1.2;ctx.stroke();ctx.restore()}
 }
 if(!night&&!rain&&quiet&&passage%2===0&&moment>=38&&moment<58){
   ctx.save();ctx.globalAlpha*=ease((moment-38)/4)*ease((58-moment)/4);
   ctx.translate(155+15*Math.cos(t*.55),206+8*Math.sin(t*.84));
   shape('M0 0Q-38 49 -5 134',null,'#ffe9df70',.9);
   ctx.rotate(-.27+.11*Math.cos(t));shape('M0 -16L15 -4L0 21L-15 -4Z','#c74d78','#ffbd97');
   shape('M0 -16L15 -4H0V21L-15 -4H0Z','#ffd39c',null);
   ctx.restore();
 }
 function shade(){
   line(-2,0,4,-72,'#eed0eb',2);
   if(rain||night){
    shape('M4 -75 Q-5 -54 -6 -20 L1 -24 L6 -19 L9 -50Z','#452855');
    line(4,-71,1,-24,rim,1);line(-3,-43,8,-42,rim,2);
   }else{
    shape('M-45 -51 Q-35 -70 4 -72 Q38 -69 47 -51 Q37 -42 25 -50 Q13 -43 1 -50 Q-11 -42 -22 -50 Q-34 -43 -45 -51Z','#ac426f');
    shape('M4 -72 Q-15 -68 -22 -50 Q-11 -42 1 -50Z M4 -72 Q24 -67 25 -50 Q37 -42 47 -51 Q38 -69 4 -72Z','#ffba9a');
    line(-44,-51,46,-51,'#ffd3c3',1);
   }
   shape('M-35 -22L-23 -10L13 -12L22 -8L-26 -6Z','#824069');
   line(-21,-7,-25,0,rim,1.6);line(9,-9,14,-2,rim,1.6);
 }
 function castle(){
  shape('M-30 0L-26 -22H-29V-30H-23V-26H-18V-30H-12V-22H-15L-13 -16H-9L-8 -35H-11V-44H-5V-39H0V-44H6V-39H11V-44H16V-35H13L15 -16H18L19 -23H16V-30H22V-26H26V-30H32V-22H29L34 0Z','#794057');
  shape('M-5 0V-7Q2 -18 9 -7V0',ink);line(4,-44,4,-65,rim,1.5);
  shape('M4 -65L22 -60L4 -55Z','#ff638a');line(-9,-35,14,-35,rim,1);
  line(-28,-22,-13,-22,rim);line(18,-22,30,-22,rim);
 }
 function hut(){
  for(let x of [-27,22])line(x,0,x,-39,rim,3);
  line(-27,-2,22,-34,rim);line(-27,-34,22,-2,rim);
  shape('M-38 -36H38V-31H-38Z',ink);
  shape('M-29 -36V-84H29V-36Z','#563057');
  shape('M-40 -81L-20 -98H22L41 -81Z','#954064');
  shape('M-22 -73H21V-54H-22Z',night?'#e78293':ink);
  for(let i of [-8,7])line(i,-73,i,-54,rim,1.6);
  for(let i=0;i<6;i++)line(24+4*i,-31+6*i,38+4*i,-31+6*i,rim,1.6);
  line(-3,-49,-3,-40,'#fff1c9',3);line(-8,-44.5,2,-44.5,'#fff1c9',3);
  if(night&&board>.5){
   shape('M-29 -76H29V-57H-29Z','#301b47','#ff9dcd');
   ctx.font='bold 14px monospace';ctx.textAlign='center';ctx.fillStyle='#ffcbdb';ctx.fillText('PLAYA',0,-61);
   aura(0,-64,40,'#ff9b7266');line(-37,-80,38,-80,'#75faff',2)}
 }
 function fire(){
  aura(0,-15,66,'#ff643e75');
  line(-16,-2,14,-7,'#ff9461',4);line(-16,-7,15,-2,'#ffba80',4);
  for(let i=0;i<3;i++){ctx.save();ctx.translate(i*6-6,-7);ctx.scale(.8,.6+.24*Math.cos(5*t+i)+.35*(i===1));shape('M0 0Q-12 -6 3 -32Q-1 -21 7 -14Q13 -1 0 0','#ff6f54','#ffce7e');ctx.restore()}
  dot(0,-10,5,'#ffdb98')
 }
 function ball(){
  ctx.save();ctx.translate(34+9*Math.sin(t),-9);ctx.rotate(t*.7);
  dot(0,0,9,'#ffbb96');shape('M0 0Q-4 -5 0 -9A9 9 0 0 1 9 0Q4 -4 0 0M0 0Q5 4 0 9A9 9 0 0 1 -9 0Q-4 4 0 0','#be4479',null);dot(0,0,2,'#fff1dc');ctx.restore()
 }

 function crab(){
   ctx.save();ctx.translate(31+6*Math.sin(t*1.7),-5);
   dot(0,0,5,'#ff8b89');
   for(const a of [-1,1]){
     line(a*3,0,a*10,-5,rim,1.5);dot(a*10,-6,2.6,'#ff8b89');
     for(let i=0;i<3;i++)line(a*3,0,a*(5+i*2),3+i,rim);
   }
   ctx.restore();
 }
 function lamp(){
   line(0,0,0,-94,'#21152f',5);
   line(1,0,1,-94,rim,1.2);
   shape('M-5 -93L-9 -111L0 -117L9 -111L5 -93Z',night?'#ffd3ab':'#584467');
   line(-9,-110,9,-110,rim,1.4);
   if(night){
     aura(0,-101,35,'#ffd7af99');
     line(-5,-98,5,-98,'#fffcdd',2);
     ctx.fillStyle='#ffb5a01c';ctx.beginPath();ctx.ellipse(0,0,27,6,0,0,TAU);ctx.fill();
   }
 }
 ctx.restore();
 // Pick each plot when it enters at the horizon, never swap an object in view.
 const beach=['shade','castle','palm','shade','hut','palm'];
 const promenade=['hut','palm','lamp','shade','palm','lamp'];
 const phase=travel/15;
 function addPlot(side,d,kind,index,offset){
   if(d<=.04||d>=.63)return;
   const alpha=visibility*ease((d-.04)*9)*ease((.63-d)*6);
   const x=320+turn(d)+side*(40+d*offset);
   objects.push({coastal:true,depth:d,paint(){
     ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
     ctx.translate(x,Y(d));ctx.scale(3.12*d,3.12*d);ctx.globalAlpha=alpha;
     ctx.fillStyle='#150c2477';ctx.beginPath();ctx.ellipse(0,0,40,4,0,0,TAU);ctx.fill();
     if(kind==='palm'){
       const img=palmSprites[0].wire;
       if(img){
         const w=156*img.width/img.height;
         ctx.scale(side,1);ctx.drawImage(img,-w*.38,-156,w,156);
         if(october)hangingCharm(img,-w*.38,w,156,t,index);
         else if(festive)palmLights(img,-w*.38,w,156,t);
       }
     }else if(kind==='shade'){
       shade();
       if(!night&&!rain){
         if(index%2===0)ball();else crab();
       }
     }else if(kind==='hut')hut();
     else if(kind==='lamp')lamp();
     else if(night&&!rain)fire();
     else castle();
     ctx.restore();
   }});
 }
 for(const side of [-1,1]){
   const offset=side===-1?.96:.83;
   const pos=phase+offset;
   for(let i=0;i<3;i++){
     const age=pos%1+i, d=.036*4**age;
     const slot=Math.floor(pos)-i;
     const index=slot+(side===1?1:0);
     const onDeck=boardwalkAt(Math.max(0,driveTime-15*age))>.5;
     const kind=(onDeck?promenade:beach)[(index+6)%6];
     addPlot(side,d,kind,index,onDeck?530:488);
   }
 }
 // A distant leaning palm passes behind every other group of umbrellas.
 const age=(phase+.23)%6;
 if(age<2.1&&boardwalkAt(Math.max(0,driveTime-15*age))<.5)addPlot(-1,.043*4**age,'palm',0,655);
}

  function water(t,alpha,y) {
    if(!alpha) return;
    ctx.save(); ctx.globalAlpha=alpha;
    const sea=ctx.createLinearGradient(0,y,0,ch);
    sea.addColorStop(0,'#2c1750'); sea.addColorStop(.4,'#0e0820'); sea.addColorStop(1,'#04020a');
    ctx.fillStyle=sea; ctx.fillRect(0,y,cw,ch-y);
    const gleam=ctx.createRadialGradient(cw/2,y,0,cw/2,y,cw*.32);
    gleam.addColorStop(0,"rgba("+tint.light+",.42)"); gleam.addColorStop(1,"rgba("+tint.light+",0)");
    ctx.fillStyle=gleam; ctx.fillRect(0,y,cw,ch-y);
    const rand=mulberry32(595);
    for(let i=0;i<220;i++){
      const d=rand()**2, x=rand(), py=y+d*(ch-y);
      const glint=Math.exp(-((Math.abs(x-.5)-.07-d*.36)**2)/.005)*Math.exp(-5*d);
      ctx.fillStyle='rgba('+tint.light+','+(.06+glint*.65)*(.68+.32*Math.sin(i+t*1.1))+')';
      ctx.fillRect(cw*(x+.009*Math.sin(i+t*.45)),py,cw*(.007+rand()*.08),.6+d*1.3);
    }
    ctx.restore();
  }
  function tunnel(t,alpha,y) {
    if(!alpha) return;
    ctx.save(); ctx.translate(cw*.5,y); ctx.scale(cw,ch);
    const shade=ctx.createRadialGradient(0,0,.065,0,0,.5);
    shade.addColorStop(0,'rgba(6,3,14,0)'); shade.addColorStop(.6,'rgba(6,3,14,.86)');
    shade.addColorStop(1,'#06030e');
    ctx.globalAlpha=alpha; ctx.fillStyle=shade;
    ctx.beginPath(); ctx.moveTo(-.6,-.6);ctx.lineTo(.6,-.6);ctx.lineTo(.6,.65);
    ctx.lineTo(.052,0);ctx.lineTo(-.052,0);ctx.lineTo(-.6,.65);ctx.fill();
    for(let i=0;i<10;i++){
      const f=(i+(t*.34)%1)/10, z=f**2.15, w=.052+z*.43, h=.068+z*.65;
      ctx.globalAlpha=alpha*ease(f*4)*ease((1-f)*6);
      ctx.beginPath();ctx.moveTo(-w,z*.505);ctx.lineTo(-w,-h*.32);
      ctx.bezierCurveTo(-w,-h*1.22,w,-h*1.22,w,-h*.32);ctx.lineTo(w,z*.505);
      ctx.lineWidth=.009;ctx.strokeStyle='rgba(147,86,255,.13)';ctx.stroke();
      ctx.lineWidth=.0011+.002*z;ctx.strokeStyle='rgba(211,179,255,.6)';ctx.stroke();
    }
    ctx.restore();
  }
  function atmosphere(t,y) {
    if(weatherMood.fog){
      const mist=ctx.createLinearGradient(0,y-ch*.2,0,y+ch*.18);
      mist.addColorStop(0,'rgba(195,175,223,0)');mist.addColorStop(.53,'rgba(195,175,223,.52)');
      mist.addColorStop(1,'rgba(195,175,223,0)');
      ctx.fillStyle=mist;ctx.fillRect(0,y-ch*.2,cw,ch*.38);
    }
    if(weatherMood.snow || (christmas&&!weatherMood.isRaining)){
      ctx.fillStyle='rgba(242,231,255,.52)';
      for(let i=0;i<44;i++){
        const x=(i*.618+t*weatherMood.wind*.0005+.013*Math.sin(t+i)+1)%1;
        const v=(i*.317+t*(.052+.013*(i%4)))%1;
        ctx.beginPath();ctx.arc(x*cw,v*ch,cw*(.0011+i%3*.0006),0,Math.PI*2);ctx.fill();
      }
    }
  }

  // Persistent route and scene director. Only live CAM windows save a journey.
  const TAU=Math.PI*2;
  let highway=profile.music!=='cover';
  const scope=document.body;
  scope.classList.toggle('musical',highway);
  const caption=document.createElement('div');
  caption.className='journey-caption';
  const heading=document.createElement('span'), subtitle=document.createElement('small');
  caption.append(heading,subtitle);
  document.getElementById('screen').append(caption);
  let mode='',elapsed=0,boot=0,bridgeAlpha=0,secret=0,bend=0,arch=0;
  let parked=0,liveCAM=false,ready=false,resumed=false,albumHue=272,skyHue=272,finale=0;
  let trip={seconds:0,km:0,phase:0,lastRain:0,specialDay:0,secretLap:-1,annualSeconds:0,annualKm:0,annualYear:0};
  let special='',specialTime=0,calendar='',lastCalendar=-1;
  let nextSky=0,nextKm=0;
// Garage, local session transitions and small roadside events.
let selectedEntry=carSpriteEntry, selectedId='countach', requestedId='countach';
let greetingPending=true, quietSince=-30, shutdownStart=null,shutdownTime=0, hazard=0, vaporHeat=0, outdoor=null;
const displayStream=local?new EventSource('/api/display'):{};
function displayUpdate({closing,car}){
  if(closing && shutdownStart===null){
    shutdownStart=performance.now();checkpoint();scope.classList.add('ending-session');
  } else if(!closing && shutdownStart!==null){
    shutdownStart=null;shutdownTime=0;scope.classList.remove('ending-session');
  }
  if(!car || requestedId===car.id)return;
  requestedId=car.id;
  const entry=car.id==='countach'?carSpriteEntry:car.id==='porsche'?overtakeFleet[0]:car.id==='f40'?overtakeFleet[1]:loadSprite(car.src);
  function apply(){
    if(requestedId!==car.id)return;
    if(!entry.ready){requestedId=selectedId;return}
    selectedEntry=entry;selectedId=car.id;
  }
  if(entry.ready)apply();else{
    entry.img.addEventListener('load',apply,{once:true});
    entry.img.addEventListener('error',()=>{requestedId=selectedId},{once:true});
  }
}
displayStream.onmessage=e=>{
  const update=JSON.parse(e.data);
  if(update.revision!==NightDrive.encode(profile)){checkpoint();location.reload();return}
  displayUpdate(update);
};
function sessionStep(dt){
  shutdownTime=shutdownStart===null?0:(performance.now()-shutdownStart)/1000;
  const temp=metricsState.cpuTemp;
  vaporHeat+=((Number.isFinite(temp)?ease((temp-34)/52):0)-vaporHeat)*Math.min(1,dt*.7);
  hazard=currentMode==='afk'?hazard+dt:0;
}
function shutdownFrame(){
  if(!shutdownTime)return;
  const f=shutdownTime;
  ctx.save();
  // Fade the road first, then the brake lights and finally the corona.
  ctx.fillStyle='rgba(2,1,6,'+ease(f/.85)+')';ctx.fillRect(0,0,640,640);
  ctx.globalAlpha=ease(f/.5)*(1-ease((f-.72)/.55));
  for(const s of [-1,1]){
    aura(320+s*20,411,23,'#ff376bca');
    line(320+s*11,411,320+s*28,411,'#ff84a9',3);
  }
  ctx.globalAlpha=ease(f/.6)*(1-ease((f-1.05)/.75));
  ctx.beginPath();ctx.arc(320,283,82,Math.PI,TAU);
  ctx.shadowColor='#bc83ff';ctx.shadowBlur=22;ctx.strokeStyle='#e2ccff';ctx.lineWidth=2;ctx.stroke();
  ctx.restore();
}
function wheelSpray(t,w,h){
  if(!weatherMood.isRaining || parked>.6 || speed()<.1)return;
  ctx.save();
  for(const side of [-1,1]) for(let i=0;i<17;i++){
    const u=(t*2.7+i*.618+side*.19+2)%1;
    const x=side*w*(.39+u*(.12+.05*(i%4)));
    const y=h*(.46+.33*u-(.18+.08*(i%3))*Math.sin(Math.PI*u));
    ctx.globalAlpha=.44*Math.sin(Math.PI*u)*speed();
    line(x,y,x+side*1.6,y+.8,'#dbc3ff',.85);
  }
  ctx.restore();
}
function hazards(w,h){
  if(hazard<=2.4 || hazard>5.6 || (hazard-2.4)%.8>.4)return;
  for(const side of [-1,1]){
    aura(w*side*.377,0,w*.155,'#ffae22f0');
    line(w*side*.34,0,w*side*.43,0,'#ffd678',2.4);
  }
}
function passingFlash(){
  for(const car of trafficCars){
    if(!(car.delay>0))continue;
    const pulse=Math.sin(Math.PI*((1.2-car.delay)/.6))**4;
    ctx.save();ctx.globalCompositeOperation='screen';ctx.globalAlpha=pulse*.68;
    const x=320+car.side*116;
    const light=ctx.createLinearGradient(x,534,x,367);
    light.addColorStop(0,'#c2dfffbb');light.addColorStop(1,'#c2dfff00');
    ctx.fillStyle=light;ctx.beginPath();
    ctx.moveTo(x-25,545);ctx.lineTo(x+25,545);ctx.lineTo(320+car.side*82,367);
    ctx.lineTo(320+car.side*12,367);ctx.fill();
    aura(320+car.side*30,409,32,'#d1e4ff99');ctx.restore();
  }
}
function tunnelExit(){
  const s=landscapeTime(driveTime);
  if(s<3576||parked||segments.length===1)return;
  const u=(s-3576)/24;
  ctx.save();ctx.globalAlpha=ease(u/.62)*ease((1-u)/.38)*(.29+.17*(1-tint.stars));
  ctx.globalCompositeOperation='screen';
  aura(320,318,85+370*ease(u),'#e1caffd8');ctx.restore();
}
// One virtual kilometre per minute of active driving. The odometer keeps
// the balance saved before this rate was introduced.
const kmForSeconds=seconds=>seconds/60;
const upcomingStop=nextSign;
let dialOpacity=1;
const signTime=document.querySelector('.idle-top'), songTitle=document.querySelector('.track-info');
function gantryRise(span,depth){return span*(1.51+.98*depth);}
function gantryClearance(){
  const f=evt.active==='sign' && evt.site?.roadside ? plotPosition(evt.site) : 0;
  if(!f && gantryClearance.clear)return;
  gantryClearance.clear=!f;
  const d=Math.max(0,f)**2.05*1.07;
  const span=44+269*d;
  const y=316.8+323.2*d-gantryRise(span,d);
  const a=ease(f/.24);
  dialOpacity=1-a*ease((128-y+span*.34)/54)*ease((y+span*.34+24)/54);
  signTime.style.opacity=String(1-a*ease((132-y+span*.34)/44)*ease((y+span*.34-15)/38));
  songTitle.style.opacity=String(1-a*ease((218-y+span*.34)/44)*ease((y+span*.34-70)/42));
  els.spotifyBackdrop.style.setProperty('--gantry-cover',String(1-a*ease((y+span*.34-186)/28)));
}
function overheadSign(f,depth,baseY){
  const stop=evt.stop;
  const remaining=Math.max(0,stop.at-driveTime);
  const distance=formatDist(kmForSeconds(remaining),1);
  const span=44+269*depth, scale=span/160;
  const rise=gantryRise(span,depth);
  const h=rise/scale;
  ctx.save();
  ctx.globalAlpha=ease(f/.24)*ease((1.22-f)/.12);
  ctx.translate(320+turn(depth),baseY-rise);
  ctx.scale(scale,scale);
  ctx.lineCap='round';ctx.lineJoin='round';
  // Two swept ribs join at the foot and frame a sliver of sky.
  const posts=ctx.createLinearGradient(0,-36,0,h);
  posts.addColorStop(0,'#231147');
  posts.addColorStop(.45,'#130829');
  posts.addColorStop(1,'#070311');
  for(const side of [-1,1]){
    ctx.save();ctx.scale(side,1);
    ctx.beginPath();
    ctx.moveTo(120,-38);
    ctx.bezierCurveTo(195,-21,160,h*.62,182,h);
    ctx.lineTo(156,h);
    ctx.bezierCurveTo(166,h*.65,161,67,120,31);
    ctx.lineTo(120,18);
    ctx.quadraticCurveTo(154,41,163,116);
    ctx.bezierCurveTo(160,34,152,-12,120,-26);
    ctx.closePath();
    ctx.fillStyle=posts;ctx.shadowColor='rgba(192,132,252,.48)';
    ctx.shadowBlur=7*scale;ctx.fill();ctx.shadowBlur=0;
    ctx.strokeStyle='#765497';ctx.lineWidth=1.5;ctx.stroke();
    ctx.beginPath();ctx.moveTo(160,h-3);
    ctx.quadraticCurveTo(167,h*.72,165,h*.52);
    ctx.lineTo(168,h-13);ctx.closePath();
    ctx.fillStyle='#422960';ctx.fill();
    ctx.restore();
  }
  const panel=(w,h,r,fill,border,stroke)=>{
    ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,r);
    ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=border;ctx.lineWidth=stroke;ctx.stroke();
  };
  const face=ctx.createLinearGradient(0,-54,0,54);
  face.addColorStop(0,'#241635');face.addColorStop(.6,'#190e29');face.addColorStop(1,'#110a1f');
  ctx.shadowColor='#080514aa';ctx.shadowBlur=6;
  panel(258,108,8,face,'#0d0717',3);ctx.shadowBlur=0;
  panel(249,99,5,'transparent','#8967ac',2);
  ctx.save();ctx.translate(-88,-14);
  ctx.beginPath();ctx.moveTo(-22,-17);ctx.quadraticCurveTo(-9,-12,0,-18);
  ctx.quadraticCurveTo(9,-12,22,-17);ctx.bezierCurveTo(26,3,18,16,0,22);
  ctx.bezierCurveTo(-18,16,-26,3,-22,-17);ctx.closePath();
  ctx.fillStyle='#312044';ctx.fill();ctx.strokeStyle='#a88bc4';ctx.lineWidth=2;ctx.stroke();
  ctx.clip();ctx.fillStyle='#60447b';ctx.fillRect(-24,-20,48,13);
  line(-23,-7,23,-7,'#9875b9',1.5);
  ctx.fillStyle='#d5bde9';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 22px Arial';ctx.fillText(stop.code,0,6);
  ctx.restore();
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle='#e2d4f1';ctx.font='600 35px "Segoe UI",sans-serif';ctx.fillText(stop.name,28,-19,158);
  ctx.fillStyle='#c9aee7';ctx.font='500 28px "Segoe UI",sans-serif';ctx.fillText(distance,28,21,166);
  line(-88,35,-88,15,'#b69bce',4);
  line(-97,24,-88,14,'#b69bce',4);line(-79,24,-88,14,'#b69bce',4);
  ctx.restore();
}

function plotPosition(slot){
  // Leave more clearance to the tree in front than to the one behind.
  return slot.roadside && evt.active==='station' ? slot.f-.095 : slot.f;
}
function roadside(slot,depth,baseY){
  // The footprint, scale and sort key all come from the same ground projection.
  const p=plotPosition(slot);
  if(evt.active==='sign')return overheadSign(p,depth,baseY);
  const offset=turn(depth)-(80+449*depth);
  ctx.save();
  ctx.globalAlpha=ease(p/.22)*ease((.93-p)/.17);
  ctx.translate(320+offset,baseY);
  const k=.22+depth*2.04;ctx.scale(k,k);
  {
    // Forecourt and contact shadows follow the perspective of the ground.
    ctx.fillStyle='rgba(6,3,14,.86)';
    ctx.beginPath();ctx.moveTo(-92,-6);ctx.lineTo(76,-6);ctx.lineTo(90,11);ctx.lineTo(-128,11);ctx.closePath();ctx.fill();
    line(-128,11,90,11,'#664583',1.25);
    for(const x of [-14,56]){
      ctx.fillStyle='#030207';ctx.beginPath();ctx.ellipse(x,1,16,3,0,0,TAU);ctx.fill();
    }
  }
  ctx.fillStyle='#0c0819';ctx.strokeStyle='#b784ff';ctx.lineWidth=1.6;
  {
    ctx.fillRect(-79,-60,115,60);ctx.strokeRect(-79,-60,115,60);
    ctx.fillStyle='#34204c';ctx.fillRect(-68,-46,47,24);
    for(const x of [-51,40])line(x,0,x,-84,'#554068',6);
    ctx.fillStyle='#130d21';ctx.fillRect(-101,-88,202,15);ctx.strokeRect(-101,-88,202,15);
    line(-100,-74,74,-74,'#e292ff',3);
    for(const x of [-14,56]){
      ctx.fillStyle='#180e24';ctx.fillRect(x-9,-34,18,34);ctx.strokeRect(x-9,-34,18,34);
      ctx.fillStyle='#c393f3';ctx.fillRect(x-5,-30,10,7);
      ctx.beginPath();ctx.moveTo(x+9,-25);ctx.bezierCurveTo(x+22,0,x+21,-2,x+18,-26);ctx.stroke();
    }
    ctx.font='bold 20px Segoe UI';ctx.fillStyle='#f2bcff';ctx.fillText('GAS',-75,-94);
    aura(-52,-97,38,'#f77aff65');
  }
  ctx.restore();
}
function smallSky(t){
  const kind=evt.active;
  if(!['ufo','comet','fireflies','wish'].includes(kind))return;
  const p=evt.t/evt.dur;
  ctx.save();ctx.globalAlpha=ease(p*7)*ease((1-p)*7);
  if(kind==='comet'){
    const x=22+590*p,y=99+120*p;
    const tail=ctx.createLinearGradient(x-192,y-39,x,y);
    tail.addColorStop(0,'#9672ff00');tail.addColorStop(.8,'#b3a5ff63');tail.addColorStop(1,'#f2edff');
    ctx.fillStyle=tail;ctx.beginPath();ctx.moveTo(x,y);
    ctx.quadraticCurveTo(x-75,y-8,x-192,y-26);ctx.lineTo(x-192,y-62);
    ctx.quadraticCurveTo(x-76,y-23,x,y);ctx.fill();
    line(x-191,y-46,x,y,tail,2);aura(x,y,24,'#dbcaff');dot(x,y,3,'white');
  }else if(kind==='ufo'){
    const x=75+210*ease(p*1.9)+290*ease((p-.74)/.26),y=175+7*Math.sin(10*p)-90*ease((p-.74)/.26);
    aura(x,y,26,'#bc7eff83');dot(x,y-3,6,'#a892cf');
    ctx.beginPath();ctx.ellipse(x,y,17,4,-.14,0,TAU);ctx.fillStyle='#241139';ctx.fill();ctx.strokeStyle='#cca7ff';ctx.stroke();
    for(let i=-1;i<=1;i++)dot(x+8*i,y+1-i,1.3,'#9bfcff');
  }else if(kind==='fireflies'){
    for(let i=0;i<18;i++){
      const x=320+(i%2?1:-1)*(110+130*((i*.73)%1)+14*Math.sin(t+i));
      const y=281+133*((i*.61)%1)+12*Math.cos(t*.8+i);
      const r=1+.65*Math.sin(i+t*2);aura(x,y,r*6,'#bd89ffac');dot(x,y,r,'#edd5ff');
    }
  }else{
    for(let i=0;i<4;i++){
      const q=(evt.t-i*.82)/1.35;if(q<0||q>1)continue;
      const x=510-i*64-q*149,y=95+i*15+q*93;
      const g=ctx.createLinearGradient(x,y,x+79,y-49);g.addColorStop(0,'white');g.addColorStop(1,'#c999ff00');
      ctx.globalAlpha=Math.sin(q*Math.PI);line(x,y,x+79,y-49,g,1.6);aura(x,y,9,'#fbdcff');
    }
  }
  ctx.restore();
}
function surprise(id,dur){
  if(id==='station'||id==='sign'){
    const side=id==='station'?-1:1;
    if(id==='sign')evt.stop=upcomingStop(driveTime);
    // The next tree to wrap gives the building an empty plot on both sides.
    evt.site=palmInstances.filter(p=>p.side===side).reduce((a,b)=>a.f>b.f?a:b);
    dur=15; // Fallback only. Normal lifetime is determined by distance travelled.
  }else evt.site=null;
  Object.assign(evt,{active:id,t:0,dur,lastType:id});
  return true;
}
function roadEvent(){
  const now=new Date(),month=now.getFullYear()*100+now.getMonth()+1;
  const clear=!weatherMood.cloudCover && !weatherMood.fog;
  const night=tint.stars>.6;
  if(clear && night && liveCAM && trip.cometMonth!==month && boot>90){
    trip.cometMonth=month;checkpoint();return surprise('comet',18);
  }
  if(clear && night && Math.random()<.00015)return surprise('ufo',6);
  if(clear && night && outdoor>=20 && landscapeTime(driveTime)<850 && Math.random()<.10)return surprise('fireflies',14);
  if(clear && Math.random()<.024)return surprise('total',10);
  if(Math.random()<.12 && !bend && landscapeTime(driveTime)<3490){
    const station=segments.length===1||Math.random()<.32;
    return surprise(station?'station':'sign',station?10:12);
  }
  return false;
}
function localMoments(d,day){
  if(!ready||!liveCAM||window.parent!==window||simulationLocked)return;
  if(trip.greetingDay===day || trip.specialDay===day)greetingPending=false;
  const min=d.getHours()*60+d.getMinutes(),stamp=day*10000+min;
  const wish=(min===671||min===1342) && trip.starMinute!==stamp;
  if(profile.events!=="off" && wish && (currentMode==='idle'||isSong()) && boot>5 && !special && !evt.active && !trafficCars.length && !parked && driveTime-quietSince>=25){
    trip.starMinute=stamp;surprise('wish',5);checkpoint();
  }
  if(boot>4.5 && trip.greetingDay!==day && greetingPending && !['birthday','anniv','year'].includes(calendar) && currentMode==='idle' && !evt.active && !trafficCars.length && !special && !parked){
    trip.greetingDay=day;greetingPending=false;
    special='welcome';specialTime=0;checkpoint();
  }
}

  async function restore(){
    try {
      let saved=preview?trip:NightDrive.read('trip',trip);
      if(local){
        const r=await fetch('/api/journey',{cache:'no-store'});
        if(!r.ok)throw Error();
        saved=await r.json();
      }
      if(!Number.isFinite(saved?.seconds))saved=trip;
      const vehicle=NightDrive.vehicles.find(v=>v.id===profile.car);
      if(!local||vehicle.km<=saved.km)displayUpdate({car:vehicle});
      if(!Number.isFinite(saved.seconds))throw Error();
      trip=saved;driveTime=trip.seconds;ambientPhase=trip.phase;
      resumed=driveTime>5;
      nextKm=driveTime+480;
      nextSky=driveTime+600+Math.random()*600;
      ready=true;
    } catch {setTimeout(restore,3000)}
  }
  function checkpoint(){
    if(!ready||!liveCAM||simulationLocked||window.parent!==window)return;
    if(parked===1 && trip.seconds===driveTime && !weatherMood.isRaining)return;
    trip.seconds=driveTime;trip.phase=ambientPhase;
    if(!local){NightDrive.write('trip',trip);return}
    fetch('/api/journey',{method:'POST',keepalive:true,headers:{'X-Kraken-Screen':'1','Content-Type':'application/json'},body:JSON.stringify(trip)}).catch(()=>{});
  }
  restore();
  if(settingsPreview){
    simulationLocked=true;
    boot=15;
    const seg=segments.find(v=>v.key===params.get('scene'))||segments[0];
    driveTime=seg.offset+seg.duration*.48;
    handleMonitoringData({cpus:[{temperature:47,load:.18}],gpus:[{name:'GPU',temperature:41,load:.29}],kraken:{liquidTemperature:31,pumpSpeed:2170},ram:{inUse:11,totalSize:32}});
  }
  setInterval(checkpoint,10000);
  window.addEventListener('pagehide',checkpoint);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)checkpoint()});

  let smoothLoad=0, prevLoad=0, brakeGlow=0;
  function isSong(){return highway && isSpotifyMode}
  function beat(){return Math.min(1,(levels[0]*.5+levels[1]*.32+levels[2]*.18)/68)}
  function speed(){
    const base=(1-ease(shutdownTime/.72))*(1-ease(parked))*ease((boot-1.6)/2);
    return base*(0.88+smoothLoad*0.48);
  }
  function wet(){return weatherMood.isRaining?1:1-ease((Date.now()-trip.lastRain)/300000)}
  function turn(p){
    const k=Math.max(0,1-p);
    return 640*bend*(.132*Math.cos(driveTime*.092)*k**6-.026*Math.sin(driveTime*.092)*Math.sin(p*4)*k);
  }
  let october=false, halloween=false, festive=false, christmas=false, kings=false;
  function calendarFor(d){
    const key=(d.getMonth()+1)*100+d.getDate();
    if(key===101 && d.getHours()===0 && d.getMinutes()<5)return 'year';
    if(profile.birthday===String(key).padStart(4,'0').replace(/(..)(..)/,'$1-$2'))return 'birthday';
    if(d.getMonth()===firstDay.getMonth()&&d.getDate()===firstDay.getDate()&&d.getFullYear()>firstDay.getFullYear())return 'anniv';
    if(key>=1201 || key<=106)return 'winter';
    return '';
  }
  function lunarAngle(ms){
    // Mean lunation relative to the 2000-01-06 new moon (NASA GSFC).
    return TAU*((ms-Date.UTC(2000,0,6,18,14))/86400000/29.530589%1);
  }
  function calendarStep(now){
    const current=Math.floor(now/1000);
    if(lastCalendar===current)return;
    lastCalendar=current;
    const d=new Date(now), y=d.getFullYear(), day=y*10000+(d.getMonth()+1)*100+d.getDate();
    calendar=profile.calendar?calendarFor(d):'';
    // Seasonal decorations coexist with the anniversary and midnight fireworks.
    const key=(d.getMonth()+1)*100+d.getDate();
    october=profile.calendar&&d.getMonth()===9;
    halloween=october&&key===1031;
    festive=profile.calendar&&(key>=1201 || key<=106);
    christmas=festive&&(key===1224 || key===1225);
    kings=festive&&(key===105 || key===106);
    const eligible=currentMode==='idle'||(isSong()&&calendar==='year');
    if(calendar==='year' && trip.specialDay!==day && eligible){
      evt.active=null;trafficCars.length=0;evt.speedBoost=0;evt.blinkSide=0;
    }
    if(['birthday','year','anniv'].includes(calendar) && trip.specialDay!==day &&
       eligible && boot>5 && !evt.active && !trafficCars.length && parked===0){
      special=calendar;specialTime=0;trip.specialDay=day;checkpoint();
    }
    localMoments(d,day);
  }
  function direct(dt,clockDt=dt){
    boot+=dt;
    musicTrees=Math.max(0,Math.min(1,musicTrees+(isSong()?dt:-dt)/1.6));
    if(!ready)return;
    const afk=currentMode==='afk';
    parked=Math.max(0,Math.min(1,parked+(afk?dt/3:-dt/1.65)));
    if(afk && parked<=dt/3){
      evt.lanePos=0;evt.laneVel=0;
      evt.active=null;evt.blinkSide=0;evt.speedBoost=0;evt.laneTarget=0;
      trafficCars.length=0;resetCalmCooldown();
    }
    const distance=isSpotifyMode&&!highway?0:clockDt*speed();
    driveTime+=distance;
    trip.km+=kmForSeconds(distance);
    const s=landscapeTime(driveTime),lap=Math.floor(driveTime/cycleLength);
    const windowAt=(a,b,f)=>ease((s-a)/f)*ease((b-s)/f);
    if(s>=2320 && s<2500 && trip.secretLap<lap){
      // The fractional part records a successful draw so a reload cannot reroll this stretch.
      trip.secretLap=lap+(Math.random()<.12 ? .5 : 0);
    }
    const park=ease(parked);
    secret=trip.secretLap===lap+.5?windowAt(2340,2470,16)*(1-park):0;
    bridgeAlpha=isRoad('city')&&isRoad('coast')?windowAt(1730,1890,24)*(1-park):0;
    arch=routeAt(driveTime).tunnel*(1-park);
    bend=(windowAt(65,185,18)+windowAt(575,675,15)+windowAt(1170,1260,18)+
      windowAt(2100,2220,16)+windowAt(3030,3140,16))*(1-park);
    skyHue+=(((albumHue-skyHue+540)%360)-180)*Math.min(1,dt*2);
    const remain=timeline.durationSec-timeline.positionSec-Math.max(0,(Date.now()-timeline.updatedAt)/1000);
    finale=isSong()&&timeline.playing&&timeline.durationSec>5&&remain>=0?ease((5-remain)/5):0;
    if(weatherMood.isRaining)trip.lastRain=Date.now();
    if(!demo)calendarStep(Date.now());
    if(special){
      specialTime+=dt;
      if(specialTime>(special==='welcome'?6:14)){
        if(special==='anniv'){
          trip.annualSeconds=driveTime;trip.annualKm=trip.km;trip.annualYear=new Date().getFullYear();
        }
        special='';resetCalmCooldown();checkpoint();
      }
    }
    mode=afk?'park':boot<4.5?'boot':special||(
      ['plane','sat','aurora','km','bats'].includes(evt.active)?evt.active:
      secret?'secret':bridgeAlpha?'bridge':arch?'tunnel':calendar==='winter'?'winter':'');
    elapsed=mode==='boot'?boot:special?specialTime:evt.t;
    const idle=scope.querySelector('.ui-idle');
    if(boot<4.5 && currentMode==='idle')idle.style.opacity=String(ease((boot-3)/1.4));
    else if(idle.style.opacity)idle.style.opacity='';
  }
  function newEvent(){
    if(evt.laneTarget!==0||bridgeAlpha||secret||arch)return false;
    if(currentMode!=='idle'&&!isSong())return false;
    let pick='';
    if(roadEvent())return true;
    if(!isSong()&&driveTime>=nextKm){pick='km';nextKm=driveTime+600}
    else if(october && Math.random()<(halloween ? .25 : .12))pick='bats';
    else if(!weatherMood.cloudCover && driveTime>=nextSky){
      const night=tint.stars>.6;
      pick=night?(Math.random()<.2?'aurora':Math.random()<.5?'sat':'plane'):'plane';
      nextSky=driveTime+720+Math.random()*1080;
    }
    if(!pick)return false;
    Object.assign(evt,{active:pick,t:0,dur:({km:7,plane:23,sat:19,aurora:45,bats:15})[pick]});
    return true;
  }
  function labels(){
    let title='',sub='',opacity=1;
    if(currentMode==='idle'&&!parked){
      const km=n=>formatDist(n,2);
      if(special){
        opacity=ease(specialTime/1.5)*ease((14-specialTime)/2);
        if(special==='welcome'){
          const h=screenDate().getHours();title=h>=6&&h<13?words.morning:h>=13&&h<21?words.afternoon:words.night;
          sub=km(trip.km)+' · '+(resumed?words.resume:words.driving);opacity=ease(specialTime)*ease(6-specialTime);
        }
        if(special==='birthday'){title=words.happy;sub=demo?"✦  ✦  ✦":new Date().toLocaleDateString(locale,{day:'numeric',month:'long'})}
        if(special==='year')title=words.year;
        if(special==='anniv'){
          title=words.anniv;
          sub=Math.floor((driveTime-trip.annualSeconds)/3600)+' H  ·  '+km(trip.km-trip.annualKm);
        }
      } else if(mode==='km'||(resumed && boot>=4.5 && boot<11)){
        const u=mode==='km'?evt.t:boot-4.5;
        opacity=ease(u)*ease(6.5-u);title=km(trip.km);sub=mode==='km'?words.distance:words.resume;
      }
    }
    if(heading.textContent!==title)heading.textContent=title;
    if(subtitle.textContent!==sub)subtitle.textContent=sub;
    caption.style.opacity=title?String(opacity):'0';
  }


function line(x,y,u,v,col,w=1){
 ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.strokeStyle=col;ctx.lineWidth=w;ctx.stroke()
}
function dot(x,y,r,col){
 ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fillStyle=col;ctx.fill()
}
function aura(x,y,r,col){
 const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col);g.addColorStop(1,'rgba(127,74,230,0)');
 ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r)
}
function pavement(t,route,dt){
 const X=(p,l)=>320+turn(p)+(33.28+248.32*p)*l,Y=p=>316.8+323.2*p;
 ctx.beginPath();
 const steps=bend?64:1;
 for(const l of [-1,1]) for(let i=0;i<=steps;i++){const p=l<0?i/steps:1-i/steps;ctx.lineTo(X(p,l),Y(p))}
 ctx.closePath();ctx.fillStyle=mode==='park'?'#100a1c':'rgba(6,3,14,.91)';ctx.fill();
 ctx.save();ctx.clip();
 if(wet()||bridgeAlpha){
  const rnd=mulberry32(126);
  ctx.globalAlpha=Math.max(.35*bridgeAlpha,wet());
  aura(320,335,116,'#b785fd78');
  for(let i=0;i<320;i++){
   const p=rnd()*.67,l=(rnd()-.5)*2,y=Y(p);
   const v=1-Math.abs(Math.abs(l)-.17);
   line(X(p,l),y,X(p,l)+rnd()*12,y,'rgba(216,166,255,'+(.34*v**4*rnd())+')',.8);
  }
  ctx.globalAlpha=1;
 }
 const seam=jointPhase(t);
 if(seam>0&&seam<1&&!parked){
   const p=seam**2.15;
   ctx.globalAlpha=.32*ease(seam*4);
   line(X(p,-1),Y(p),X(p,1),Y(p),'#8967a6',.6+p);
   line(X(p,-1),Y(p)+1,X(p,1),Y(p)+1,'#000',.8+p);
 }
 headlights(route,dt);
 ctx.restore();
 for(const s of [-1,1]){
  ctx.beginPath();for(let i=0;i<=steps;i++)ctx.lineTo(X(i/steps,s),Y(i/steps));
  ctx.strokeStyle='#c19be5bb';ctx.lineWidth=1.8;ctx.stroke();
  if(mode==='park')continue;
  for(let j=0;j<7;j++){
   const a=(j+t*.34%1)/7;
   ctx.beginPath();for(let k=0;k<=8;k++){const p=Math.min(1,a+k*.0069)**2.15;ctx.lineTo(X(p,s*.34),Y(p))}
   ctx.lineWidth=1+a*1.7;ctx.strokeStyle='rgba(236,215,255,'+(.18+a*.54)+')';ctx.stroke()
  }
 }
 if(parked>0){
  ctx.save();ctx.globalAlpha=ease(parked);water(t,1,316.8);
  const dock=ctx.createLinearGradient(0,390,0,640);dock.addColorStop(0,'#1d1033');dock.addColorStop(1,'#060311');ctx.fillStyle=dock;ctx.fillRect(0,391,640,249);
  for(let i=-5;i<=5;i++)line(320+i*74,391,320+i*122,640,'#8a6eb639',1);
  for(let i=0;i<6;i++)line(0,399+i*28+i*i*3,640,399+i*28+i*i*3,'#9979cf35',1);
   for(let x=0;x<=640;x+=44)line(x,372,x,395,'#9b79c9',2);
   line(0,372,640,372,'#dac3ff',1.8);line(0,394,640,394,'#6a519c',1);ctx.restore();
 }
}
function bridge(t){
 const phase=(.395+driveTime*.079)%1;
 ctx.save();ctx.globalAlpha=bridgeAlpha;
 for(const s of [-1,1]){line(320+s*36,317,320+s*294,640,'#ceafff',1.8);line(320+s*36,317,320+s*294,640,'#b572ff33',6)}
 ctx.save();ctx.lineCap='round';
 for(let i=4;i>=0;i--){
  const z=i+1-phase;
  const proj=q=>1/(.64+2.35*q);
  const a=proj(z);
  for(const s of [-1,1]){
   const X=k=>320+s*(36+217*k), Y=k=>317+272*k;
   const x=X(a),y=Y(a),h=630*a;
   ctx.globalAlpha=bridgeAlpha*ease((a-.06)/.2);
   const w=2+24*a;
   ctx.fillStyle='#130b24';ctx.fillRect(x-w*.5,y-h,w,h);
   line(x-w*.5,y-h,x-w*.5,y,'#b88af6',1+a*1.8);
   line(x+w*.5,y-h,x+w*.5,y,'#6c4a99',1+a);
   line(x-w*.5,y-h,x+w*.5,y-h,'#ebd9ff',2);
   for(let j=0;j<4;j++)line(x-w*.38,y-h+6+j*5*a,x+w*.38,y-h+6+j*5*a,'#946ed0',1);
   aura(x,y-h,18*a,'#e1caffaa');dot(x,y-h,1+2*a,'#fff2ff');
   if(s===1){
    const l=640-x;
    for(const f of [.15,.21]){
     const yy=y-h*(1-f);
     line(l,yy,x,yy,'#1c102c',5+5*a);line(l,yy+2,x,yy+2,'#ac86ef',1.4);
    }
   }
   for(let j=0;j<=60;j++){
    const u=j/60,q=z-u;if(q<.002)break;
    const k=proj(q),xx=X(k),yy=Y(k)-k*(96+495*(2*u-1)**2);
    if(j){
     const old=proj(q+1/60);
     line(X(old),Y(old)-old*(96+495*(2*(u-1/60)-1)**2),xx,yy,'#dec2ff',1.2+k*1.8)
    }
    if(j%4===0){
     line(xx,yy,xx,Y(k),'#ae84ed99',.65+k);
     dot(xx,Y(k),.9+1.6*k,'#fbebff');aura(xx,Y(k),14*k,'#b78affab');
    }
   }
  }
 }
 ctx.restore();ctx.restore();
}
function shine(t,w,h){
 if(!arch&&!isSong()&&!bridgeAlpha)return;
 const f=(t*.34)%1, power=isSong()?beat():.5+.5*Math.cos(TAU*(f-.64));
 ctx.save();ctx.globalCompositeOperation='screen';ctx.globalAlpha=(.16+power*.65)*(isSong()?1:Math.max(arch,bridgeAlpha));
 const color=isSong()?'hsl('+skyHue+',80%,78%)':'#cc9aff';
 line(-w*.35,-h*.19,w*.35,-h*.19,color,1.4);
 aura(0,-h*.21,w*.48,isSong()?'hsla('+skyHue+',78%,74%,.42)':color+'75');ctx.restore()
}
function heavens(t){
 if(kings){
   ctx.save();
   for(let j=0;j<3;j++){
     const x=205+j*32,y=158-j*9;
     ctx.globalAlpha=.78+.18*Math.sin(t+j);
     aura(x,y,15,'#ffdea98a');dot(x,y,1.8,'#fff5cd');
     line(x-4,y,x+4,y,'#ffe7ba',1);line(x,y-6,x,y+6,'#ffe7ba',1);
   }
   ctx.restore();
 }
 ctx.save();
 if((mode==='aurora'||secret)&&!weatherMood.cloudCover){
  ctx.globalCompositeOperation='screen';
  for(let k=0;k<2;k++){
   const g=ctx.createLinearGradient(0,-142,0,22);
   g.addColorStop(0,'#43249700');g.addColorStop(.76,k?'#b990ff98':'#51e2d991');g.addColorStop(.87,k?'#ae68fccc':'#7ef4ccbb');g.addColorStop(1,'#774adc00');
   ctx.fillStyle=g;
   for(let x=0;x<640;x+=2){
    let u=x/640;
    const y=170+45*Math.sin(u*6+t*.36+k)+16*Math.cos(u*14-t*.22)+k*28;
    ctx.globalAlpha=(secret ? .29*secret : .66*ease(elapsed/7)*ease((evt.dur-elapsed)/7))*(.76+.22*Math.sin(x*.087+t*.6)+.06*Math.sin(x*.41))*Math.sin(Math.PI*u);
    ctx.setTransform(1,0,0,1,x,y);ctx.fillRect(0,-142,2,164)
   }
   ctx.resetTransform();
  }
 }
 if((mode==='plane'||mode==='sat')&&!weatherMood.cloudCover){
  const x=640*elapsed/evt.dur,y=195-x*.13;
  if(mode==='plane'){
    ctx.translate(x,y);ctx.rotate(-.16);
    ctx.fillStyle='#d5ccff';ctx.beginPath();
    for(const p of [[-12,-2],[-8,-1],[-2,-1],[-5,-7],[-2,-7],[4,-1],[9,0],[4,1],[-2,7],[-5,7],[-2,1],[-10,1]])ctx.lineTo(...p);
    ctx.fill();dot(-4,7,1.4,'#ff778c');dot(-4,-7,1.4,'#75ffc6');
    if(elapsed%1.6<.15)aura(7,0,9,'white')
  }else{dot(x,y,1.7,'white');aura(x,y,8,'#be9eff')}
 }
 if(mode==='bats'){
   const f=elapsed/evt.dur;
   for(let i=0;i<4;i++){
     const x=685-825*f+i*54,y=134+22*Math.sin(i*1.7+elapsed*.7)+i*4;
     const size=.68+.12*i,wing=5*Math.sin(elapsed*6+i);
     ctx.save();ctx.translate(x,y);ctx.scale(size,size);
     ctx.globalAlpha=ease(f*9)*ease((1-f)*9);
     ctx.fillStyle='#13091b';
     for(const side of [-1,1]){
       ctx.save();ctx.scale(side,1);ctx.beginPath();
       ctx.moveTo(-.5,-2);ctx.lineTo(2,-5);ctx.lineTo(2,-1);
       ctx.quadraticCurveTo(8,-9-wing,16,-6-wing);
       ctx.quadraticCurveTo(11,-4-wing,11,1-wing*.6);
       ctx.quadraticCurveTo(7,-1-wing*.5,6,4-wing*.4);
       ctx.quadraticCurveTo(3,1,0,6);ctx.lineTo(-.5,-2);
       ctx.fill();ctx.restore();
     }
     ctx.restore();
   }
 }
 ctx.restore();
}
// The silhouette and the carved openings have separate light passes.
let lanternArt;
function harvestMoon(t,light){
  if(!lanternArt){
    const skin=new Path2D('M0 -55 C-13 -65 -24 -65 -37 -57 C-55 -62 -76 -44 -82 -19 C-94 24 -71 58 -47 57 Q-28 67 -12 61 Q0 66 15 61 Q37 67 49 56 C77 55 95 11 80 -25 C72 -47 55 -61 37 -57 Q20 -67 0 -55Z');
    const stem=new Path2D('M-11 -50 Q-11 -72 9 -87 L24 -82 Q5 -69 8 -49Z');
    const face=new Path2D('M-58 -27 Q-34 -21 -13 -6 Q-25 3 -39 -1 L-38 -8 L-46 -11 L-48 -5 Q-55 -11 -58 -27Z M58 -27 Q34 -21 13 -6 Q25 3 39 -1 L38 -8 L46 -11 L48 -5 Q55 -11 58 -27Z M0 -5 L-8 9 L8 9Z M-62 6 Q-52 15 -38 17 L-36 25 L-27 27 L-27 19 Q-11 23 10 21 L11 29 L22 27 L23 20 Q47 16 62 5 Q53 27 34 36 L31 29 L22 32 L23 40 Q9 45 -8 43 L-9 36 L-20 34 L-21 41 Q-51 33 -62 6Z');
    const art=document.createElement('canvas');
    art.width=440;art.height=380;
    const g=art.getContext('2d');
    g.setTransform(2,0,0,2,220,204);
    g.lineJoin='round';g.lineCap='round';
    g.fillStyle='#180b20';g.strokeStyle='#ffae5d';g.lineWidth=1.6;
    g.fill(stem);g.stroke(stem);
    g.strokeStyle='#ffb255';g.lineWidth=1.5;
    g.stroke(new Path2D('M-3 -57 C-13 -79 -34 -78 -31 -68 C-29 -62 -22 -66 -25 -70'));
    const rind=g.createLinearGradient(0,-64,0,62);
    rind.addColorStop(0,'#491629');rind.addColorStop(.29,'#1c0b21');rind.addColorStop(1,'#0c0619');
    g.fillStyle=rind;g.shadowColor='#ff6a17';g.shadowBlur=18;
    g.fill(skin);g.strokeStyle='#ffd38f';g.lineWidth=2;g.stroke(skin);g.shadowBlur=0;
    for(const side of [-1,1]){
      g.save();g.scale(side,1);g.strokeStyle='#cc523c88';g.lineWidth=1.5;
      g.stroke(new Path2D('M37 -57 C69 -43 78 35 49 56 M8 -56 C27 -48 32 -17 29 -15 M30 41 Q27 57 16 61'));
      g.strokeStyle='#fb854961';g.stroke(new Path2D('M5 -52 Q0 -42 0 -20 M0 50 L0 60'));
      g.restore();
    }
    g.shadowColor='#ff5200';g.shadowBlur=24;g.fillStyle='#ff6a18';g.fill(face);
    g.shadowBlur=8;g.fill(face);
    const candle=ctx.createLinearGradient(0,-32,0,44);
    // Gradient coordinates follow the transform at paint time.
    candle.addColorStop(0,'#ff9126');candle.addColorStop(.44,'#fff2ad');candle.addColorStop(.7,'#ffde72');candle.addColorStop(1,'#ff8624');
    lanternArt={art,face,candle};
  }
  ctx.save();ctx.translate(320,249);
  const flicker=.88+.06*Math.sin(t*3.1)+.04*Math.sin(t*7.7);
  ctx.globalAlpha=light*flicker;
  const halo=ctx.createRadialGradient(0,0,55,0,0,179);
  halo.addColorStop(0,'#ffda79');halo.addColorStop(.36,'#ff8521b5');halo.addColorStop(1,'#fc4e0000');
  ctx.fillStyle=halo;ctx.fillRect(-180,-180,360,360);
  ctx.globalAlpha=1;
  ctx.drawImage(lanternArt.art,-110,-102,220,190);
  ctx.globalAlpha=flicker*light;ctx.fillStyle=lanternArt.candle;ctx.fill(lanternArt.face);
  ctx.restore();
}

// The hanging point is measured from an opaque leaf, including sprite padding.
function hangingCharm(sprite,left,w,h,t,slot){
  if(!sprite.hook||h<84)return;
  const {u,v}=sprite.hook;
  const ghost=slot%3!==1;
  ctx.save();
  ctx.globalAlpha*=ease((h-84)/58)*.91;
  ctx.translate(left+w*u,(v-1)*h);
  const size=h/195;
  ctx.scale(size,size);
  ctx.rotate(.095*Math.sin(1.7*t+slot)+Math.min(.11,weatherMood.wind*.002));
  const drop=20+slot%4*4;
  line(0,0,0,drop,'#e1c0f0ac',1);
  ctx.translate(0,drop+10);
  if(ghost){
    const shroud=ctx.createLinearGradient(0,-10,0,14);
    shroud.addColorStop(0,'#fff6ec');shroud.addColorStop(1,'#b596df');
    ctx.fillStyle=shroud;
    ctx.beginPath();ctx.moveTo(-9,0);
    ctx.bezierCurveTo(-9,-14,9,-14,9,0);
    ctx.quadraticCurveTo(9,8,12,11);
    ctx.quadraticCurveTo(8,14,5,10);
    ctx.quadraticCurveTo(0,17,-4,10);
    ctx.quadraticCurveTo(-8,14,-12,11);
    ctx.quadraticCurveTo(-9,7,-9,0);ctx.fill();
    for(const x of [-3.4,3.4]){
      ctx.beginPath();ctx.ellipse(x,-1,1.65,2.7,0,0,TAU);ctx.fillStyle='#24102c';ctx.fill();
    }
    dot(0,4,1.3,'#452454');
  }else{
    aura(0,0,22,'#ff8634ac');
    line(-5,-9,5,-9,'#301428',3);
    ctx.fillStyle='#ff9f45';ctx.beginPath();ctx.moveTo(-6,-7);
    ctx.lineTo(6,-7);ctx.lineTo(4,6);ctx.lineTo(-4,6);ctx.closePath();ctx.fill();
    line(-4,7,4,7,'#36172a',2);
    line(0,-5,0,4,'#ffeb99',3);
  }
  ctx.restore();
}


function disc(x,y,r){
 if(isSong()&&currentCoverUrl){
   if(finale>0){
     ctx.save();ctx.globalCompositeOperation='screen';
     aura(x,y,r*(1.12+finale*.67),'rgba(197,159,255,'+finale*.8+')');
     ctx.restore();
   }
   return;
 }

 // Draw the illuminated limb and the elliptical terminator inside the eclipse.
 const phase=lunarAngle(skyClock());
 const bright=Math.cos(phase);
 const south=!demo&&typeof screenLat==='number'&&screenLat<0;
 ctx.save();ctx.translate(x,y);if((Math.sin(phase)<0)!==south)ctx.scale(-1,1);
 ctx.beginPath();ctx.arc(0,0,r,-Math.PI/2,Math.PI/2);
 for(let j=0;j<=96;j++){
   const a=Math.PI/2-j*Math.PI/96;
   ctx.lineTo(r*Math.cos(a)*bright,r*Math.sin(a));
 }
 ctx.closePath();ctx.clip();
 const g=ctx.createRadialGradient(r*.56,-r*.55,0,0,0,r*1.2);
 g.addColorStop(0,'#e1d2f3');g.addColorStop(.8,'#9682b1');g.addColorStop(1,'#443451');
 ctx.globalAlpha*=(.28+.67*tint.stars)*(1-.55*weatherMood.cloudCover);
 ctx.fillStyle=g;ctx.fillRect(-r,-r,r*2,r*2);
 const rng=mulberry32(53);
 for(let i=0;i<64;i++)dot((rng()-.5)*r*2,(rng()-.5)*r*2,rng()*8,'#30124915');
 ctx.restore();
}


function finishing(t){
 ctx.save();
 if(mode==='year'||mode==='birthday'){
  const birth=mode==='birthday';
  for(let i=0;i<3;i++){
   const p=((elapsed+1+i*1.6)%4.8)/2.75;if(p>1)continue;
   const x=[163,482,320][i],y=[202,196,110][i];
   const r=(1-(1-p)**3)*(birth?36:70);
   ctx.globalAlpha=Math.sin(Math.PI*p)*.95;
   for(let j=0;j<33;j++){
    const a=TAU*j/33,v=r*(j%2?.74:1);
    line(x+v*Math.cos(a),y+v*Math.sin(a)+32*p*p,x+v*.85*Math.cos(a),y+v*.85*Math.sin(a)+32*p*p,j%3?'#e6bbff':'#fff0bf',1.45)
   }
  }
 }
 if(mode==='boot' && currentMode==='idle'){
  ctx.fillStyle='rgba(3,1,7,'+(1-ease((elapsed-1.6)/2.4))+')';ctx.fillRect(0,0,640,640);
  scope.querySelector(".ui-idle").style.opacity=String(ease((elapsed-3)/1.4));ctx.globalAlpha=ease(elapsed/.55)*(1-ease((elapsed-1.4)/2.1));
  for(const s of [-1,1]){line(320+s*12,411,320+s*27,411,'#f77aff',2.4);aura(320+s*19,411,19,'#eb57ff99')}
  ctx.globalAlpha*=ease((elapsed-.55)/1.2);
  ctx.beginPath();ctx.arc(320,283,82,Math.PI,TAU);ctx.strokeStyle='#e7d4ff';ctx.lineWidth=2;ctx.stroke()
 }
 ctx.restore();labels();
}
function crystal(t){
 const seed=mulberry32(321);
 for(const side of [-1,1])for(let i=0;i<12;i++){
  const p=((i/12+t*.041)%1)**2, x=320+side*(85+p*340+seed()*50),y=317+p*194,h=34+seed()*115+p*162,w=h*.23;
  ctx.save();ctx.globalAlpha=secret*ease(p*18)*ease((1-p)*6);ctx.translate(x,y);ctx.rotate(side*.15);
  for(const [a,b,color] of [[-1,0,'#2a164c'],[0,1,'#100724']]){
    ctx.beginPath();ctx.moveTo(a*w,0);ctx.lineTo(a*w,-h*.64);ctx.lineTo(0,-h);ctx.lineTo(b*w,-h*.64);ctx.lineTo(b*w,0);ctx.closePath();
    ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#b190e6aa';ctx.lineWidth=.9;ctx.stroke()
  }
  ctx.restore()
 }
}

  function drawEclipseOverGrid(t, dtSec) {
    // Distance and time are advanced by direct() before rendering.
    const route=routeAt(driveTime);
    route.city*=1-ease(parked);route.peaks*=1-ease(parked);route.tunnel=arch;
    route.city=Math.max(route.city,.53*bridgeAlpha);
    route.coast=Math.max(route.coast,bridgeAlpha,ease(parked));
    if(Date.now()-lastTint>=1000 || lastTint>Date.now()){lastTint=Date.now();tint=palette(screenDate());}
    const cx = cw * 0.5;
    const horY = ch * 0.495;

    // 1. Deep obsidian-to-royal-violet night sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, ch);

    if(halloween){
      sky.addColorStop(0,'#10081e');
      sky.addColorStop(.16,'#3b142c');
      sky.addColorStop(.35,tint.stars>.6?'#a53f21':'#c55229');
      sky.addColorStop(.495,'#ff9951');
      sky.addColorStop(.496,'rgb('+tint.horizon+')');
    }else{
      sky.addColorStop(0,'rgb('+tint.top+')');
      sky.addColorStop(.495,isSong()?'hsl('+skyHue+',53%,24%)':'rgb('+tint.horizon+')');
    }
    sky.addColorStop(1, '#04020a');
    ctx.fillStyle = sky;

    ctx.fillRect(0, 0, cw, ch);

    // 2. Realistic deep-space starfield + occasional shooting star
    drawStarfield(t, dtSec);

    heavens(t);smallSky(t);
    // Random Event: Meteor Shower
    if (!weatherMood.cloudCover && evt.active === 'meteor') {
      for (const m of evt.meteors) {
        const localT = evt.t - m.delay;
        if (localT < 0 || localT > m.dur) continue;
        const p = localT / m.dur;
        const hx = (m.x + m.vx * localT) * cw;
        const hy = (m.y + m.vy * localT) * ch;
        const spd = Math.hypot(m.vx, m.vy);
        const tLen = cw * 0.095;
        const tx = hx - (m.vx / spd) * tLen;
        const ty = hy - (m.vy / spd) * tLen;
        const fade = Math.sin(p * Math.PI);
        const mg = ctx.createLinearGradient(tx, ty, hx, hy);
        mg.addColorStop(0, 'rgba(216,180,254,0)');
        mg.addColorStop(0.65, `rgba(216,180,254,${(fade * 0.5).toFixed(3)})`);
        mg.addColorStop(1, `rgba(255,255,255,${(fade * 0.95).toFixed(3)})`);
        ctx.strokeStyle = mg;
        ctx.lineWidth = Math.max(1.2, cw * 0.0025);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(hx, hy);
        ctx.stroke();
      }
    }

    // Random Event: Distant Amethyst Lightning
    let currentLightningFlash = 0;
    if (weatherMood.isStorm && evt.active === 'lightning' && evt.lightningPts.length > 1) {
      const p = evt.t / evt.dur;
      // Realistic double-flicker flash curve
      const flash = p < 0.18 ? (1 - p / 0.18) : (p > 0.28 && p < 0.62 ? Math.sin(((p - 0.28) / 0.34) * Math.PI) * 0.85 : 0);
      currentLightningFlash = flash;
      if (flash > 0.02) {
        ctx.save();
        ctx.fillStyle = `rgba(216, 180, 254, ${(flash * 0.16).toFixed(3)})`;
        ctx.fillRect(0, 0, cw, horY);

        ctx.shadowColor = 'rgba(192, 132, 252, 0.95)';
        ctx.shadowBlur = cw * 0.024;
        ctx.strokeStyle = `rgba(255, 250, 255, ${(flash * 0.95).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.3, cw * 0.003);
        ctx.beginPath();
        for (let i = 0; i < evt.lightningPts.length; i++) {
          const pt = evt.lightningPts[i];
          if (i === 0) ctx.moveTo(pt.x * cw, pt.y * ch);
          else ctx.lineTo(pt.x * cw, pt.y * ch);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2b. Soft backlit obsidian-amethyst clouds when cloudy / rainy / stormy
    drawSkyClouds(t, weatherMood.cloudCover, currentLightningFlash);

    // 3. Soft horizon atmospheric violet haze (adapts to album cover hue in Spotify mode)
    const song = isSong();
    const sh = Math.round(skyHue);
    const haze = ctx.createRadialGradient(cx, horY, cw * 0.02, cx, horY, cw * 0.46);
    haze.addColorStop(0, song ? `hsla(${sh}, 82%, 72%, 0.36)` : 'rgba('+tint.light+',.36)');
    haze.addColorStop(0.42, song ? `hsla(${sh}, 78%, 58%, 0.22)` : 'rgba(139, 92, 246, 0.18)');
    haze.addColorStop(1, song ? `hsla(${sh}, 78%, 58%, 0)` : 'rgba(139, 92, 246, 0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, cw, ch);

    // 4. Eclipse rising cleanly over the horizon (clipped at horizon line)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, cw, horY);
    ctx.clip();

    const eclipseY = horY - ch * 0.052;
    const eclipseR = cw * 0.128;
    const breath = 1 + Math.sin(t * 0.9) * 0.035;

    const blackout=evt.active==='total'?ease(evt.t/3)*ease((evt.dur-evt.t)/3):0;
    if(halloween&&!(isSong()&&currentCoverUrl)){
      harvestMoon(t,1-blackout);
    }else{
      ctx.globalAlpha=1-blackout;
      // Multi-layered luminous corona (ice white -> lilac -> amethyst)
      const corona = ctx.createRadialGradient(
        cx, eclipseY, eclipseR * 0.92,
        cx, eclipseY, eclipseR * 2.05 * breath
      );
      corona.addColorStop(0, 'rgba(255, 252, 255, 0.96)');
      corona.addColorStop(.18, song ? `hsla(${sh}, 84%, 76%, 0.72)` : 'rgba('+tint.light+',.72)');
      corona.addColorStop(0.48, song ? `hsla(${sh}, 80%, 60%, 0.32)` : 'rgba(168, 85, 247, 0.30)');
      corona.addColorStop(0.78, song ? `hsla(${sh}, 74%, 48%, 0.10)` : 'rgba(109, 40, 217, 0.09)');
      corona.addColorStop(1, song ? `hsla(${sh}, 74%, 48%, 0)` : 'rgba(109, 40, 217, 0)');
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(cx, eclipseY, eclipseR * 2.05 * breath, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha=1;
      // Abyssal black eclipse core
      ctx.fillStyle = '#030107';
      ctx.beginPath();
      ctx.arc(cx, eclipseY, eclipseR, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha=1-blackout;
      if(blackout<1)disc(cx,eclipseY,eclipseR);
      // Razor-sharp glowing upper rim
      const rimGrad = ctx.createLinearGradient(cx, eclipseY - eclipseR, cx, eclipseY + eclipseR * 0.6);
      rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      rimGrad.addColorStop(0.55, song ? `hsla(${sh}, 86%, 78%, 0.76)` : 'rgba(216, 180, 254, 0.72)');
      rimGrad.addColorStop(1, song ? `hsla(${sh}, 78%, 60%, 0.28)` : 'rgba(139, 92, 246, 0.25)');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = Math.max(1.6, cw * 0.0042);
      ctx.beginPath();
      ctx.arc(cx, eclipseY, eclipseR + cw * 0.001, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Random Event: Eclipse Solar Flare / Diamond Ring Pulse
    if (evt.active === 'flare') {
      const fp = evt.t / evt.dur;
      const intensity = Math.sin(fp * Math.PI);
      const fx = cx + Math.cos(evt.flareAngle) * eclipseR;
      const fy = eclipseY + Math.sin(evt.flareAngle) * eclipseR;

      // Expanding shockwave ring
      const waveR = eclipseR * (1.05 + fp * 1.45);
      ctx.strokeStyle = `rgba(233, 213, 255, ${((1 - fp) * 0.45).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.0, cw * 0.0025);
      ctx.beginPath();
      ctx.arc(cx, eclipseY, waveR, 0, Math.PI * 2);
      ctx.stroke();

      // Diamond-ring glint on rim
      const fg = ctx.createRadialGradient(fx, fy, 0, fx, fy, eclipseR * 0.75 * intensity + 2);
      fg.addColorStop(0, `rgba(255, 255, 255, ${(intensity * 0.98).toFixed(3)})`);
      fg.addColorStop(0.35, `rgba(216, 180, 254, ${(intensity * 0.65).toFixed(3)})`);
      fg.addColorStop(1, 'rgba(139, 92, 246, 0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(fx, fy, eclipseR * 0.75 * intensity + 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    morning(t,dtSec);
    beacon(t,route,horY);
    distantScene(route,horY);

    // 5. Smoothly scrolling 3D perspective Cyber Grid below the horizon
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, horY, cw, ch - horY);
    ctx.clip();

    // Subtle eclipse reflection shimmer on the center of the grid
    const refl = ctx.createRadialGradient(cx, horY, 0, cx, horY + ch * 0.14, cw * 0.34);
    refl.addColorStop(0, song ? `hsla(${sh}, 84%, 76%, 0.24)` : 'rgba(216, 180, 254, 0.22)');
    refl.addColorStop(1, song ? `hsla(${sh}, 78%, 58%, 0)` : 'rgba(139, 92, 246, 0)');
    ctx.fillStyle = refl;
    ctx.fillRect(0, horY, cw, ch - horY);

    if (song) {
      ctx.save();
      ctx.filter = `hue-rotate(${Math.round(skyHue - 272)}deg)`;
      ctx.drawImage(gridRays, 0, 0);
      ctx.restore();
    } else {
      ctx.drawImage(gridRays, 0, 0);
    }
    // Horizontal depth lines advancing smoothly toward viewer
    const rows = 10;
    const gridProgress = (t * 0.34) % 1;
    for (let r = 0; r < rows; r++) {
      const f = (r + gridProgress) / rows;
      const y = horY + Math.pow(f, 2.15) * (ch - horY);
      ctx.strokeStyle = song
        ? `hsla(${sh}, 84%, 72%, ${(0.14 + f * 0.54).toFixed(3)})`
        : `rgba(192, 132, 252, ${(0.14 + f * 0.54).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.9, cw * (0.0018 + f * 0.0018));
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cw, y);
      ctx.stroke();
    }

    water(t,route.coast,horY);
    const shore=route.coast*(1-bridgeAlpha)*(1-secret)*(1-ease(parked));
    if(shore>0)shoreline(t,horY,shore,null);
    // Glossy dark 3-lane coastal highway (car cruises cleanly in the center lane)
    const roadTopW = cw * 0.052;
    const roadBotW = cw * 0.44;
    pavement(t,route,dtSec);
    ctx.restore();
    // 6. Crisp glowing white-violet horizon beam
    const beam = ctx.createLinearGradient(cw * 0.04, horY, cw * 0.96, horY);
    beam.addColorStop(0, song ? `hsla(${sh}, 84%, 72%, 0.08)` : 'rgba(192, 132, 252, 0.08)');
    beam.addColorStop(0.5, 'rgba(255, 250, 255, 0.88)');
    beam.addColorStop(1, song ? `hsla(${sh}, 84%, 72%, 0.08)` : 'rgba(192, 132, 252, 0.08)');
    ctx.strokeStyle = beam;
    ctx.lineWidth = Math.max(1.4, cw * 0.003);
    ctx.beginPath();
    ctx.moveTo(0, horY);
    ctx.lineTo(cw, horY);
    ctx.stroke();

    if(bridgeAlpha)bridge(t);
    // 7. Holographic Cyber-Grid wireframe palm boulevard (6 profiles, smooth fade-in & smooth off-screen exit)
    // Keep a sparse roadside layer in music mode without obscuring coastal props or tunnels.
    const musicPalms=isRoad('palms') ? ease(musicTrees) : 0;
    const roadObjects=palmInstances.slice();
    if(shore>0)shoreline(t,horY,shore,roadObjects);
    const objectDepth=p=>p.coastal?p.depth:Math.max(0,plotPosition(p))**2.05*1.07;
    roadObjects.sort((a,b)=>objectDepth(a)-objectDepth(b));
    for(const p of roadObjects){
      if(p.coastal){p.paint();continue}
      const position=plotPosition(p);
      if(position<=0)continue;
      const depth=Math.pow(position,2.05);
      const groundDepth=depth*1.07;
      const baseY=horY+groundDepth*(ch-horY);
      if(p.roadside){
        if(evt.site===p && (evt.active==='station'||evt.active==='sign'))roadside(p,groundDepth,baseY);
        continue;
      }
      if(mode==="birthday")continue;
      const prof = palmProfiles[p.profile] || palmProfiles[0];
      const spr = palmSprites[prof.idx];
      if (!spr || !spr.ready || !spr.wire) continue;
      const roadHalfAtDepth = roadTopW + depth * (roadBotW - roadTopW);
      const sideOffset = roadHalfAtDepth + cw * (0.032 + p.extraOffset * (0.35 + depth) + depth * 0.065);
      const palmH = ch * (0.095 + depth * 0.44) * p.heightScale * prof.hMult;
      const palmW = palmH * (spr.wire.width / spr.wire.height) * prof.wMult;
      const anchorX = typeof spr.anchorX === 'number' ? spr.anchorX : 0.4;

      // Smooth fade-in at horizon AND smooth fade-out as it passes off the circular screen (zero pop!)
      const fadeIn = Math.min(1, p.f * 2.8);
      const fadeOut = p.f > 0.96 ? Math.max(0, 1 - (p.f - 0.96) / (PALM_MAX_F - 0.96)) : 1;
      const normal=(1-route.peaks)*(p.slot%3===0 && isRoad('palms') ? 1 : 1-route.city);
      const trees=Math.max(normal,p.slot%3===2 ? 0 : musicPalms*.9);
      const alpha=fadeIn*fadeOut*(1-route.tunnel)*(1-route.coast)*trees;
      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx + turn((baseY-horY)/(ch-horY)) + p.side * sideOffset, baseY);
      if (p.side < 0) ctx.scale(-1, 1);
      ctx.rotate((prof.tilt||0)+Math.min(.026,weatherMood.wind*.0008)*Math.sin(t*1.35+p.extraOffset*27)*p.side);
      ctx.drawImage(spr.wire, -palmW * anchorX, -palmH, palmW, palmH);
      if(october)hangingCharm(spr.wire,-palmW*anchorX,palmW,palmH,t,p.slot);
      else palmLights(spr.wire,-palmW*anchorX,palmW,palmH,t);

      // Triple-trunk oasis cluster: add a shorter companion wireframe royal palm beside the base
      if (prof.cluster && palmSprites[2].ready && palmSprites[2].wire) {
        const subImg = palmSprites[2].wire;
        const subH = palmH * 0.68;
        const subW = subH * (subImg.width / subImg.height);
        ctx.rotate(-0.14);
        ctx.drawImage(subImg, palmW * 0.04, -subH, subW, subH);
        palmLights(subImg,palmW*.04,subW,subH,t);
      }
      ctx.restore();
    }

    if(secret)crystal(t);
    tunnel(t,route.tunnel,horY);
    mountainMist(t,route,horY);
    atmosphere(t,horY);tunnelExit();
    // Dynamic Multi-Vehicle Traffic (3 overtaking models + 3 oncoming models, sorted back-to-front)
    passingFlash();
    const trafficWithDepth = trafficCars.filter(c=>!(c.delay>0)).map((c) => {
      const lin = c.type === 'overtake' ? Math.max(0, 1 - c.progress) : Math.min(1, c.progress);
      return { c, lin, depth: Math.pow(lin, 2.05) };
    }).sort((a, b) => a.depth - b.depth);

    for (const item of trafficWithDepth) {
      const { c, lin, depth } = item;
      const m = c.model;
      if (!m || !m.ready) continue;

      const ty = horY + depth * (ch - horY) * 1.05;
      const roadHalf = roadTopW + depth * (roadBotW - roadTopW);
      const laneOffset = roadHalf * 0.67 * c.side;
      const tx = cx + turn(depth*1.05) + laneOffset;
      const tCarW = roadHalf * m.widthMult;
      const tCarH = tCarW * (m.img.naturalHeight / m.img.naturalWidth);
      const alpha = Math.min(1, lin * 3.5) * Math.min(1, (1 - Math.max(0, depth - 0.85) / 0.15));

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);

      if (c.type === 'overtake') {
        // Realistic flat underbody neon spill + soft wet-road taillight reflection (no hard circle!)
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const spillG = ctx.createLinearGradient(tx, ty + tCarH * 0.36, tx, ty + tCarH * 0.85);
        spillG.addColorStop(0, m.glow);
        spillG.addColorStop(0.45, m.glow.replace(/[\d.]+\)$/, '0.16)'));
        spillG.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = spillG;
        ctx.beginPath();
        ctx.moveTo(tx - tCarW * 0.42, ty + tCarH * 0.40);
        ctx.lineTo(tx + tCarW * 0.42, ty + tCarH * 0.40);
        ctx.lineTo(tx + tCarW * 0.62, ty + tCarH * 0.85);
        ctx.lineTo(tx - tCarW * 0.62, ty + tCarH * 0.85);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.drawImage(m.minimal || m.img, tx - tCarW / 2, ty - tCarH / 2, tCarW, tCarH);
      } else {
        // Oncoming vehicle with soft tapered twin headlight beams on the wet asphalt
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const beamLen = tCarH * 1.15;
        for (const s of [-1, 1]) {
          const hx = tx + s * tCarW * 0.28;
          const hy = ty + tCarH * 0.14;
          const bg = ctx.createLinearGradient(hx, hy, hx + s * tCarW * 0.12, hy + beamLen);
          bg.addColorStop(0, m.beam);
          bg.addColorStop(0.38, 'rgba(224, 231, 255, 0.14)');
          bg.addColorStop(1, 'rgba(192, 132, 252, 0)');
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.moveTo(hx - tCarW * 0.08, hy);
          ctx.lineTo(hx + tCarW * 0.08, hy);
          ctx.lineTo(hx + tCarW * 0.34, hy + beamLen);
          ctx.lineTo(hx - tCarW * 0.22, hy + beamLen);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        ctx.fillStyle = 'rgba(2, 1, 6, 0.65)';
        ctx.beginPath();
        ctx.ellipse(tx, ty + tCarH * 0.46, tCarW * 0.48, tCarH * 0.12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.drawImage(m.minimal || m.img, tx - tCarW / 2, ty - tCarH / 2, tCarW, tCarH);
      }
      ctx.restore();
    }

    // 8. Stylized synthwave supercar (organic suspension pitch/roll, dynamic light sweep, exhaust haze & rolling treads)
    if (selectedEntry.ready) {
      const carSprite = selectedEntry.minimal || selectedEntry.img;
      const carYBase = ch * 0.642;
      const carDepth = (carYBase - horY) / (ch - horY);
      const roadHalfAtCar = roadTopW + carDepth * (roadBotW - roadTopW);
      const centerLaneWidth = roadHalfAtCar * 0.68; // Distance between the two dashed lane lines
      const carW = centerLaneWidth * 0.90;          // Fits naturally inside its lane with margin
      const carH = carW * (carSprite.height / carSprite.width);
      const laneShiftX = evt.lanePos * (roadHalfAtCar * 0.67);
      const microDriftX = Math.sin(t * 0.48) * (centerLaneWidth * 0.022);

      // Realistic road-joint suspension compression (asymmetric damped bump, NOT a cartoon bounce)
      const roadWave = Math.sin(t * 2.7) * 0.55 + Math.sin(t * 6.3 + 1.4) * 0.45;
      const suspCompress = Math.max(0, roadWave - 0.35) * (ch * 0.0024);
      const nitroSquatY = evt.speedBoost * (ch * 0.0045);
      const carX = cx + turn(carDepth)+laneShiftX+microDriftX;
      const carY = carYBase + suspCompress + nitroSquatY + compression(t,carH);

      // Natural suspension roll: leans into lane changes + subtle road camber sway
      const roadRoll = Math.sin(t * 1.9) * 0.007 + Math.cos(t * 4.1) * 0.004;
      const bodyRoll = Math.max(-0.05, Math.min(0.05, evt.laneVel * 0.032 + roadRoll));
      // Subtle vertical chassis squash during nitro squat / road joint compression
      const squashY = 1 - (suspCompress / (ch * 0.055)) - evt.speedBoost * 0.018;
      const stretchX = 1 + (1 - squashY) * 0.5;

      ctx.save();
      ctx.translate(carX, carY);

      // Firm asphalt contact shadow directly under tires & chassis (tightens slightly on suspension compression)
      ctx.fillStyle = 'rgba(2, 1, 6, 0.80)';
      ctx.beginPath();
      ctx.ellipse(0, carH * 0.48, carW * 0.51 * stretchX, carH * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();

      wheelSpray(t,carW,carH);
      // Subtle ambient exhaust vapor wisps streaming softly backward during normal cruising
      if (evt.speedBoost <= 0.15) {
        ctx.save();
        for (let w = 0; w < 4; w++) {
          const wf = (t * 0.95 + w * 0.25) % 1;
          const side = w % 2 === 0 ? -1 : 1;
          const wx = side * carW * (0.16 + wf * 0.05) + Math.sin(t * 3 + w) * carW * 0.015;
          const wy = carH * (.31 + wf*(.14+.24*vaporHeat));
          const wr = carW * (.034 + wf*(.057+.09*vaporHeat));
          const wa = Math.sin(wf * Math.PI) * (.055+.21*vaporHeat);
          const wg = ctx.createRadialGradient(wx, wy, 0, wx, wy, wr);
          wg.addColorStop(0, `rgba(216, 180, 254, ${wa.toFixed(3)})`);
          wg.addColorStop(1, 'rgba(139, 92, 246, 0)');
          ctx.fillStyle = wg;
          ctx.beginPath();
          ctx.arc(wx, wy, wr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Realistic underbody neon strip + soft wet-asphalt taillight reflection (zero circular edge!)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const boostMul = isSong()?1+beat()*1.8+finale*.65:evt.speedBoost>.2?1.4:1;

      // 1. Wide, flat underbody neon spill hugging tightly between the rear tires
      ctx.save();
      ctx.translate(0, carH * 0.46);
      ctx.scale(1, 0.26); // Stretch radial gradient cleanly into a flat ground plane (never clipped!)
      const underG = ctx.createRadialGradient(0, 0, carW * 0.04, 0, 0, carW * 0.62);
      underG.addColorStop(0, song ? `hsla(${sh}, 86%, 68%, ${(0.52 * boostMul).toFixed(3)})` : `rgba(217, 70, 239, ${(0.52 * boostMul).toFixed(3)})`);
      underG.addColorStop(0.45, song ? `hsla(${sh}, 82%, 60%, ${(0.24 * boostMul).toFixed(3)})` : `rgba(168, 85, 247, ${(0.24 * boostMul).toFixed(3)})`);
      underG.addColorStop(0.8, song ? `hsla(${sh}, 76%, 54%, ${(0.07 * boostMul).toFixed(3)})` : `rgba(139, 92, 246, ${(0.07 * boostMul).toFixed(3)})`);
      underG.addColorStop(1, song ? `hsla(${sh}, 76%, 54%, 0)` : 'rgba(139, 92, 246, 0)');
      if(song)underG.addColorStop(.19,'hsla('+sh+',84%,65%,'+Math.min(.86,.3+.55*beat())+')');
      ctx.fillStyle = underG;
      ctx.beginPath();
      ctx.arc(0, 0, carW * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2. Soft wet-asphalt taillight reflection streaking backward beneath the rear bumper
      const rainReflMul = 1+wet()*.65;
      const reflLen = carH * (0.62+wet()*.16);
      const reflG = ctx.createLinearGradient(0, carH * 0.38, 0, carH * 0.38 + reflLen);
      reflG.addColorStop(0, song ? `hsla(${sh}, 86%, 72%, ${Math.min(0.65, 0.28 * boostMul * rainReflMul).toFixed(3)})` : `rgba(232, 121, 249, ${Math.min(0.65, 0.28 * boostMul * rainReflMul).toFixed(3)})`);
      reflG.addColorStop(0.42, song ? `hsla(${sh}, 82%, 60%, ${Math.min(0.35, 0.11 * boostMul * rainReflMul).toFixed(3)})` : `rgba(168, 85, 247, ${Math.min(0.35, 0.11 * boostMul * rainReflMul).toFixed(3)})`);
      reflG.addColorStop(1, song ? `hsla(${sh}, 76%, 54%, 0)` : 'rgba(139, 92, 246, 0)');
      ctx.fillStyle = reflG;
      ctx.beginPath();
      ctx.moveTo(-carW * 0.40, carH * 0.42);
      ctx.lineTo(carW * 0.40, carH * 0.42);
      ctx.lineTo(carW * 0.54, carH * 0.38 + reflLen);
      ctx.lineTo(-carW * 0.54, carH * 0.38 + reflLen);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Fast-scrolling tire roll phase for rubber tread animation
      const tireRollPhase = (t * 22) % 1;

      // Apply organic suspension roll + subtle vertical compression to chassis
      ctx.rotate(bodyRoll + turn(.12)/cw*.23);
      ctx.scale(stretchX, squashY);
      ctx.drawImage(carSprite, -carW / 2, -carH / 2, carW, carH);

      shine(t,carW,carH);
      // Dynamic passing-light specular sheen gliding across the rear bodywork/wing
      const sheenPos = ((t * 0.35) % 1) * 2.2 - 1.1; // sweeps left-to-right smoothly
      if (Math.abs(sheenPos) < 0.72) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const sx = sheenPos * carW * 0.65;
        const sg = ctx.createLinearGradient(sx - carW * 0.16, -carH * 0.45, sx + carW * 0.16, carH * 0.2);
        sg.addColorStop(0, 'rgba(255, 255, 255, 0)');
        sg.addColorStop(0.5, 'rgba(233, 213, 255, 0.16)');
        sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = sg;
        ctx.fillRect(-carW * 0.44, -carH * 0.46, carW * 0.88, carH * 0.56);
        ctx.restore();
      }

      // Animated rolling rubber tire treads across left & right rear tires (synced to road speed)
      const treadBars = 4;
      for (const side of [-1, 1]) {
        const tireLeft = side < 0 ? -carW * 0.475 : carW * 0.315;
        const tireW = carW * 0.16;
        const tireTop = carH * 0.23;
        const tireH = carH * 0.255;

        ctx.save();
        ctx.beginPath();
        ctx.rect(tireLeft, tireTop, tireW, tireH);
        ctx.clip();
        for (let b = 0; b < treadBars; b++) {
          const bf = (b + tireRollPhase) / treadBars;
          const by = tireTop + bf * tireH;
          const edgeAlpha = Math.sin(bf * Math.PI) * 0.42;
          ctx.fillStyle = `rgba(216, 180, 254, ${edgeAlpha.toFixed(3)})`;
          ctx.fillRect(tireLeft + tireW * 0.12, by, tireW * 0.76, Math.max(1.2, tireH * 0.11));
        }
        ctx.restore();
      }

      hazards(carW,carH);
      // Random Event: Turn signal blink before/during lane change
      if (evt.blinkSide !== 0 && Math.floor(evt.t * 5) % 2 === 0) {
        const bx = evt.blinkSide * carW * 0.36;
        const by = -carH * 0.01;
        const bg = ctx.createRadialGradient(bx, by, 0, bx, by, carW * 0.18);
        bg.addColorStop(0, 'rgba(251, 191, 36, 0.95)');
        bg.addColorStop(0.5, 'rgba(251, 191, 36, 0.42)');
        bg.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(bx, by, carW * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }

      // Random Event: Quad-Exhaust Supersonic Nitro Afterburner + Mach Diamonds + Sparks
      if (evt.speedBoost > 0.08) {
        const b = Math.min(1, evt.speedBoost / 1.35);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        // Intense plasma splash illuminating the wet asphalt behind the diffuser (smoothly projected, zero hard edge)
        ctx.save();
        ctx.translate(0, carH * 0.50);
        ctx.scale(1, 0.42);
        const splash = ctx.createRadialGradient(0, 0, carW * 0.04, 0, 0, carW * 0.72);
        splash.addColorStop(0, `rgba(125, 211, 252, ${(b * 0.48).toFixed(3)})`);
        splash.addColorStop(0.35, `rgba(192, 132, 252, ${(b * 0.40).toFixed(3)})`);
        splash.addColorStop(0.75, `rgba(139, 92, 246, ${(b * 0.14).toFixed(3)})`);
        splash.addColorStop(1, 'rgba(139, 92, 246, 0)');
        ctx.fillStyle = splash;
        ctx.beginPath();
        ctx.arc(0, 0, carW * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 4 real exhaust pipes (inner & outer left/right pairs)
        const pipes = [
          { x: -carW * 0.195, scale: 0.92, ph: 0.0 },
          { x: -carW * 0.135, scale: 1.08, ph: 1.7 },
          { x:  carW * 0.135, scale: 1.08, ph: 3.1 },
          { x:  carW * 0.195, scale: 0.92, ph: 4.6 },
        ];
        const nozzleY = carH * 0.255;

        for (const pipe of pipes) {
          const flk = 0.82 + 0.24 * Math.sin(t * 58 + pipe.ph) + 0.12 * Math.cos(t * 95 + pipe.ph * 2);
          const len = carH * (0.34 + b * 0.56) * pipe.scale * flk;
          const baseW = carW * 0.042 * pipe.scale;
          const tipX = pipe.x + Math.sin(t * 42 + pipe.ph) * (carW * 0.008);

          // 1. Outer violet-magenta plasma flame tongue
          const outerG = ctx.createLinearGradient(pipe.x, nozzleY, tipX, nozzleY + len);
          outerG.addColorStop(0, `rgba(255, 255, 255, ${(b * 0.95).toFixed(3)})`);
          outerG.addColorStop(0.22, `rgba(56, 189, 248, ${(b * 0.92).toFixed(3)})`);
          outerG.addColorStop(0.55, `rgba(192, 132, 252, ${(b * 0.78).toFixed(3)})`);
          outerG.addColorStop(0.85, `rgba(217, 70, 239, ${(b * 0.32).toFixed(3)})`);
          outerG.addColorStop(1, 'rgba(139, 92, 246, 0)');
          ctx.fillStyle = outerG;
          ctx.beginPath();
          ctx.moveTo(pipe.x - baseW, nozzleY);
          ctx.quadraticCurveTo(pipe.x - baseW * 1.45, nozzleY + len * 0.32, tipX, nozzleY + len);
          ctx.quadraticCurveTo(pipe.x + baseW * 1.45, nozzleY + len * 0.32, pipe.x + baseW, nozzleY);
          ctx.closePath();
          ctx.fill();

          // 2. Crisp electric cyan-white inner jet core
          const coreLen = len * 0.58;
          const coreG = ctx.createLinearGradient(pipe.x, nozzleY, pipe.x, nozzleY + coreLen);
          coreG.addColorStop(0, `rgba(255, 255, 255, ${b.toFixed(3)})`);
          coreG.addColorStop(0.5, `rgba(186, 230, 253, ${(b * 0.92).toFixed(3)})`);
          coreG.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = coreG;
          ctx.beginPath();
          ctx.moveTo(pipe.x - baseW * 0.55, nozzleY);
          ctx.quadraticCurveTo(pipe.x - baseW * 0.72, nozzleY + coreLen * 0.35, pipe.x, nozzleY + coreLen);
          ctx.quadraticCurveTo(pipe.x + baseW * 0.72, nozzleY + coreLen * 0.35, pipe.x + baseW * 0.55, nozzleY);
          ctx.closePath();
          ctx.fill();

          // 3. Two bright supersonic Mach shock diamonds inside the jet
          for (const df of [0.24, 0.48]) {
            const dy = nozzleY + len * df;
            const dr = baseW * (0.68 - df * 0.45);
            ctx.fillStyle = `rgba(255, 255, 255, ${(b * (0.9 - df)).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(pipe.x, dy - dr * 1.3);
            ctx.lineTo(pipe.x + dr * 0.75, dy);
            ctx.lineTo(pipe.x, dy + dr * 1.3);
            ctx.lineTo(pipe.x - dr * 0.75, dy);
            ctx.closePath();
            ctx.fill();
          }
        }

        // 4. Hot flying exhaust sparks streaking backward
        for (let sp = 0; sp < 10; sp++) {
          const sf = (t * 6.5 + sp * 0.37) % 1;
          const fromLeft = sp % 2 === 0;
          const sx0 = (fromLeft ? -carW * 0.165 : carW * 0.165) + Math.sin(sp * 9.3) * carW * 0.04;
          const sx = sx0 + Math.sin(sp * 4.7) * carW * 0.14 * sf;
          const sy = nozzleY + carH * (0.12 + sf * 0.92);
          const sa = (1 - sf) * b * 0.92;
          ctx.strokeStyle = sp % 3 === 0
            ? `rgba(255, 255, 255, ${sa.toFixed(3)})`
            : `rgba(232, 121, 249, ${sa.toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, carW * 0.012);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx, sy + carH * 0.085);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Subtle pulsing bloom over the LED taillight bar + vivid crimson brake lights on deceleration / parking
      const tailPulse = 0.22 + 0.12 * Math.sin(t * 3.2) + evt.speedBoost * 0.18;
      const tailGrad = ctx.createRadialGradient(0, -carH * 0.01, carW * 0.05, 0, -carH * 0.01, carW * 0.46);
      tailGrad.addColorStop(0, `rgba(232, 121, 249, ${Math.min(0.65, tailPulse).toFixed(3)})`);
      tailGrad.addColorStop(0.6, `rgba(192, 132, 252, ${Math.min(0.35, tailPulse * 0.45).toFixed(3)})`);
      tailGrad.addColorStop(1, 'rgba(192, 132, 252, 0)');
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = tailGrad;
      ctx.beginPath();
      ctx.ellipse(0, -carH * 0.01, carW * 0.48, carH * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();

      if (brakeGlow > 0.03) {
        const bg = Math.min(1, brakeGlow);
        // Twin crimson LED brake lamps on left/right rear clusters
        for (const side of [-1, 1]) {
          const bx = side * carW * 0.27;
          const by = -carH * 0.01;
          const brG = ctx.createRadialGradient(bx, by, carW * 0.02, bx, by, carW * 0.24);
          brG.addColorStop(0, `rgba(255, 65, 85, ${(bg * 0.92).toFixed(3)})`);
          brG.addColorStop(0.45, `rgba(239, 28, 56, ${(bg * 0.52).toFixed(3)})`);
          brG.addColorStop(1, 'rgba(220, 20, 48, 0)');
          ctx.fillStyle = brG;
          ctx.beginPath();
          ctx.ellipse(bx, by, carW * 0.24, carH * 0.13, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        // Subtle red brake-light spill onto asphalt behind the bumper
        const roadBrake = ctx.createRadialGradient(0, carH * 0.42, carW * 0.04, 0, carH * 0.42, carW * 0.52);
        roadBrake.addColorStop(0, `rgba(244, 36, 68, ${(bg * 0.36).toFixed(3)})`);
        roadBrake.addColorStop(1, 'rgba(220, 20, 48, 0)');
        ctx.fillStyle = roadBrake;
        ctx.beginPath();
        ctx.ellipse(0, carH * 0.42, carW * 0.52, carH * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Peripheral warp speedlines during nitro (in screen space)
      if (evt.speedBoost > 0.12) {
        const b = Math.min(1, evt.speedBoost / 1.35);
        ctx.save();
        for (let k = 0; k < 12; k++) {
          const ang = (k / 12) * Math.PI * 2 + (t * 0.3);
          const r0 = cw * (0.34 + ((k * 17) % 10) * 0.008);
          const r1 = cw * 0.48;
          ctx.strokeStyle = `rgba(233, 213, 255, ${(b * 0.22).toFixed(3)})`;
          ctx.lineWidth = Math.max(1, cw * 0.002);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ang) * r0, ch * 0.5 + Math.sin(ang) * r0);
          ctx.lineTo(cx + Math.cos(ang) * r1, ch * 0.5 + Math.sin(ang) * r1);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  function drawWatchDialAndSeconds() {
    const cx = cw * 0.5;
    const cy = ch * 0.5;
    const ringR = cw * 0.455;

    ctx.save();

    // 12 minimalist luxury watch ticks around the outer perimeter
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const isCardinal = i % 3 === 0;
      const innerR = ringR - cw * (isCardinal ? 0.022 : 0.012);
      const outerR = ringR - cw * 0.003;

      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * innerR, cy + Math.sin(ang) * innerR);
      ctx.lineTo(cx + Math.cos(ang) * outerR, cy + Math.sin(ang) * outerR);
      ctx.strokeStyle = isCardinal ? 'rgba(233, 213, 255, 0.36)' : 'rgba(192, 132, 252, 0.2)';
      ctx.lineWidth = Math.max(1.2, cw * (isCardinal ? 0.0032 : 0.002));
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Real smooth seconds hand + luminous comet trail (1 exact lap = 60s; top = :00)
    const now = screenDate();
    updateClock(now);
    const secs = now.getSeconds() + now.getMilliseconds() / 1000;
    const headAngle = (secs / 60) * Math.PI * 2 - Math.PI / 2;
    const trailArc = (30 * Math.PI) / 180; // 30-degree fading tail
    const steps = 18;

    // Soft celebratory glow on the 12 o'clock mark right as a new minute begins
    if (secs < 0.85) {
      const pulse = 1 - secs / 0.85;
      const topX = cx;
      const topY = cy - ringR;
      const pulseR = cw * (0.016 + (1 - pulse) * 0.022);
      const pGrad = ctx.createRadialGradient(topX, topY, 0, topX, topY, pulseR);
      pGrad.addColorStop(0, `rgba(255, 255, 255, ${(pulse * 0.75).toFixed(3)})`);
      pGrad.addColorStop(0.5, `rgba(216, 180, 254, ${(pulse * 0.42).toFixed(3)})`);
      pGrad.addColorStop(1, 'rgba(139, 92, 246, 0)');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(topX, topY, pulseR, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let s = 0; s < steps; s++) {
      const f0 = s / steps;
      const f1 = (s + 1) / steps;
      const a0 = headAngle - trailArc * (1 - f0);
      const a1 = headAngle - trailArc * (1 - f1);
      const alpha = f1 * f1 * 0.65;

      ctx.beginPath();
      ctx.arc(cx, cy, ringR, a0, a1);
      ctx.strokeStyle = `rgba(216, 180, 254, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(1.6, cw * (0.0022 + f1 * 0.0024));
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Glowing tip dot
    const tipX = cx + Math.cos(headAngle) * ringR;
    const tipY = cy + Math.sin(headAngle) * ringR;
    const tipGlow = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, cw * 0.017);
    tipGlow.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    tipGlow.addColorStop(0.35, 'rgba(216, 180, 254, 0.85)');
    tipGlow.addColorStop(1, 'rgba(139, 92, 246, 0)');
    ctx.fillStyle = tipGlow;
    ctx.beginPath();
    ctx.arc(tipX, tipY, cw * 0.017, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // Keep the road clock independent of the display refresh rate.
  let frameDue=0,shiftX=0,shiftY=0,lastShift=-Infinity;
  function tick(ts) {
    const fps=Math.min(profile.fps,parked===1&&currentMode==='afk'?12:currentMode==='gaming'?20:profile.fps);
    if(ts+.6<frameDue){requestAnimationFrame(tick);return}
    const interval=1000/fps;
    frameDue=(ts-frameDue>interval?ts:frameDue)+interval;
    if(!preview&&ts-lastShift>1000){
      lastShift=ts;
      shiftX=2*Math.sin(ts/91000);shiftY=2*Math.sin(ts/133000);
      scope.style.setProperty('--drift',shiftX/6.4+'% '+shiftY/6.4+'%');
    }
    const dtSec = lastFrameTs ? Math.min(.11, (ts - lastFrameTs) / 1000) : 0.016;
    const frameSeconds=(ts-lastFrameTs)/1000;
    const clockDt=lastFrameTs && frameSeconds<1 ? frameSeconds : dtSec;
    lastFrameTs = ts;
    if(!ready && ts<1200){requestAnimationFrame(tick);return;}

    sessionStep(dtSec);
    gantryClearance();
    if(jump)driveTime=jump.from+jump.length*ease((ts-jump.at)/8000);
    direct(dtSec,jump?0:clockDt);
    els.spotifyBackdrop.classList.toggle('ending',finale>.1);
    if (!isSpotifyMode || highway || ts<fadeUntil || shutdownTime) {
      // Smoothly damp heat, organic PC load speed, and crimson brake lights on deceleration/parking
      const targetLoad = Math.max(metricsState.cpuLoad || 0, metricsState.gpuLoad || 0) / 100;
      const loadDelta = targetLoad - smoothLoad;
      smoothLoad += loadDelta * Math.min(1, dtSec * 0.85);
      const isBraking = (parked > 0.02 && parked < 0.96) || (shutdownTime > 0 && shutdownTime < 0.9) || (loadDelta < -0.06 && prevLoad > 0.18);
      const targetBrake = isBraking ? Math.min(1, (parked > 0.02 || shutdownTime > 0) ? 1 : Math.min(1, -loadDelta * 3.8)) : 0;
      brakeGlow += (targetBrake - brakeGlow) * Math.min(1, dtSec * (targetBrake > brakeGlow ? 6.5 : 2.8));
      prevLoad = smoothLoad;
      if(!parked && !special && boot>4.5)stepRandomEvents(dtSec);
      stepTrafficAndPalms(dtSec*speed());
      smoothHeat += (metricsState.heatFactor - smoothHeat) * Math.min(1, dtSec * 2.5);
      ambientPhase += dtSec * speed() * (0.55 + smoothHeat * 0.45 + evt.speedBoost * 0.95);
      const t = ambientPhase;
      ctx.clearRect(0, 0, cw, ch);

      // 1. Eclipse over 3D Cyber Grid + realistic deep-space starfield
      drawEclipseOverGrid(t, dtSec);

      // 1b. Subtle live weather rain & thunderstorm overlay when it's raining in your city
      if (weatherMood.isRaining) {
        ctx.save();
        const isStorm = weatherMood.isStorm;
        const dropCount = isStorm ? 44 : 28;
        const dropAlpha = isStorm ? 0.36 : 0.30;
        for (let r = 0; r < dropCount; r++) {
          const rx = ((r * 73 + t * (isStorm ? 28 : 22)) % 100) / 100 * cw;
          const ry = (((r * 41) / 100 + t * (isStorm ? 1.65 : 1.38) + (r % 3) * 0.22) % 1.15 - 0.08) * ch;
          const rLen = ch * (0.030 + (r % 4) * 0.008);
          const slant = isStorm ? 0.22 : 0.18;
          const rg = ctx.createLinearGradient(rx, ry, rx - rLen * slant, ry + rLen);
          rg.addColorStop(0, 'rgba(216, 180, 254, 0)');
          rg.addColorStop(1, `rgba(233, 213, 255, ${dropAlpha.toFixed(3)})`);
          ctx.strokeStyle = rg;
          ctx.lineWidth = Math.max(0.85, cw * (isStorm ? 0.0016 : 0.0015));
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - rLen * slant, ry + rLen);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 2. Minimalist luxury watch ticks + smooth real seconds comet
      if(!isSong() && dialOpacity>0){ctx.save();ctx.globalAlpha=dialOpacity;ctx.translate(shiftX,shiftY);drawWatchDialAndSeconds();ctx.restore()}
      finishing(t);shutdownFrame();
    }
    if(isSpotifyMode || ts<fadeUntil){
      drawSpectrum(ts,dtSec);
      updateSpotifyProgressBar();
    }

    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // =========================================================
  // The guided tour runs only inside the demo iframe. It has no hardware or saved journey.
  if(demo){
    simulationLocked=true;
    let delayId,demoMode=0;
  function cover(i){
    const c=document.createElement('canvas');c.width=c.height=640;const g=c.getContext('2d');
    const grad=g.createLinearGradient(0,0,490,580);
    (i===1?['#060215','#651483','#fa8d88','#231043']:['#03042b','#0a5384','#39dcbc','#171b53']).forEach((v,n)=>grad.addColorStop(n/3,v));
    g.fillStyle=grad;g.fillRect(0,0,640,640);
    g.strokeStyle=i===1?'#fff5cd':'#bdfbff';g.lineWidth=1.5;
    for(let n=0;n<36;n++){
      g.beginPath();g.ellipse(320,320,120+n*4,88+n*4,n*.044*i,0,2*Math.PI);g.stroke();
    }
    const glow=g.createRadialGradient(320,320,88,320,320,154);
    glow.addColorStop(0,'#fff');glow.addColorStop(1,'#ffffff00');g.fillStyle=glow;g.fillRect(0,0,640,640);
    g.beginPath();g.arc(320,320,92,0,2*Math.PI);g.fillStyle='#10091f';g.fill();
    return c.toDataURL();
  }
  const covers=[null,cover(1),cover(2)];
function readings(){
 const m=demoMode,hot=m===4||m===7,wave=Math.round(Math.sin(performance.now()/2700)*3);
 handleMonitoringData(m===6?{}:{cpus:[{temperature:(hot?82:46)+wave,load:hot?.87:.21}],gpus:[{name:'GPU',temperature:(m===4?76:41)+wave,load:m===4?.94:.25}],kraken:{liquidTemperature:hot?38:31,pumpSpeed:2170},ram:{inUse:11,totalSize:32}});
 isGamingActive=m===4;evaluateActiveMode();
}
window.showScene=({time,road,id,m,s,c,holiday,vehicle})=>{
 clearTimeout(delayId);
 demoMode=m;
 demoTime=time-Date.now()%60000;
 const d=new Date(time),hr=d.getHours();
 driveTime=[470,1410,2250,3290,3550,1810,1210,2400,2070][road];
 flock=-1;jump=null;
 if(id==='flock')flock=.13;
 if(id==='mist')driveTime=2911;
 if(id==='arrival'||id==='exit'){jump={from:id==='arrival'?810:3576,length:id==='arrival'?97:24,at:performance.now()};driveTime=jump.from}
 trip.secretLap=road===7?.5:0;trip.km=428.6;trip.lastRain=c===7?Date.now()-40000:0;
 ready=true;boot=s===1?0:s===3?4.6:120;resumed=s===3;parked=0;
 displayUpdate({closing:s===4,car:{id:NightDrive.vehicles[vehicle].id,src:NightDrive.vehicles[vehicle].src}});
 if(s===4)delayId=setTimeout(()=>displayUpdate({closing:false}),3600);
 trafficCars.length=0;Object.assign(evt,{active:null,site:null,t:0,nextIn:m===1&&!id?12:Infinity,laneTarget:0,lanePos:0,laneVel:0,blinkSide:0,speedBoost:0});
 for(const p of palmInstances)p.roadside=false;
 calendar=['','winter','winter','halloween','year','birthday','anniv','october'][holiday];
 halloween=holiday===3;october=halloween||holiday===7;
 festive=[1,2,4].includes(holiday);christmas=holiday===1;kings=holiday===2;
 special=s===2?'welcome':holiday>=4&&holiday<=6?calendar:'';specialTime=0;
 lastRenderedMinute=-1;updateClock(d);tint=palette(d);lastTint=Date.now();
 demoWeather={available:true,code:[0,2,1,45,63,95,73,0][c],wind:c===2?65:10,isDay:hr>=7&&hr<20,temp:[21,17,18,8,12,14,-2,16][c]};pollWeather();
 firstMusicEvent=m===1&&!id;
 highway=m!==2;scope.classList.toggle('musical',highway);
 const song=m>=1&&m<=3;
 applyNowPlaying({playing:song,isLocked:m===5,idleSec:0,title:song?(m===2?'Mar de cristal':'Eclipse'):'',artist:m===2?'Mar Polar':'Luna Norte',positionSec:m===3?208:53,durationSec:214,coverUrl:covers[m===2?2:1]},true);
 readings();
 if(m===3&&s!==4)delayId=setTimeout(()=>applyNowPlaying({playing:false},true),6100);
 if(id==='sign'||id==='station'){
   surprise(id,15);evt.site.f=id==='sign'?.33:.31;evt.site.roadside=true;
 }else if(['nitro','traffic_overtake','traffic_oncoming','lane','meteor','flare'].includes(id))triggerRandomEvent(id);
 else if(['flock','mist','arrival','exit'].includes(id))return;
 else if(id)surprise(id,id==='km'?6.5:12);
 else if(october)surprise('bats',9);
 else if(c===5)triggerRandomEvent('lightning');
}
;
setInterval(readings,1800);
  }

  // 7. PREVIEW / SIMULATOR BRIDGE
  // =========================================================
  window.addEventListener('message', (event) => {
    if(!preview||event.origin!==location.origin || event.source!==window.parent) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'SIMULATE_TEMPS') {
      applyTemps(msg.cpu, msg.gpu, msg.liquid);
      if (typeof msg.cpuLoad === 'number' || typeof msg.gpuLoad === 'number') {
        applyLoads(msg.cpuLoad, msg.gpuLoad);
      }
    } else if (msg.type === 'SIMULATE_MEDIA') {
      simulationLocked = Boolean(msg.lock);
      if (msg.lock) {
        applyNowPlaying(msg.media, true);
      } else if(local){
        pollSpotify();
      }
    }
  });
})();
