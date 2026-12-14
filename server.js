const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PORT = Number(process.env.PORT) || 8766;
const PUBLIC_DIR = path.join(__dirname, 'docs');
const WATCHER_SCRIPT = path.join(__dirname, 'smtc-watcher.ps1');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const state = {
  playing: false,
  status: 'Stopped',
  source: '',
  title: '',
  artist: '',
  album: '',
  trackKey: '',
  positionSec: 0,
  durationSec: 0,
  timelineUpdatedAt: Date.now(),
  coverBuffer: null,
  coverContentType: 'image/jpeg',
  coverHash: '',
  animatedCoverUrl: null,
  idleSec: 0,
  isLocked: false,
  updatedAt: Date.now(),
};

// =========================================================
// APPLE MUSIC ANIMATED COVER RESOLVER (with in-memory cache)
// =========================================================
const animatedCoverCache = new Map(); // trackKey -> string (mp4 url) | null
const animatedCoverInFlight = new Set();
const MAX_ANIMATED_CACHE = 200;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanQueryText(str) {
  return String(str || '')
    .replace(/\s*[\(\[](?:feat\.?|ft\.?|deluxe|remaster(?:ed)?|expanded|explicit|bonus|edition|version|single|ep|live|acoustic|ac[uú]stico)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*-\s*(?:single|ep|remaster(?:ed)?|deluxe|live|acoustic|ac[uú]stico).*$/i, '')
    .trim();
}

function artistMatches(expectedArtist, candidateArtist) {
  const exp = normalizeText(expectedArtist);
  const cand = normalizeText(candidateArtist);
  if (!exp || !cand) return false;
  if (cand.includes(exp) || exp.includes(cand)) return true;
  const expTokens = exp.split(' ').filter((t) => t.length > 1);
  if (expTokens.length === 0) return false;
  const hits = expTokens.filter((t) => cand.includes(t)).length;
  return hits / expTokens.length >= 0.5;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function findAppleAlbumUrl(artist, album, title) {
  const cleanArtist = cleanQueryText(artist).split(/[,&]/)[0].trim() || artist;
  const cleanAlbum = cleanQueryText(album);
  const cleanTitle = cleanQueryText(title);

  // 1. Try album search first when album metadata is available
  if (cleanAlbum) {
    const q = encodeURIComponent(`${cleanArtist} ${cleanAlbum}`);
    const res = await fetchWithTimeout(`https://itunes.apple.com/search?term=${q}&entity=album&limit=6`);
    if (res.ok) {
      const data = await res.json();
      const results = Array.isArray(data.results) ? data.results : [];
      const normAlbum = normalizeText(cleanAlbum);
      const exact = results.find(
        (r) =>
          r.collectionViewUrl &&
          artistMatches(cleanArtist, r.artistName) &&
          normalizeText(cleanQueryText(r.collectionName)).includes(normAlbum)
      );
      if (exact) return exact.collectionViewUrl;

      const byArtist = results.find((r) => r.collectionViewUrl && artistMatches(cleanArtist, r.artistName));
      if (byArtist) return byArtist.collectionViewUrl;
    }
  }

  // 2. Fallback to song search to get its parent album URL
  if (cleanTitle) {
    const q = encodeURIComponent(`${cleanArtist} ${cleanTitle}`);
    const res = await fetchWithTimeout(`https://itunes.apple.com/search?term=${q}&entity=song&limit=6`);
    if (res.ok) {
      const data = await res.json();
      const results = Array.isArray(data.results) ? data.results : [];
      const match = results.find((r) => r.collectionViewUrl && artistMatches(cleanArtist, r.artistName));
      if (match) return match.collectionViewUrl;
    }
  }

  return null;
}

function pickBestSquareAvcStream(masterText) {
  const lines = masterText.split(/\r?\n/);
  const candidates = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const uri = (lines[i + 1] || '').trim();
    if (!uri || uri.startsWith('#')) continue;

    // Require H.264 (avc1) + SDR for universal Chromium / NZXT CAM playback
    if (!/CODECS="[^"]*avc1/i.test(line)) continue;
    if (/VIDEO-RANGE=(?!SDR)/i.test(line)) continue;

    const resMatch = line.match(/RESOLUTION=(\d+)x(\d+)/i);
    if (!resMatch) continue;
    const w = Number(resMatch[1]);
    const h = Number(resMatch[2]);
    if (!w || !h || w !== h) continue; // Square 1:1 artwork only

    const bwMatch = line.match(/AVERAGE-BANDWIDTH=(\d+)/i) || line.match(/BANDWIDTH=(\d+)/i);
    const bw = bwMatch ? Number(bwMatch[1]) : 0;
    candidates.push({ w, h, bw, uri });
  }

  if (candidates.length === 0) return null;

  // Prefer resolution closest to 768px (ideal for 640x640 Kraken Elite LCD)
  candidates.sort((a, b) => {
    const diffA = Math.abs(a.w - 768);
    const diffB = Math.abs(b.w - 768);
    if (diffA !== diffB) return diffA - diffB;
    return a.bw - b.bw;
  });

  return candidates[0].uri;
}

async function extractMp4FromMasterM3u8(masterUrl) {
  const masterRes = await fetchWithTimeout(masterUrl, { headers: { 'User-Agent': BROWSER_UA } });
  if (!masterRes.ok) return null;
  const masterText = await masterRes.text();

  const variantRel = pickBestSquareAvcStream(masterText);
  if (!variantRel) return null;

  const variantUrl = new URL(variantRel, masterUrl).href;
  const varRes = await fetchWithTimeout(variantUrl, { headers: { 'User-Agent': BROWSER_UA } });
  if (!varRes.ok) return null;
  const varText = await varRes.text();

  const mapMatch = varText.match(/#EXT-X-MAP:URI="([^"]+)"/i);
  const mp4Rel = mapMatch ? mapMatch[1] : null;
  if (!mp4Rel || !/\.mp4(?:$|\?)/i.test(mp4Rel)) return null;

  return new URL(mp4Rel, variantUrl).href;
}

async function resolveAnimatedCover(trackKey, artist, album, title) {
  if (!trackKey || animatedCoverCache.has(trackKey) || animatedCoverInFlight.has(trackKey)) return;
  animatedCoverInFlight.add(trackKey);

  let foundMp4 = null;
  try {
    const albumUrl = await findAppleAlbumUrl(artist, album, title);
    if (albumUrl) {
      const pageRes = await fetchWithTimeout(albumUrl, {
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (pageRes.ok) {
        const html = await pageRes.text();
        const m3u8s = [...new Set(html.match(/https?:\/\/mvod\.itunes\.apple\.com\/[^"'\\\s<>]+\.m3u8/g) || [])];
        for (const m3u8 of m3u8s.slice(0, 4)) {
          const mp4 = await extractMp4FromMasterM3u8(m3u8);
          if (mp4) {
            foundMp4 = mp4;
            break;
          }
        }
      }
    }
  } catch (_) {
    foundMp4 = null;
  } finally {
    animatedCoverInFlight.delete(trackKey);
  }

  if (animatedCoverCache.size >= MAX_ANIMATED_CACHE) {
    const oldestKey = animatedCoverCache.keys().next().value;
    animatedCoverCache.delete(oldestKey);
  }
  animatedCoverCache.set(trackKey, foundMp4);

  if (state.trackKey === trackKey && foundMp4) {
    state.animatedCoverUrl = foundMp4;
    state.updatedAt = lastWatcherPulse = Date.now();
  }
}

// =========================================================
// Runtime settings never live under the public directory.
const config=require('./docs/config.js');
const filename=path.join(__dirname,'settings.json');
let prefs=config.normalize();
try{prefs=config.normalize(JSON.parse(fs.readFileSync(filename,'utf8')))}catch{}
const firstUse=path.join(__dirname,'first-use.txt');
if(!fs.existsSync(firstUse))fs.writeFileSync(firstUse,String(Date.now()));
const installed=Number(fs.readFileSync(firstUse,'utf8'));
const enabled=process.platform==='win32'&&process.env.NIGHT_DRIVE_TEST!=='1';
function saveSettings(req,res){
  if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host||req.headers['content-type']!=='application/json')
    return sendJson(res,403,{error:'origin'});
  let text='';
  req.setEncoding('utf8');
  req.on('data',chunk=>{if(text.length<4096)text+=chunk});
  req.on('end',()=>{
    try{
      if(text.length>=4096)throw Error();
      const next=config.normalize(JSON.parse(text));
      if(!config.vehicles.some(v=>v.id===next.car&&v.km<=trip.km))throw Error();
      const prevAnyPlayer=prefs.anyPlayer;
      fs.writeFileSync(filename+'.tmp',JSON.stringify(next,null,2));
      fs.renameSync(filename+'.tmp',filename);
      prefs=next;
      state.trackKey='';
      state.animatedCoverUrl=null;
      if(watcherProc && prevAnyPlayer!==prefs.anyPlayer)watcherProc.kill();
      syncMeter();
      sendJson(res,200,prefs);
      emitStatus();
    }catch{sendJson(res,400,{error:'invalid settings'})}
  });
}
let watcherProc = null;
let stdoutBuffer = '';

function startWatcher() {
  if (watcherProc) return;

  lastWatcherPulse=Date.now();
  watcherProc = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', WATCHER_SCRIPT],
    {
      windowsHide: true,
      env: {...process.env,KRAKEN_OWNER:String(process.pid),KRAKEN_ANY_PLAYER:prefs.anyPlayer?'1':'0'},
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  watcherProc.stdout.setEncoding('utf8');
  watcherProc.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk;
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        state.playing = Boolean(msg.playing);
        state.status = msg.status || 'Stopped';
        state.source = msg.source || '';
        state.title = msg.title || '';
        state.artist = msg.artist || '';
        state.album = msg.album || '';
        state.positionSec = typeof msg.positionSec === 'number' ? msg.positionSec : 0;
        state.durationSec = typeof msg.durationSec === 'number' ? msg.durationSec : 0;
        state.timelineUpdatedAt = typeof msg.timelineUpdatedAt === 'number' ? msg.timelineUpdatedAt : Date.now();
        state.idleSec = typeof msg.idleSec === 'number' ? msg.idleSec : state.idleSec;
        state.isLocked = typeof msg.isLocked === 'boolean' ? msg.isLocked : state.isLocked;
        state.updatedAt = lastWatcherPulse = Date.now();

        const nextTrackKey = prefs.apple && prefs.music!=="off" && !state.isLocked && state.title
          ? `${normalizeText(state.artist)}|${normalizeText(state.album || state.title)}`
          : '';
        if (nextTrackKey !== state.trackKey) {
          state.trackKey = nextTrackKey;
          if (!nextTrackKey) {
            state.animatedCoverUrl = null;
          } else if (animatedCoverCache.has(nextTrackKey)) {
            state.animatedCoverUrl = animatedCoverCache.get(nextTrackKey);
          } else {
            state.animatedCoverUrl = null;
            resolveAnimatedCover(nextTrackKey, state.artist, state.album, state.title);
          }
        }

        if (msg.coverBase64) {
          const buf = Buffer.from(msg.coverBase64, 'base64');
          state.coverBuffer = buf;
          state.coverContentType = msg.coverContentType || 'image/jpeg';
          state.coverHash = crypto.createHash('md5').update(buf).digest('hex').slice(0, 12);
        } else if (msg.coverClear || !state.title) {
          state.coverBuffer = null;
          state.coverHash = '';
        }
      } catch (err) {
        // Ignore non-JSON lines
      }
    }
  });

  watcherProc.stderr.setEncoding('utf8');
  watcherProc.stderr.on('data', () => {
    // Suppress benign WinRT noise
  });

  watcherProc.on('error', () => {});
  watcherProc.on('close', () => {
    stdoutBuffer = '';
    state.playing = false;
    watcherProc = null;
    setTimeout(startWatcher, 3000);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',

  });
  res.end(body);
}

function serveStatic(res, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.[\/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

let lastWatcherPulse = Date.now();
setInterval(() => {
  if (watcherProc && Date.now()-lastWatcherPulse>30000) {
    lastWatcherPulse=Date.now();
    watcherProc.kill();
  }
}, 10000);
const listeners = new Set();
let meter, retryAt = 0;
function syncMeter() {
  const needed = prefs.audio && prefs.music!=="off" && listeners.size && state.playing && !state.isLocked && Date.now()-state.updatedAt<12000;
  if (!needed && meter) meter.kill();
  if (!needed || meter || Date.now()<retryAt) return;
  meter = spawn(path.join(__dirname,'Spectrum.exe'), [String(process.pid)], {windowsHide:true,stdio:['ignore','pipe','ignore']});
  meter.on('error',()=>{});
  meter.once('close',()=>{ meter=null; retryAt=Date.now()+1500; });
  require('readline').createInterface({input:meter.stdout}).on('line',line=>{
    for(const res of listeners) if(!res.writableNeedDrain) res.write('data: '+line+'\n\n');
  });
}
setInterval(syncMeter,1000);
const hosts = new Set(['localhost','127.0.0.1','[::1]'].map(h=>h+':'+PORT));
// A single local checkpoint. Only the screen with live CAM telemetry publishes it.
const checkpoint = path.join(__dirname, 'journey.json');
let trip = {greetingDay:0,cometMonth:0,starMinute:0,seconds:0, km:0, phase:0, lastRain:0, specialDay:0, secretLap:-1, annualSeconds:0, annualKm:0, annualYear:0};
function validTrip(item){
  return item && Object.keys(trip).every(k=>Number.isFinite(item[k]) && item[k]>= (k==='secretLap'?-1:0) && item[k]<1e14)
    && item.seconds<1e10 && item.km<1e10 && item.phase<1e11 && item.lastRain<=Date.now()+60000;
}
try {
  const prior=JSON.parse(fs.readFileSync(checkpoint,'utf8'));
  const migrated={...trip,...prior}; if(validTrip(migrated))trip=migrated;
} catch {}
function journey(req,res) {
  if(req.method==='GET') return sendJson(res,200,trip);
  if(req.headers['x-kraken-screen']!=='1' || req.headers.origin!=='http://'+req.headers.host) {
    res.writeHead(403);return res.end();
  }
  let body='';
  req.on('data',buf=>{if(body.length<2048)body+=buf;});
  req.on('end',()=>{
    try {
      if(body.length>2048) throw Error();
      const data=JSON.parse(body);
      if(!validTrip(data) || data.seconds<trip.seconds || data.km<trip.km) throw Error();
      const next=Object.fromEntries(Object.keys(trip).map(k=>[k,data[k]]));
      fs.writeFileSync(checkpoint+'.tmp',JSON.stringify(next));
      fs.renameSync(checkpoint+'.tmp',checkpoint);
      trip=next;
      res.writeHead(204);res.end();
    } catch {res.writeHead(400);res.end();}
  });
}


const displays=new Set();
let sessionReady=false, closing=false;
function emitStatus(){
  const data=JSON.stringify({closing,revision:config.encode(prefs)});
  for(const client of displays) client.write('data: '+data+'\n\n');
}
function watchSession(){
  const watcher=spawn(path.join(__dirname,'SessionSignal.exe'),[String(process.pid)],{windowsHide:true,stdio:['ignore','pipe','ignore']});
  watcher.on('error',()=>{});
  require('readline').createInterface({input:watcher.stdout}).on('line',signal=>{
    if(signal==='ready')sessionReady=true;
    if(signal==='shutdown'||signal==='cancel'){
      closing=signal==='shutdown';emitStatus();
    }
  });
  watcher.once('close',()=>{sessionReady=false;setTimeout(watchSession,15000).unref()});
}
if(enabled)watchSession();
function handle(req,res) {
  const host=req.headers.host;
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','SAMEORIGIN');
  if (!hosts.has(host) || (req.headers.origin && req.headers.origin!=='http://'+host)
      || (req.headers['sec-fetch-site']==='cross-site' && req.headers['sec-fetch-mode']!=='navigate')
      || (req.method!=='GET' && !(req.method==='POST' && ['/api/journey','/api/settings'].includes(req.url))) || !req.url.startsWith('/')) {
    res.writeHead(403); return res.end();
  }
  if(req.url==='/api/settings')return saveSettings(req,res);
  if(req.url==='/platform.js'){
    res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-store'});
    return res.end('const desktop = '+JSON.stringify({prefs,installed,km:trip.km})+';');
  }
  if(req.url==='/api/display'){
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});
    displays.add(res);res.on('close',()=>displays.delete(res));emitStatus();return;
  }
  if(req.url==='/api/journey') return journey(req,res);
  if(req.url==='/health') return sendJson(res,200,{pid:process.pid,app:'night-drive'});
  if(req.url==='/api/spectrum') {
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});
    res.write(': connected\n\n');
    listeners.add(res);
    res.on('close',()=>{listeners.delete(res);syncMeter();});
    syncMeter();
    return;
  }
  const urlObj = new URL('http://localhost:'+PORT+req.url);
  const pathname = urlObj.pathname;

  if (pathname === '/api/now-playing') {
    if(prefs.music==='off'||state.isLocked)return sendJson(res,200,{playing:false,idleSec:state.idleSec,isLocked:state.isLocked});
    const hasCover = Boolean(state.coverBuffer && state.coverHash);
    return sendJson(res, 200, {
      playing: state.playing && Date.now()-state.updatedAt<12000,
      status: state.status,
      title: state.title,
      artist: state.artist,
      album: state.album,
      positionSec: state.positionSec,
      durationSec: state.durationSec,
      timelineUpdatedAt: state.timelineUpdatedAt,
      hasCover,
      coverUrl: hasCover ? `/api/cover?v=${state.coverHash}` : null,
      animatedCoverUrl: prefs.apple?state.animatedCoverUrl:null,
      idleSec: state.idleSec,
      isLocked: state.isLocked,
      updatedAt: state.updatedAt,
    });
  }

  if (pathname === '/api/cover') {
    if (prefs.music==="off"||state.isLocked||!state.coverBuffer) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': state.coverContentType,
      'Cache-Control': 'no-store',

    });
    res.end(state.coverBuffer);
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    return serveStatic(res, 'index.html');
  }



  return serveStatic(res, pathname.replace(/^\/+/, ''));
}
const servers = ['127.0.0.1','::1'].map(host => {
  const server=http.createServer(handle);
  server.on('error',err=>{if(host==='::1'&&['EAFNOSUPPORT','EADDRNOTAVAIL'].includes(err.code))return;throw err});
  server.listen(PORT,host);
  return server;
});
if(enabled)startWatcher();
function shutdown() {
  for (const server of servers) server.close();
  if (meter) meter.kill();
  if (watcherProc) watcherProc.kill();
  process.exit(0);
}
if (process.send) process.on('disconnect', shutdown);
process.on('SIGINT',shutdown);
process.on('SIGTERM',shutdown);
