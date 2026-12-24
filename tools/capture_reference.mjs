import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const mode = process.argv.includes('--video') ? 'video' : 'still';
const FPS = 24, SECONDS = 12, TOTAL_FRAMES = FPS * SECONDS;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm'
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const full = path.join(ROOT, urlPath);
  if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); res.end('Not found'); return;
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const url = `http://127.0.0.1:${port}/tools/render_reference.html`;

const browser = await chromium.launch({
  headless: true,
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', msg => { if (msg.type() === 'error') console.error('[browser]', msg.text()); });
page.on('pageerror', err => console.error('[pageerror]', err));

await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__READY === true || window.__ERROR, { timeout: 30000 });
const err = await page.evaluate(() => window.__ERROR || null);
if (err) throw new Error('Scene failed to load: ' + err);

if (mode === 'still') {
  await page.evaluate(() => window.renderFrame(145, 288));
  const outJpg = path.join(ROOT, 'assets', 'booth-hd.jpg');
  await page.screenshot({ path: outJpg, type: 'jpeg', quality: 92 });
  console.log('Saved hero still:', outJpg);
} else {
  const tmpDir = '/tmp/epson-t3-frames';
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });
  const frames = [];
  for (let i = 0; i < TOTAL_FRAMES; i++) {
    const meta = await page.evaluate(([idx, tot]) => window.renderFrame(idx, tot), [i, TOTAL_FRAMES]);
    frames.push(meta);
    const fname = path.join(tmpDir, `frame_${String(i).padStart(4, '0')}.png`);
    await page.screenshot({ path: fname, type: 'png' });
    if (i === 145) {
      await page.screenshot({ path: path.join(ROOT, 'assets', 'booth-hd.jpg'), type: 'jpeg', quality: 92 });
    }
    if ((i + 1) % 48 === 0) console.log(`Rendered ${i + 1}/${TOTAL_FRAMES} frames`);
  }
  const outJs = path.join(ROOT, 'assets', 'booth-hd.js');
  fs.writeFileSync(outJs, 'window.BOOTH_HD=' + JSON.stringify({ width: 1920, height: 1080, fps: FPS, seconds: SECONDS, frames }) + ';\n');
  const outMp4 = path.join(ROOT, 'assets', 'booth-hd.mp4');
  execFileSync('ffmpeg', [
    '-y', '-framerate', String(FPS),
    '-i', path.join(tmpDir, 'frame_%04d.png'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium', '-movflags', '+faststart',
    outMp4
  ], { stdio: 'inherit' });
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('Saved video:', outMp4, 'and overlay:', outJs);
}

await browser.close();
server.close();
