// Draws the app icon in code (comic star-burst, mask, "NH") and saves the PNG sizes the
// Home Screen and the web manifest need into public/icons/. Run: node scripts/make-icons.cjs
// (uses Playwright's Chromium to rasterise a canvas; no image files are involved).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const draw = ([size, maskable]) => {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const s = size / 512;
  // night-purple background with halftone dots
  const bg = g.createRadialGradient(256 * s, 220 * s, 40 * s, 256 * s, 256 * s, 380 * s);
  bg.addColorStop(0, '#3b2a8f');
  bg.addColorStop(1, '#14122b');
  g.fillStyle = bg;
  g.fillRect(0, 0, size, size);
  g.fillStyle = 'rgba(255,255,255,0.07)';
  for (let y = 0; y < 512; y += 18) for (let x = (y / 18) % 2 ? 9 : 0; x < 512; x += 18) { g.beginPath(); g.arc(x * s, y * s, 3.2 * s, 0, 7); g.fill(); }
  const k = maskable ? 0.78 : 1; // keep inside the safe zone for maskable icons
  g.translate(256 * s, 256 * s);
  g.scale(k, k);
  // star-burst
  const burst = (r0, r1, n, fill) => {
    g.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
      const r = (i % 2 ? r0 : r1) * s;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = 14 * s;
    g.strokeStyle = '#111018';
    g.stroke();
  };
  burst(150, 235, 14, '#ffd23f');
  burst(110, 175, 12, '#e8323c');
  // hero mask
  g.fillStyle = '#111018';
  g.beginPath();
  g.ellipse(0, -18 * s, 128 * s, 54 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  for (const sx of [-1, 1]) {
    g.beginPath();
    g.ellipse(sx * 58 * s, -18 * s, 34 * s, 20 * s, sx * 0.25, 0, Math.PI * 2);
    g.fill();
  }
  // NH lettering
  g.font = `italic 900 ${116 * s}px Impact, 'Arial Black', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 18 * s;
  g.strokeStyle = '#111018';
  g.strokeText('NH', 0, 96 * s);
  g.fillStyle = '#fff8e6';
  g.fillText('NH', 0, 96 * s);
  return c.toDataURL('image/png');
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const out = path.join(__dirname, '..', 'public', 'icons');
  fs.mkdirSync(out, { recursive: true });
  for (const [name, size, mask] of [['icon-180.png', 180, false], ['icon-192.png', 192, false], ['icon-512.png', 512, false], ['icon-maskable-512.png', 512, true], ['favicon-32.png', 32, false]]) {
    const url = await page.evaluate(draw, [size, mask]);
    fs.writeFileSync(path.join(out, name), Buffer.from(url.split(',')[1], 'base64'));
    console.log('wrote', name);
  }
  await browser.close();
})();
