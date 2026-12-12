'use strict';
const { fork, spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const cam = path.join(process.env.ProgramFiles, 'NZXT CAM', 'NZXT CAM.exe');
let launched = process.argv.includes('--server-only');
let child, failures = 0, delay = 1000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function log(entry) {
  const file = path.join(__dirname, 'startup.log');
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > 65536) fs.truncateSync(file);
    fs.appendFileSync(file, new Date().toISOString() + ' ' + entry + '\n');
  } catch {}
}
async function ready() {
  const res = await fetch('http://127.0.0.1:8766/health', {signal: AbortSignal.timeout(2500)});
  if (!res.ok) throw Error();
  return (await res.json()).pid;
}
function startCAM() {
  if (launched || !fs.existsSync(cam)) return;
  launched = true;
  const env = {...process.env};
  delete env.ELECTRON_RUN_AS_NODE;
  const app = spawn(cam, ['--startup'], {env, cwd:path.dirname(cam), windowsHide:true, detached:true, stdio:'ignore'});
  app.on('spawn', () => log('CAM started '+app.pid));
  app.on('error', () => log('CAM unavailable'));
  app.unref();
}
async function main() {
  // A second invocation must not take over a healthy instance.
  if (await ready().catch(() => 0)) { startCAM(); return; }
  const deadline = Date.now()+20000;
  for (;;) {
    child = fork(path.join(__dirname, 'server.js'), [], {
      windowsHide:true, stdio:['ignore','ignore','ignore','ipc'], env:{...process.env,PORT:'8766'}
    });
    const proc = child;
    const exited = new Promise(resolve => { proc.once('exit',resolve); proc.once('error',resolve); });
    let healthy = false;
    failures = 0;
    while (proc.exitCode === null && proc.signalCode === null) {
      const pid = await ready().catch(() => 0);
      if (pid && pid !== proc.pid) { proc.kill(); startCAM(); return; }
      if (pid) {
        if (!healthy) { fs.writeFileSync(path.join(__dirname,'supervisor.pid'),String(process.pid)); log('ready '+pid); }
        healthy=true; failures=0; delay=1000;
        startCAM();
      } else if (++failures >= (healthy ? 3 : 15)) {
        log('health timeout'); proc.kill(); break;
      }
      if (Date.now()>deadline) startCAM();
      await new Promise(resolve => {
        const timer = setTimeout(done, healthy ? 10000 : 400);
        function done() { clearTimeout(timer); proc.off('exit',done); resolve(); }
        proc.once('exit',done);
      });
    }
    await exited;
    if (Date.now()>deadline) startCAM();
    log('restarting server');
    await sleep(delay);
    delay=Math.min(30000,delay*2);
  }
}
main().catch(() => {log('supervisor error');startCAM();process.exit(1);});
