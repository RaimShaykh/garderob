// api/parse.js — Vercel serverless function
// Тянет страницу на сервере (обходит CORS) и достаёт образы.
// Есть точный разбор для theblueprint.ru и общий фолбэк для остальных сайтов.

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const url = req.query.url;
  if (!url) { res.status(400).json({ error: 'no url' }); return; }
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WardrobeBot/1.0)', 'Accept': 'text/html' }
    });
    const html = await r.text();
    res.status(200).json(parseHtml(html, url));
  } catch (e) {
    res.status(500).json({ error: String(e && e.message || e) });
  }
}

export function parseHtml(html, baseUrl) {
  let host = '';
  try { host = new URL(baseUrl).host; } catch (e) {}
  if (/theblueprint\.ru/i.test(host)) return parseBlueprint(html, baseUrl);
  return parseGeneric(html, baseUrl);
}

/* ---------- The Blueprint ---------- */
function parseBlueprint(html, baseUrl) {
  let path = '/';
  try { path = new URL(baseUrl).pathname; } catch (e) {}
  const optimized = uniq([...html.matchAll(/\/upload\/collections\/\d+\/optimized\/[^"'\s)]+?\.(?:jpe?g|png|webp)/gi)].map(m => abs(m[0], baseUrl)));

  // страница конкретной коллекции: /fashion-show/2027/resort-2027-elie-saab
  const detail = path.match(/\/fashion-show\/(\d{4})\/([^/?#]+)/i);
  if (detail) {
    const info = slugInfo(detail[2], detail[1]);
    return { type: 'looks', brand: info.brand, season: info.season, year: detail[1], looks: optimized };
  }

  // страница со списком коллекций: /fashion-show или /fashion-show/2027
  const links = [...html.matchAll(/\/fashion-show\/(\d{4})\/([a-z0-9\-]+)/gi)];
  const seen = new Set();
  const collections = [];
  let i = 0;
  for (const m of links) {
    const url = abs('/fashion-show/' + m[1] + '/' + m[2], baseUrl);
    if (seen.has(url)) continue;
    seen.add(url);
    const info = slugInfo(m[2], m[1]);
    collections.push({ url, brand: info.brand, season: info.season, year: m[1], cover: optimized[i] || null });
    i++;
  }
  return { type: 'collections', count: collections.length, collections };
}

const SEASONS = {
  'resort': 'Resort',
  'springsummer': 'Spring/Summer',
  'prefall': 'Pre-Fall',
  'fallwinter': 'Fall/Winter',
  'couture springsummer': 'Couture Spring/Summer',
  'couture fallwinter': 'Couture Fall/Winter'
};
function slugInfo(slug, year) {
  const parts = slug.split('-');
  const yi = parts.indexOf(String(year));
  let season = '', brand = '';
  if (yi >= 0) { season = parts.slice(0, yi).join(' '); brand = parts.slice(yi + 1).join(' '); }
  else { brand = slug.replace(/-/g, ' '); }
  const seasonKey = season.toLowerCase();
  return { brand: titleCase(brand), season: SEASONS[seasonKey] || titleCase(season) };
}

/* ---------- общий фолбэк ---------- */
function parseGeneric(html, baseUrl) {
  const items = [];
  const ld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)];
  for (const m of ld) { try { collectLd(JSON.parse(m[1].trim()), items, baseUrl); } catch (e) {} }
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  if (og) items.push({ name: title(html), image: abs(og[1], baseUrl) });
  const imgs = [...html.matchAll(/<img[^>]+(?:data-src|srcset|src)=["']([^"']+\.(?:jpg|jpeg|png|webp)[^"']*)["']/gi)].map(m => m[1].split(' ')[0]);
  imgs.forEach(src => items.push({ name: '', image: abs(src, baseUrl) }));
  const seen = new Set();
  const out = [];
  for (const it of items) {
    if (!it.image || seen.has(it.image)) continue;
    if (/sprite|logo|icon|favicon|placeholder|1x1|pixel/i.test(it.image)) continue;
    seen.add(it.image);
    out.push(it);
  }
  return { type: 'generic', items: out.slice(0, 40) };
}
function collectLd(node, items, base) {
  if (Array.isArray(node)) { node.forEach(n => collectLd(n, items, base)); return; }
  if (node && typeof node === 'object') {
    if (/Product/i.test(JSON.stringify(node['@type'] || ''))) {
      let img = node.image; if (Array.isArray(img)) img = img[0]; if (img && typeof img === 'object') img = img.url;
      if (img) items.push({ name: node.name || '', image: abs(img, base) });
    }
    Object.values(node).forEach(v => { if (v && typeof v === 'object') collectLd(v, items, base); });
  }
}

/* ---------- утилиты ---------- */
function abs(src, base) { try { return new URL(src, base).href; } catch (e) { return src; } }
function uniq(arr) { const s = new Set(), o = []; for (const x of arr) if (!s.has(x)) { s.add(x); o.push(x); } return o; }
function title(html) { const m = html.match(/<title[^>]*>([^<]*)<\/title>/i); return m ? m[1].trim() : ''; }
function titleCase(s) { return s.split(' ').filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '); }
