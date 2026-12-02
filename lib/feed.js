'use strict';
// RSS/Atom parsing and the AI filter. No external dependencies.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—',
  laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', aelig: 'æ', oslash: 'ø', aring: 'å',
  AElig: 'Æ', Oslash: 'Ø', Aring: 'Å', eacute: 'é', uuml: 'ü', ouml: 'ö', auml: 'ä' };

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : m;
  });
}

function stripCdata(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

// Raw inner content of the first matching tag (tag may include a namespace prefix).
function tagContent(xml, tag) {
  const re = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i');
  const m = xml.match(re);
  return m ? stripCdata(m[1]).trim() : '';
}

// Plain text: CDATA removed, entities decoded (twice, for double-encoded feeds), tags removed.
// Only real markup counts as a tag: "<p>", "</a>", "<img …>". "Aktier < 5 pct." is kept.
const TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s[^<>]*)?\/?>|<!--[\s\S]*?-->/g;
function toText(raw) {
  let s = stripCdata(raw).replace(TAG_RE, ' ');
  s = decodeEntities(s);
  // Entity-encoded HTML (&lt;p&gt;…) becomes real tags after one decode: strip those too.
  s = s.replace(TAG_RE, ' ');
  if (/&(#\d+|#x[0-9a-f]+|[a-z]+);/i.test(s)) s = decodeEntities(s); // double-encoded feeds
  return s.replace(/\s+/g, ' ').trim();
}

function attr(tagXml, name) {
  const m = tagXml.match(new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i'));
  return m ? decodeEntities(m[2] !== undefined ? m[2] : m[3]) : '';
}

function safeUrl(u, base) {
  if (!u) return null;
  try {
    const url = new URL(u.trim(), base || undefined);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch { return null; }
}

function findImage(block, link) {
  // media:content / media:thumbnail / enclosure with an image
  const tags = block.match(/<(media:content|media:thumbnail|enclosure|image)\b[^>]*>/gi) || [];
  for (const t of tags) {
    const url = attr(t, 'url') || attr(t, 'href');
    if (!url) continue;
    const type = attr(t, 'type');
    const medium = attr(t, 'medium');
    const isImg = /^media:thumbnail/i.test(t.slice(1)) || /^image\//i.test(type) || medium === 'image'
      || (!type && !medium && /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(url));
    if (isImg) { const u = safeUrl(url, link); if (u) return u; }
  }
  // <image><url>…</url></image> inside item
  const imgUrl = tagContent(block, 'image');
  if (imgUrl && !/</.test(imgUrl)) { const u = safeUrl(decodeEntities(imgUrl), link); if (u) return u; }
  // first <img src> inside description/content (often entity-encoded)
  const html = decodeEntities(stripCdata(block));
  for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
    if (/\b(width|height)\s*=\s*["']?[01]["'\s>]/i.test(tag)) continue; // 1x1 tracking pixel
    const u = safeUrl(attr(tag, 'src'), link); if (u) return u;
  }
  return null;
}

const TZ = { CET: '+0100', CEST: '+0200', GMT: '+0000', UTC: '+0000', BST: '+0100' };
function parseDate(s) {
  if (!s) return null;
  let t = toText(s).replace(/\b(CEST|CET|GMT|UTC|BST)\b/, m => TZ[m]);
  let d = new Date(t);
  // Danish order dd-mm-yyyy [hh:mm] → treat as Copenhagen local time
  const m = t.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) d = new Date(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${(m[4] || '0').padStart(2, '0')}:${m[5] || '00'}:00+01:00`);
  if (isNaN(d)) return null;
  if (d.getTime() > Date.now() + 5 * 60000) d = new Date(); // clamp future dates
  return d.toISOString();
}

function parseFeed(xml, feedUrl) {
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  const items = [];
  for (const raw of blocks) {
    // Remove nested blocks whose <title>/<link> belong to something else (Atom <source>, <image>).
    const b = raw.replace(/<source\b[\s\S]*?<\/source>/gi, '').replace(/<image\b[\s\S]*?<\/image>/gi, '');
    const title = toText(tagContent(b, 'title'));
    let link = '';
    const atomLinks = b.match(/<link\b[^>]*\/?>/gi) || [];
    const alt = atomLinks.find(l => attr(l, 'href') && (!attr(l, 'rel') || attr(l, 'rel') === 'alternate'))
      || atomLinks.find(l => attr(l, 'href') && !/enclosure|self|edit|replies/i.test(attr(l, 'rel')));
    if (alt) link = attr(alt, 'href');
    if (!link) link = toText(tagContent(b, 'link'));
    if (!link) { const g = tagContent(b, 'guid'); if (/^https?:/i.test(g.trim())) link = toText(g); }
    link = safeUrl(link, feedUrl);
    const date = parseDate(tagContent(b, 'pubDate') || tagContent(b, 'dc:date') || tagContent(b, 'published') || tagContent(b, 'updated'));
    const summary = toText(tagContent(b, 'description') || tagContent(b, 'summary') || tagContent(b, 'content:encoded') || tagContent(b, 'content'));
    if (!title || !link) continue;
    const origin = toText(tagContent(raw, 'source')); // fx Google News: det oprindelige medie
    const srcTag = (raw.match(/<source\b[^>]*>/i) || [''])[0];
    const originUrl = srcTag ? attr(srcTag, 'url') : '';
    items.push({ title, link, date, summary, origin, originUrl, image: findImage(raw, link) });
  }
  return items;
}

// Decode raw bytes using the encoding declared in the XML prolog or HTTP header.
function decodeBody(buf, contentType) {
  const head = Buffer.from(buf.slice(0, 200)).toString('latin1');
  let enc = (head.match(/encoding\s*=\s*["']([^"']+)["']/i) || [])[1]
    || ((contentType || '').match(/charset=([^;]+)/i) || [])[1] || 'utf-8';
  enc = enc.trim().toLowerCase();
  try { return new TextDecoder(enc).decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

// The editorial rule: the word "AI" (uppercase, standalone) in title or summary.
// Matches "AI", "AI-forsøg", "AI'en", "(AI)". Not "MAIL", "Kai", "ai".
const AI_RE = /(^|[^A-Za-z0-9ÆØÅæøåÄÖÜäöüÉé])AI(?![A-Za-z0-9ÆØÅæøåÄÖÜäöüÉé])/;
function isAI(item) {
  return AI_RE.test(item.title) || AI_RE.test(item.summary || '');
}

module.exports = { parseFeed, decodeBody, isAI, toText, decodeEntities };
