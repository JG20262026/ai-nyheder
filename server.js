'use strict';
// AI-nyhedsdashboard: lokal server. Start: node server.js  → http://localhost:8787
const http = require('http');
const fs = require('fs');
const path = require('path');
const { parseFeed, decodeBody, isAI } = require('./lib/feed');

const PORT = Number(process.env.PORT) || 8787;
const HOST = '127.0.0.1'; // kun din egen computer
const CACHE_MS = 10 * 60 * 1000; // hent feeds højst hvert 10. minut
const RETRY_MS = 60 * 1000;      // ... men prøv igen efter 1 minut, hvis en kilde fejlede
const STALE_DAYS = 7;            // advar, hvis en kildes nyeste nyhed er ældre end dette
const TIMEOUT_MS = 12000;
const UA = 'Mozilla/5.0 (Macintosh) AI-nyhedsdashboard/1.0 (RSS-læser, JP/Politikens Hus)';
const FEEDS_FILE = process.env.FEEDS_FILE || path.join(__dirname, 'feeds.json');

let cache = null; // { at, data, anyFailed }
const lastGood = new Map(); // kilde-url → seneste vellykkede nyheder
let inflight = null;

async function fetchFeed(src, group) {
  const started = Date.now();
  try {
    const res = await fetch(src.url, {
      headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'follow',
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = new Uint8Array(await res.arrayBuffer());
    const xml = decodeBody(buf, res.headers.get('content-type'));
    const items = parseFeed(xml, src.url);
    if (!items.length) throw new Error('Ingen nyheder fundet i feedet (måske ikke RSS)');
    const newest = items.map(i => i.date).filter(Boolean).sort().pop() || null;
    const stale = !newest || Date.now() - Date.parse(newest) > STALE_DAYS * 86400000;
    const tag = (src.tag || src.name.slice(0, 3)).toUpperCase();
    // Kun medier fra bestemte domæner (fx .dk), når feedet samler mange lande
    if (src.aggregator && process.env.DEBUG_FEEDS) console.log('DEBUG', src.name, JSON.stringify(items.slice(0, 3).map(i => [i.origin, i.originUrl])), JSON.stringify(xml.match(/<source\b[^>]*>[^<]*<\/source>/i)));
    const keep = i => !src.onlyDomain || (() => { try { return new URL(i.originUrl).hostname.endsWith(src.onlyDomain); } catch { return false; } })();
    const out = items.filter(keep).map(i => {
      if (src.aggregator && i.origin) {
        // "Overskrift - Berlingske" → "Overskrift", kilde "Berlingske (via Google News)"
        const title = i.title.endsWith(' - ' + i.origin) ? i.title.slice(0, -(i.origin.length + 3)) : i.title;
        return { ...i, title, source: `${i.origin} (via ${src.via || src.name})`, tag: abbr(i.origin) };
      }
      return { ...i, source: src.name, tag };
    });
    lastGood.set(src.url, { at: new Date().toISOString(), items: out });
    return { status: { name: src.name, group, url: src.url, ok: true, count: items.length, newest, stale, ms: Date.now() - started }, items: out };
  } catch (e) {
    const msg = e.name === 'TimeoutError' ? 'Svarede ikke inden for ' + TIMEOUT_MS / 1000 + ' sek.' : (e.cause && (e.cause.code || (e.cause.errors && e.cause.errors[0] && e.cause.errors[0].code))) || e.message;
    const friendly = msg === 'fetch failed' ? 'Kunne ikke forbinde til mediet' : msg;
    const prev = lastGood.get(src.url); // vis sidste gode nyheder, men markér kilden som fejlet
    return { status: { name: src.name, group, url: src.url, ok: false, error: String(friendly), keptFrom: prev ? prev.at : null, ms: Date.now() - started },
      items: prev ? prev.items : [] };
  }
}

function newestFirst(a, b) { return (b.date || '').localeCompare(a.date || ''); }
function linkKey(link) {
  try { const u = new URL(link); u.hash = ''; [...u.searchParams.keys()].filter(k => /^utm_/i.test(k)).forEach(k => u.searchParams.delete(k)); return u.href; }
  catch { return link; }
}
const titleKey = t => t.toLowerCase().replace(/[^a-z0-9æøåäöüé]+/g, '');
function dedupe(items) { // første forekomst vinder: direkte feeds står før Google News i feeds.json
  const seen = new Set();
  return items.filter(i => {
    const k1 = linkKey(i.link), k2 = 't:' + titleKey(i.title);
    if (seen.has(k1) || seen.has(k2)) return false;
    seen.add(k1); seen.add(k2); return true;
  });
}
const KNOWN = { 'Jyllands-Posten': 'JP', 'Berlingske': 'BER', 'B.T.': 'BT', 'Finans': 'FIN', 'Kristeligt Dagblad': 'KD',
  'Computerworld': 'CW', 'DR': 'DR', 'TV 2': 'TV2', 'Politiken': 'POL', 'Ekstra Bladet': 'EB', 'Børsen': 'BØR',
  'Information': 'INF', 'Altinget': 'ALT', 'Version2': 'V2', 'Ingeniøren': 'ING', 'Reuters': 'RTR', 'The Guardian': 'GDN',
  'TechCrunch': 'TC', 'WIRED': 'WRD', 'Wired': 'WRD', 'CNBC': 'CNBC', 'Bloomberg': 'BBG', 'Financial Times': 'FT',
  'The Verge': 'VRG', 'BBC': 'BBC', 'The New York Times': 'NYT', 'Forbes': 'FRB', 'CNN': 'CNN', 'HuffPost': 'HUF' };
function abbr(name) {
  if (KNOWN[name]) return KNOWN[name];
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(w => w && !/^(the|og|and|of)$/i.test(w));
  return (words.length > 1 ? words.map(w => w[0]).join('') : (words[0] || '?')).slice(0, 3).toUpperCase();
}
function loadFeeds() {
  let feeds;
  try { feeds = JSON.parse(fs.readFileSync(FEEDS_FILE, 'utf8')); }
  catch (e) { throw new Error('feeds.json kan ikke læses: ' + e.message); }
  const clean = g => (Array.isArray(feeds[g]) ? feeds[g] : []).filter(s => s && typeof s.name === 'string' && typeof s.url === 'string' && /^https?:\/\//.test(s.url));
  const out = { dk: clean('dk'), world: clean('world') };
  if (!out.dk.length && !out.world.length) throw new Error('feeds.json indeholder ingen gyldige kilder (felterne "dk" og "world" med name + url)');
  return out;
}
const short = ({ title, link, date, source, tag, summary }) => // originUrl udelades bevidst
  ({ title, link, date, source, tag, summary: summary.length > 300 ? summary.slice(0, 297).replace(/\s+\S*$/, '') + ' …' : summary });
const WEEK_MS = 7 * 86400000;

async function collect() {
  const feeds = loadFeeds();
  const jobs = [...feeds.dk.map(s => fetchFeed(s, 'dk')), ...feeds.world.map(s => fetchFeed(s, 'world'))];
  const results = await Promise.all(jobs);
  const dk = dedupe(results.filter(r => r.status.group === 'dk').flatMap(r => r.items)).sort(newestFirst);
  const world = dedupe(results.filter(r => r.status.group === 'world').flatMap(r => r.items)).sort(newestFirst);
  const now = Date.now();
  const recent = i => i.date && now - Date.parse(i.date) < 24 * 3600 * 1000;
  return {
    fetchedAt: new Date().toISOString(),
    sources: results.map(r => r.status),
    banner: dk.filter(recent).slice(0, 400).map(({ title, link, date, source, tag }) => ({ title, link, date, source, tag })),
    // AI-filter på fuld tekst; resumé forkortes kun til visning
    aiDk: dk.filter(i => isAI(i) && i.date && now - Date.parse(i.date) < WEEK_MS).slice(0, 80).map(short),
    aiWorld: world.filter(i => isAI(i) && i.date && now - Date.parse(i.date) < WEEK_MS).slice(0, 80).map(short),
  };
}

async function getData(force) {
  if (!force && cache && Date.now() - cache.at < (cache.anyFailed ? RETRY_MS : CACHE_MS)) return cache.data;
  if (!inflight) inflight = collect().then(d => { cache = { at: Date.now(), data: d, anyFailed: d.sources.some(s => !s.ok) }; return d; }).finally(() => { inflight = null; });
  return inflight;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // Kun forespørgsler til localhost (beskytter mod DNS-rebinding fra fremmede sider).
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) { res.writeHead(403); return res.end('Forbudt'); }
  try {
    if (url.pathname === '/api/news') {
      // "Opdatér nu" kræver en header, som fremmede sider ikke kan sende uden CORS-tilladelse.
      const force = url.searchParams.has('refresh') && req.headers['x-dashboard'] === '1';
      const data = await getData(force);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(data));
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'self'; img-src data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'" });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Ikke fundet');
  } catch (e) {
    console.error(e);
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Serverfejl: ' + e.message }));
  }
});

if (require.main === module) {
  server.on('error', e => {
    if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} er optaget. Kører dashboardet allerede i et andet vindue? Åbn http://localhost:${PORT}`);
    else console.error('Kunne ikke starte:', e.message);
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    console.log('AI-nyhedsdashboard kører på http://localhost:' + PORT + '  (stop med Ctrl+C)');
    getData().then(d => {
      const ok = d.sources.filter(s => s.ok).length;
      console.log(`Hentet ${ok}/${d.sources.length} kilder. AI Danmark: ${d.aiDk.length}, AI Verden: ${d.aiWorld.length}, banner: ${d.banner.length}`);
      d.sources.filter(s => !s.ok).forEach(s => console.log(`  ✗ ${s.name}: ${s.error}`));
    }).catch(e => console.error('Fejl ved hentning:', e.message));
  });
}
module.exports = { server, collect };
