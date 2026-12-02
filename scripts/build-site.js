'use strict';
// Bygger det statiske website i ./site: index.html + data.json med friske nyheder.
// Køres af GitHub Actions hvert ~15. minut. Lokalt: node scripts/build-site.js
const fs = require('fs');
const path = require('path');
const { collect } = require('../server');

(async () => {
  const out = path.join(__dirname, '..', 'site');
  fs.mkdirSync(out, { recursive: true });
  const data = await collect();
  fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify(data));
  fs.copyFileSync(path.join(__dirname, '..', 'public', 'index.html'), path.join(out, 'index.html'));
  const ok = data.sources.filter(s => s.ok).length;
  console.log(`Kilder hentet: ${ok}/${data.sources.length}. AI DK: ${data.aiDk.length}, AI verden: ${data.aiWorld.length}, banner: ${data.banner.length}`);
  for (const s of data.sources) console.log(`  ${s.ok ? '✓' : '✗'} ${s.name}: ${s.ok ? s.count + ' nyheder' : s.error}`);
})().catch(e => { console.error(e); process.exit(1); });
