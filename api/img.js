// api/img.js — Vercel serverless function
// Проксирует картинку через свой домен с заголовком CORS,
// чтобы PWA могла прочитать её в canvas и проанализировать без ошибки tainted canvas.

export default async function handler(req, res) {
  const url = req.query.url;
  if (!url) { res.status(400).end(); return; }
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WardrobeBot/1.0)' } });
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).send(buf);
  } catch (e) {
    res.status(500).end();
  }
}
