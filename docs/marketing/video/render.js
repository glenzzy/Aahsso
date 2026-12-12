/* Renders scenes.html frame by frame with headless Chromium and pipes the frames into ffmpeg.
 *   node render.js <en|fr> <main|short> preview t1 t2 ...   → PNG stills in out/preview
 *   node render.js <en|fr> <main|short>                     → out/<cut>-<lang>-silent.mp4 + out/<cut>-<lang>-timeline.json
 */
const { chromium } = require('playwright-core');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const [lang = 'en', cut = 'main', mode, ...times] = process.argv.slice(2);
const FPS = 30, W = 1920, H = 1080;
const VO_IN = 0.35;         // voice starts this long after a scene begins
const TAIL = 0.45;          // breathing room after the line, before the transition
const END_HOLD = 2.2;       // end card stays up after the call to action

function timeline() {
  const L = JSON.parse(fs.readFileSync(path.join(__dirname, 'lines.json')));
  const D = JSON.parse(fs.readFileSync(path.join(__dirname, 'vo/durations.json')))[lang];
  let t = 0;
  return L.cuts[cut].map((id) => {
    const sc = L.scenes.find((s) => s.id === id);
    const vo = D[id];
    const dur = +Math.max(sc.slot, vo + VO_IN + (id === 'end' ? END_HOLD : TAIL)).toFixed(3);
    const s = { id, start: +t.toFixed(3), dur, voAt: +(t + VO_IN).toFixed(3), vo };
    t += dur;
    return s;
  });
}

(async () => {
  const tl = timeline();
  const total = tl.reduce((a, s) => a + s.dur, 0);
  fs.mkdirSync(path.join(__dirname, 'out/preview'), { recursive: true });
  const browser = await chromium.launch({ executablePath: '/snap/bin/chromium', args: ['--allow-file-access-from-files', '--force-color-profile=srgb', '--hide-scrollbars'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
  await page.goto('file://' + path.join(__dirname, 'scenes.html') + '?lang=' + lang);
  await page.evaluate((x) => window.setup(x), tl.map(({ id, start, dur }) => ({ id, start, dur })));

  if (mode === 'preview') {
    for (const ts of times) {
      let t = ts;
      if (ts.includes(':')) { const [id, off] = ts.split(':'); const s = tl.find((x) => x.id === id); t = s.start + (off === 'mid' ? s.dur / 2 : off === 'end' ? s.dur - 0.4 : +off); }
      await page.evaluate((x) => window.render(x), +t);
      const f = path.join(__dirname, 'out/preview', `${cut}-${lang}-${String(ts).replace(':', '_')}.png`);
      await page.screenshot({ path: f });
      console.log(f);
    }
    await browser.close();
    return;
  }

  // Optional frame range (for parallel workers): PART=i/n renders the i-th of n equal chunks.
  const [pi, pn] = (process.env.PART || '0/1').split('/').map(Number);
  const out = path.join(__dirname, 'out', pn > 1 ? `${cut}-${lang}-part${pi}.mp4` : `${cut}-${lang}-silent.mp4`);
  fs.writeFileSync(path.join(__dirname, 'out', `${cut}-${lang}-timeline.json`), JSON.stringify({ total, scenes: tl }, null, 1));
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const frames = Math.round(total * FPS);
  const f0 = Math.floor(frames * pi / pn), f1 = Math.floor(frames * (pi + 1) / pn);
  const t0 = Date.now();
  for (let f = f0; f < f1; f++) {
    await page.evaluate((x) => window.render(x), f / FPS);
    const buf = await page.screenshot({ type: 'jpeg', quality: 94 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 300 === 0) console.log(`${cut}-${lang} [${pi}/${pn}]: frame ${f}/${frames} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  await browser.close();
  console.log('wrote', out, total.toFixed(2) + 's');
})().catch((e) => { console.error(e); process.exit(1); });
