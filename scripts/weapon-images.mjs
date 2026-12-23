// Fotografa cada arma e skin para a lista do Arsenal. Rode depois de mudar um modelo ou uma skin:
//   npm i --no-save playwright && node scripts/weapon-images.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { WEAPONS } from '../shared/rules.js';
import { SKINS, SKINNABLE } from '../client/src/skins.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = new URL('../client/src/assets/armas/', import.meta.url);

const vite = await createServer({ configFile: new URL('../vite.config.js', import.meta.url).pathname, server: { port: 5199 } });
await vite.listen();
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ ignoreHTTPSErrors: true, deviceScaleFactor: 2 });
await page.goto(vite.resolvedUrls.local[0]);
await page.waitForLoadState('networkidle');

// grava só no fim: arquivo novo na pasta faria o Vite recarregar a página
const shots = [];
for (const id of Object.keys(WEAPONS)) {
  for (const skin of SKINNABLE.includes(id) ? SKINS.map((s) => s.id) : ['padrao']) {
    const data = await page.evaluate(async ([weapon, look]) => {
      const { WeaponPreview } = await import('/src/gl/preview.js');
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:fixed;left:0;top:0;width:120px;height:60px';
      document.body.append(canvas);
      const view = new WeaponPreview(canvas);
      view.touched = true; // parada, de lado
      await view.show(weapon, look);
      view.last = -1e9;
      view.loop(performance.now());
      const url = canvas.toDataURL('image/webp', 0.86);
      view.dispose();
      canvas.remove();
      return url;
    }, [id, skin]);
    shots.push([`${id}-${skin}.webp`, Buffer.from(data.split(',')[1], 'base64')]);
  }
}
await browser.close();
await vite.close();
fs.mkdirSync(OUT, { recursive: true });
for (const [name, bytes] of shots) fs.writeFileSync(new URL(name, OUT), bytes);
