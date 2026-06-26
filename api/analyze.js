// api/analyze.js — Vercel serverless function
// Распознаёт одежду на фото через vision-модель на OpenRouter.
// Ключ берётся из переменной окружения OPENROUTER_API_KEY (задаётся в настройках Vercel).
// Модель можно сменить переменной VISION_MODEL (любой слаг с openrouter.ai/models).

const MODEL = process.env.VISION_MODEL || 'google/gemini-2.5-flash';

const COLORS = ['black','white','grey','beige','brown','navy','blue','green','red','pink','yellow','orange','purple'];
const CATS = ['top','bottom','dress','outer','shoes','accessory'];
const CUTS = ['oversize','slim','regular','cropped','relaxed'];
const MATERIALS = ['denim','leather','knit','cotton','wool','silk','linen','suede','synthetic'];
const STYLES = ['casual','smart','sport','evening'];
const SEASONS = ['warm','mid','cold'];

const PROMPT = `You are a fashion cataloguing assistant. Look at the photo and identify every distinct clothing item or accessory. Ignore the background, the person's body, skin, hair, face and any non-clothing objects. One photo may contain several garments (for example a top and a bottom) — list each of them separately.

Return ONLY a JSON object, no markdown fences, no commentary, with exactly this shape:
{
  "garments": [
    {
      "category": one of ${JSON.stringify(CATS)},
      "subtype": short lowercase noun in Russian, e.g. "свитер", "джинсы", "ботинки",
      "colors": array of one or two values from ${JSON.stringify(COLORS)}, dominant first,
      "material": one of ${JSON.stringify(MATERIALS)} or null,
      "cut": one of ${JSON.stringify(CUTS)} or null,
      "season": one of ${JSON.stringify(SEASONS)},
      "box": [x0, y0, x1, y1] normalized 0..1 bounding box around this garment, or null
    }
  ],
  "style": array of one or two values from ${JSON.stringify(STYLES)},
  "description": one short sentence in Russian
}
Use only the allowed values. If unsure about material or cut, use null. Do not invent items that are not clearly visible.`;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'method' }); return; }

  const key = process.env.OPENROUTER_API_KEY;
  if (!key) { res.status(500).json({ error: 'no_key', message: 'OPENROUTER_API_KEY не задан в переменных окружения Vercel' }); return; }

  let body;
  try { body = await readBody(req); } catch (e) { body = {}; }
  const image = body && body.image;
  if (!image) { res.status(400).json({ error: 'no_image' }); return; }

  try {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + key,
        'Content-Type': 'application/json',
        'X-Title': 'Wardrobe PWA'
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 800,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: PROMPT },
            { type: 'image_url', image_url: { url: image } }
          ]
        }]
      })
    });
    const data = await r.json();
    if (!r.ok) { res.status(502).json({ error: 'upstream', detail: data }); return; }
    const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content || '';
    const parsed = safeJson(text);
    if (!parsed) { res.status(502).json({ error: 'bad_json', raw: String(text).slice(0, 400) }); return; }
    res.status(200).json(sanitize(parsed));
  } catch (e) {
    res.status(500).json({ error: 'exception', message: String(e && e.message || e) });
  }
}

function readBody(req) {
  if (req.body) return Promise.resolve(typeof req.body === 'string' ? JSON.parse(req.body) : req.body);
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => { d += c; });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch (e) { resolve({}); } });
    req.on('error', reject);
  });
}

function safeJson(text) {
  if (!text) return null;
  let t = String(text).trim().replace(/^```json/i, '').replace(/^```/, '').replace(/```$/, '').trim();
  try { return JSON.parse(t); } catch (e) {}
  const m = t.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
  return null;
}

function sanitize(p) {
  const pick = (v, list) => list.includes(v) ? v : null;
  const garments = Array.isArray(p.garments) ? p.garments.map(g => ({
    category: pick(g.category, CATS) || 'top',
    subtype: typeof g.subtype === 'string' ? g.subtype.slice(0, 40) : '',
    colors: Array.isArray(g.colors) ? g.colors.filter(c => COLORS.includes(c)).slice(0, 3) : [],
    material: pick(g.material, MATERIALS),
    cut: pick(g.cut, CUTS),
    season: pick(g.season, SEASONS) || 'mid',
    box: Array.isArray(g.box) && g.box.length === 4 && g.box.every(n => typeof n === 'number') ? g.box : null
  })) : [];
  const style = Array.isArray(p.style) ? p.style.filter(s => STYLES.includes(s)).slice(0, 2) : [];
  return { garments, style, description: typeof p.description === 'string' ? p.description.slice(0, 160) : '' };
}
