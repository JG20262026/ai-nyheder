'use strict';
// End-to-end-test med lokale TEST-feeds (syntetiske data) + én død kilde.
// Kør: node tools/e2e-test.js   (tilføj --keep for at lade serveren køre til visuel test)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');

const ago = m => new Date(Date.now() - m * 60000).toUTCString();
const rss = items => `<rss><channel>${items.map(([t, m, d], i) =>
  `<item><title>${t}</title><link>http://127.0.0.1:9911/${encodeURIComponent(t)}</link><pubDate>${ago(m)}</pubDate>${d ? `<description>${d}</description>` : ''}</item>`).join('')}</channel></rss>`;

const FEEDS = {
  '/dk1.xml': rss([
    ['TEST: Regeringen vil regulere AI i sundhedsvæsenet med ny lov', 12, 'Testresumé: forslaget skal sikre tilsyn med AI-værktøjer på hospitaler.'],
    ['TEST: Vejret bliver koldt i weekenden', 25],
    ['TEST: MAIL-system nede hos kommune', 40],
    ['TEST: Ny AI-chatbot i borgerservice svarer forkert', 95],
    ['TEST: Folketinget debatterer AI i folkeskolen', 60 * 20],
  ]),
  '/dk2.xml': rss([
    ['TEST: Ny lov skal regulere AI i sundhedsvæsenet', 30],
    ['TEST: Superligaen: FCK vandt', 50],
    ['TEST: Dansk startup rejser 40 mio. til AI-sprogmodel', 180],
    ['TEST: Kai vandt Melodi Grand Prix', 200],
    ['TEST: Datatilsynet advarer om AI og persondata', 60 * 30],
    ['TEST: Universitet åbner AI-center i Aarhus', 60 * 80],
  ]),
  '/w1.xml': rss([
    ['TEST: EU finalises AI Act guidance for general-purpose models', 15],
    ['TEST: Chip prices fall again', 35],
    ['TEST: OpenAI launches new AI agent for enterprises', 70],
    ['TEST: Study finds AI tools speed up newsroom fact-checking', 300],
  ]),
  '/w2.xml': rss([
    ['TEST: EU publishes AI Act guidance for general-purpose models', 45],
    ['TEST: UK regulator opens AI competition probe', 60 * 22],
    ['TEST: Japan invests in national AI compute', 60 * 50],
  ]),
};
const fixture = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=utf-8' }); res.end(FEEDS[req.url] || '');
}).listen(9911, '127.0.0.1');

const feedsFile = path.join(os.tmpdir(), 'feeds-test.json');
fs.writeFileSync(feedsFile, JSON.stringify({
  dk: [{ name: 'Testavis A', tag: 'TA', url: 'http://127.0.0.1:9911/dk1.xml' }, { name: 'Testavis B', tag: 'TB', url: 'http://127.0.0.1:9911/dk2.xml' },
       { name: 'Død kilde', url: 'http://127.0.0.1:1/none' }],
  world: [{ name: 'Test World 1', url: 'http://127.0.0.1:9911/w1.xml' }, { name: 'Test World 2', url: 'http://127.0.0.1:9911/w2.xml' }],
}));
process.env.FEEDS_FILE = feedsFile;

const { server } = require('../server');
server.listen(8799, '127.0.0.1', async () => {
  try {
    const d = await (await fetch('http://127.0.0.1:8799/api/news')).json();
    const dkTitles = d.aiDk.map(i => i.title);
    assert.strictEqual(dkTitles.length, 7, 'DK: alle 7 AI-nyheder: ' + JSON.stringify(dkTitles));
    assert.ok(!dkTitles.some(t => /MAIL|Kai|FCK|Vejret/.test(t)), 'ikke-AI holdes ude');
    assert.strictEqual(d.aiWorld.length, 6);
    assert.ok(d.aiDk.every((x, i, a) => !i || a[i - 1].date >= x.date), 'nyeste først');
    assert.ok(d.aiDk.every(x => /^[A-ZÆØÅ0-9 ]{1,4}$/.test(x.tag)), 'forkortelse på hver nyhed');
    assert.ok(d.banner.every(b => Date.now() - Date.parse(b.date) < 864e5), 'banner kun 24 t');
    assert.strictEqual(d.banner.length, 9);
    assert.ok(!d.sources.find(s => s.name === 'Død kilde').ok, 'død kilde vises som fejl');
    assert.ok(!('image' in d.aiDk[0]) && !('related' in d.aiDk[0]), 'ingen billeder, ingen sammenlægning');
    console.log('E2E OK —', JSON.stringify(d.sources.map(s => [s.name, s.ok, s.error || s.count])));
    if (process.argv.includes('--keep')) return console.log('Kører på http://127.0.0.1:8799');
    process.exit(0);
  } catch (e) { console.error('E2E FEJL:', e.message); process.exit(1); }
});
