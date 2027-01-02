// Opens /bench.html in a Chrome or Edge of its own, without a window, and prints which cases differ. The development server has to run.
//   npm run bench:web                       all cases of the last run of Unity
//   npm run bench:web -- cube               only cases whose id matches this regular expression
//   npm run bench:web -- --trip cube        with what the exporter of unity-package made of them
//   npm run bench:web -- --warp cube        drawn by Windows' software renderer. With UNITY_ARGS=-force-driver-type-warp for Unity, no graphics card has a part in it
//   WEB_URL=http://localhost:5173           where the server is
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2), flag = name => { const i = args.indexOf(name); if (i >= 0) args.splice(i, 1); return i >= 0; };
const trip = flag('--trip'), warp = flag('--warp'), only = args[0] ?? '';
if (only.startsWith('-')) { console.error(`不認得 ${only}；可用：--trip、--warp，或案例名稱的正規式`); process.exit(1); }
const url = `${process.env.WEB_URL ?? 'http://localhost:5173'}/bench.html?${trip ? 'trip&' : ''}only=${encodeURIComponent(only)}`;
if (!await fetch(url).then(r => r.ok, () => false)) { console.error(`連不到 ${url}，先執行 npm run dev，或用 WEB_URL 指定網址`); process.exit(1); }
const exe = [process.env.CHROME_EXE, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(f => f && existsSync(f));
if (!exe) { console.error('找不到 Chrome 或 Edge，請用 CHROME_EXE 指定'); process.exit(1); }

const profile = mkdtempSync(join(tmpdir(), 'particle-web-'));
const browser = spawn(exe, ['--headless=new', `--use-angle=${warp ? 'd3d11-warp' : 'd3d11'}`, '--ignore-gpu-blocklist', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank']);
let code = 1;
try {
  const address = await new Promise((ok, no) => { let text = ''; browser.stderr.on('data', d => { text += d; const m = /ws:\/\/\S+/.exec(text); if (m) ok(m[0]); }); setTimeout(() => no(new Error(`瀏覽器沒有啟動：${text}`)), 20000); });
  const socket = new WebSocket(address), waiting = new Map();
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
  socket.onmessage = m => { const j = JSON.parse(m.data); waiting.get(j.id)?.(j); waiting.delete(j.id); };
  let last = 0;
  const send = (method, params = {}, sessionId) => new Promise(ok => { waiting.set(++last, ok); socket.send(JSON.stringify({ id: last, method, params, sessionId })); });
  const { result: { targetId } } = await send('Target.createTarget', { url }), { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
  const ask = async expression => { const { result: r } = await send('Runtime.evaluate', { expression, returnByValue: true }, sessionId); if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r?.result?.value; };
  // As long as there is something new to see it goes on.
  for (let seen = '', since = Date.now(); ;) {
    const { done, error, text } = JSON.parse(await ask(`JSON.stringify({ done: document.body?.dataset.done, error: document.querySelector('.fx-error')?.textContent, text: document.querySelector('[role=status]')?.textContent ?? '' })`));
    if (done) break;
    if (error) throw new Error(error);
    if (text !== seen) { seen = text; since = Date.now(); }
    if (Date.now() - since > 60000) throw new Error(`一分鐘沒有進展：${seen}`);
    await new Promise(r => setTimeout(r, 300));
  }
  const { card, all, bad } = JSON.parse(await ask(`(() => { const gl = document.createElement('canvas').getContext('webgl2'), x = gl.getExtension('WEBGL_debug_renderer_info'); return JSON.stringify({ card: gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER), all: bench.length, bad: bench.filter(r => !r.ok).map(r => r.c.id + '：' + r.notes.join('；')) }); })()`));
  console.log([card, `${all - bad.length}/${all} 個案例一致`, ...bad].join('\n'));
  code = bad.length || !all ? 1 : 0;
  await send('Browser.close');
} catch (e) { console.error(String(e.message ?? e)); browser.kill(); }
await new Promise(ok => { if (browser.exitCode !== null) ok(); else { browser.on('exit', ok); setTimeout(ok, 5000); } });
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows may still hold it; it lies among the temporary files. */ }
process.exit(code);
