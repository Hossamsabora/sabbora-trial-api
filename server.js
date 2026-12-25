/* سبورة إنفينيتي — سيرفر النسخة التجريبية (بدون أي مكتبات خارجية) */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8792;
const DAYS = 7;
const DAY = 86400000;
const DB = process.env.TRIAL_DB || path.join(__dirname, 'trial.json');

function load() {
  try { return JSON.parse(fs.readFileSync(DB, 'utf8')) || {}; } catch (e) { return {}; }
}
function save(db) {
  // write atomically: tmp then rename
  const tmp = DB + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, DB);
}
function json(res, code, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(s)
  });
  res.end(s);
}
function ok(fp) {
  const now = Date.now();
  let db = load();
  if (!db || typeof db !== 'object' || Array.isArray(db)) db = {};
  let rec = db[fp];
  if (!rec || typeof rec.start !== 'number' || rec.start < 1500000000000) {
    rec = { start: now, first: now, hits: 0 };
    db[fp] = rec;
  }
  rec.hits = (rec.hits || 0) + 1;
  rec.last = now;
  try { save(db); } catch (e) { /* disk problem: keep serving, fail open */ }
  const left = Math.max(0, Math.ceil((rec.start + DAYS * DAY - now) / DAY));
  return { start: rec.start, daysLeft: left, days: DAYS };
}

const srv = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400'
    });
    return res.end();
  }
  const url = (req.url || '').split('?')[0];
  if (req.method === 'GET' && (url === '/health' || url === '/')) {
    return json(res, 200, { ok: true, days: DAYS, devices: Object.keys(load()).length });
  }
  if (req.method === 'POST' && url === '/trial/start') {
    let body = '';
    let tooBig = false;
    req.on('data', c => {
      body += c;
      if (body.length > 4096) { tooBig = true; req.destroy(); }
    });
    req.on('end', () => {
      if (tooBig) return json(res, 413, { ok: false });
      let fp = '';
      try { fp = String(JSON.parse(body || '{}').fp || ''); } catch (e) {}
      fp = fp.replace(/[^a-f0-9]/gi, '').slice(0, 64);
      if (fp.length < 16) return json(res, 400, { ok: false, error: 'bad fp' });
      try {
        const r = ok(fp);
        return json(res, 200, { ok: true, start: r.start, daysLeft: r.daysLeft, days: r.days });
      } catch (e) {
        return json(res, 200, { ok: false, failOpen: true });
      }
    });
    return;
  }
  return json(res, 404, { ok: false });
});
srv.listen(PORT, () => console.log('trial server on ' + PORT + ' db=' + DB));
