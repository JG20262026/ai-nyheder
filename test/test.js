'use strict';
// Kør: node --test test/test.js   (bruger kun syntetiske testdata)
const test = require('node:test');
const assert = require('node:assert');
const { parseFeed, decodeBody, isAI } = require('../lib/feed');

test('AI-filter: rammer de rigtige ord', () => {
  const yes = ['AI', 'Ny AI-lov vedtaget', 'AI’en fejlede', "AI's rolle", '(AI) i skolen', 'Regeringen satser på AI.', 'AI: Hvad nu?'];
  const no = ['MAIL fra chefen', 'Kai vandt', 'ai i små bogstaver', 'THAILAND', 'SAIL', 'Kunstig intelligens uden forkortelse', 'AIDS-dagen'];
  for (const t of yes) assert.ok(isAI({ title: t }), 'burde matche: ' + t);
  for (const t of no) assert.ok(!isAI({ title: t }), 'burde IKKE matche: ' + t);
  assert.ok(isAI({ title: 'Neutral overskrift', summary: 'Teksten nævner AI.' }), 'resumé tæller med');
});

test('RSS 2.0 med CDATA, entities og billeder', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?><rss><channel><title>Kanal</title>
  <item><title><![CDATA[TEST: Ny AI-model &amp; data]]></title><link>https://eksempel.dk/a</link>
    <pubDate>Wed, 02 Dec 2026 05:00:00 +0100</pubDate><description>&lt;p&gt;Resumé &lt;img src="https://eksempel.dk/b.jpg"&gt;&lt;/p&gt;</description></item>
  <item><title>TEST: Med enclosure</title><link>https://eksempel.dk/c</link><enclosure url="https://eksempel.dk/c.jpg" type="image/jpeg" length="1"/></item>
  <item><title>TEST: Med media:content</title><link>https://eksempel.dk/d</link><media:content url="https://eksempel.dk/d.png" medium="image"/></item>
  <item><title>TEST: Farligt link</title><link>javascript:alert(1)</link></item>
  </channel></rss>`;
  const items = parseFeed(xml);
  assert.strictEqual(items.length, 3, 'javascript:-link afvises');
  assert.strictEqual(items[0].title, 'TEST: Ny AI-model & data');
  assert.strictEqual(items[0].date, '2026-12-02T04:00:00.000Z');
  assert.strictEqual(items[0].image, 'https://eksempel.dk/b.jpg');
  assert.strictEqual(items[0].summary, 'Resumé');
  assert.strictEqual(items[1].image, 'https://eksempel.dk/c.jpg');
  assert.strictEqual(items[2].image, 'https://eksempel.dk/d.png');
});

test('Atom-feed', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">TEST: AI in Europe</title>
    <link rel="alternate" href="https://example.com/x"/><link rel="enclosure" href="https://example.com/x.mp3"/>
    <published>2026-12-01T10:00:00Z</published><summary>Sum</summary>
    <media:thumbnail url="https://example.com/t.jpg"/></entry></feed>`;
  const [i] = parseFeed(xml);
  assert.strictEqual(i.link, 'https://example.com/x');
  assert.strictEqual(i.image, 'https://example.com/t.jpg');
  assert.ok(isAI(i));
});

test('ISO-8859-1 tegnsæt (æøå) afkodes korrekt', () => {
  const xml = '<?xml version="1.0" encoding="ISO-8859-1"?><rss><channel><item><title>TEST: Kø på Ærø</title><link>https://eksempel.dk/e</link></item></channel></rss>';
  const buf = new Uint8Array(Buffer.from(xml, 'latin1'));
  const [i] = parseFeed(decodeBody(buf, 'text/xml'));
  assert.strictEqual(i.title, 'TEST: Kø på Ærø');
});

test('Regression fra review', () => {
  const [a] = parseFeed(`<feed><entry><source><title>Kildefeed</title></source><title>TEST: Rigtig AI-titel</title><link href="https://x.dk/1"/></entry></feed>`);
  assert.strictEqual(a.title, 'TEST: Rigtig AI-titel', 'Atom <source>-titel må ikke vinde');
  const [b] = parseFeed(`<rss><item><title>Aktier &lt; 5 pct. og AI &gt; alt</title><link>https://x.dk/2</link></item></rss>`);
  assert.strictEqual(b.title, 'Aktier < 5 pct. og AI > alt'); assert.ok(isAI(b));
  const [c] = parseFeed(`<rss><item><title>T</title><link>https://x.dk/3</link><pubDate>Tue, 01 Dec 2026 10:00:00 CET</pubDate></item></rss>`);
  assert.strictEqual(c.date, '2026-12-01T09:00:00.000Z', 'CET forstås');
  const [d] = parseFeed(`<rss><item><title>T</title><link>https://x.dk/4</link><pubDate>01-12-2026 10:00</pubDate></item></rss>`);
  assert.strictEqual(d.date, '2026-12-01T09:00:00.000Z', 'dansk dd-mm-åååå');
  const [e] = parseFeed(`<rss><item><title>Neutral</title><link>https://x.dk/5</link><description>${'x '.repeat(300)} AI til sidst</description></item></rss>`);
  assert.ok(isAI(e), 'AI langt nede i resuméet tæller');
  const [f] = parseFeed(`<rss><item><title>Rel</title><link>/artikel/6</link></item></rss>`, 'https://x.dk/rss');
  assert.strictEqual(f.link, 'https://x.dk/artikel/6', 'relative links løses');
  const [g] = parseFeed(`<rss><item><title>P</title><link>https://x.dk/7</link><description>&lt;img src="https://t.dk/px.gif" width="1" height="1"&gt;&lt;img src="https://x.dk/rigtig.jpg"&gt;</description></item></rss>`);
  assert.strictEqual(g.image, 'https://x.dk/rigtig.jpg', 'sporingspixel springes over');
  const [h] = parseFeed(`<rss><item><title>Fremtid</title><link>https://x.dk/8</link><pubDate>Fri, 01 Jan 2100 10:00:00 GMT</pubDate></item></rss>`);
  assert.ok(Date.parse(h.date) <= Date.now() + 1000, 'fremtidige datoer klemmes');
});


test('Google News: oprindeligt medie gemmes', () => {
  const [i] = parseFeed(`<rss><channel><item><title>Ny AI-lov vedtaget - Berlingske</title><link>https://news.google.com/rss/articles/abc</link><source url="https://www.berlingske.dk">Berlingske</source></item></channel></rss>`);
  assert.strictEqual(i.origin, 'Berlingske');
  assert.strictEqual(i.title, 'Ny AI-lov vedtaget - Berlingske');
});

test('Google News: kildens adresse gemmes (til .dk-filter)', () => {
  const [i] = parseFeed(`<rss><channel><item><title>AI-aksjer - Finansavisen</title><link>https://news.google.com/rss/articles/n</link><source url="https://www.finansavisen.no">Finansavisen</source></item></channel></rss>`);
  assert.strictEqual(i.originUrl, 'https://www.finansavisen.no');
});
