'use strict';
// Afprøver kandidat-feeds (én URL pr. linje i tools/probe-urls.txt) og skriver antal nyheder + nyeste titel.
const fs = require('fs');
const { parseFeed, decodeBody } = require('../lib/feed');
const urls = fs.readFileSync(__dirname + '/probe-urls.txt', 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
(async () => {
  for (const line of urls) {
    // DISCOVER:<side> finder RSS-links i sidens <head>; ITUNES:<søgning> finder podcastens feed
    if (line.startsWith('DISCOVER:') || line.startsWith('ITUNES:')) {
      const isIt = line.startsWith('ITUNES:'); const arg = line.slice(isIt ? 7 : 9);
      const u = isIt ? 'https://itunes.apple.com/search?media=podcast&country=dk&term=' + encodeURIComponent(arg) : arg;
      try {
        const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) AI-nyhedsdashboard/1.0 (RSS-læser)' }, signal: AbortSignal.timeout(12000) });
        const t = await r.text();
        const found = isIt ? JSON.parse(t).results.slice(0, 4).map(x => `${x.collectionName} | ${x.artistName} | ${x.feedUrl}`)
          : (t.match(/<link[^>]+(rss|atom)\+xml[^>]*>/gi) || []).map(l => (l.match(/href=["']([^"']+)/i) || [])[1]);
        console.log(`PROBE FOUND ${r.status} ${line} :: ${JSON.stringify(found)}`);
      } catch (e) { console.log(`PROBE ERR ${line} :: ${e.message}`); }
      continue;
    }
    const u = line;
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) AI-nyhedsdashboard/1.0 (RSS-læser)' }, signal: AbortSignal.timeout(12000) });
      const xml = decodeBody(new Uint8Array(await r.arrayBuffer()), r.headers.get('content-type'));
      const items = r.ok ? parseFeed(xml, u) : [];
      console.log(`PROBE ${r.status} ${items.length} ${u} :: ${items[0] ? items[0].date + ' ' + items[0].title.slice(0, 70) : xml.slice(0, 80).replace(/\s+/g, ' ')}`);
    } catch (e) { console.log(`PROBE ERR 0 ${u} :: ${e.message}`); }
  }
})();
