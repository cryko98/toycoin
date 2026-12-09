'use strict';
/*
 * /api/wall — the Christmas wall.
 *
 *   GET   the approved frames (one shared, CDN-cached reading for every visitor)
 *   POST  a visitor's picture { image: 240×240 JPEG as base64, name? } → goes on the wall straight away.
 *         The owner reviews afterwards and removes pictures in /admin (wall-admin.html), which talks to
 *         /api/wall?admin (api/_lib/wall-admin.js, key required).
 *
 * Storage and the free-plan budget: api/_lib/wall-store.js. Rules: api/_lib/wall-core.js.
 */
const core = require('./_lib/wall-core');
const service = require('./_lib/wall-service');
const { getStore } = require('./_lib/wall-store');
const { send, readJson, clientIp, sameOrigin } = require('./_lib/wall-http');
const admin = require('./_lib/wall-admin');

// Uploads and removals handled by this instance update its copy at once; this is only how long an instance
// that did not see the change keeps its copy (the stored list is itself cached for as long, see wall-service.js).
const INDEX_TTL = 5 * 60 * 1000;
const HOUR = 3600 * 1000;
// per instance; the store's own monthly quota is the hard stop (Hobby never bills for overage)
const perIp = core.makeLimiter({ limit: 3, windowMs: HOUR });
const perHour = core.makeLimiter({ limit: 40, windowMs: HOUR });
const perDay = core.makeLimiter({ limit: 200, windowMs: 24 * HOUR });

const memo = { at: 0, index: null };

async function list(store) {
  if (memo.index && Date.now() - memo.at < INDEX_TTL) return memo.index;
  try {
    memo.index = await service.readIndex(store);
    memo.at = Date.now();
  } catch (e) {
    console.error('[wall] index read failed:', e.message);
    if (!memo.index) throw e;                              // nothing to fall back to
  }
  return memo.index;
}

module.exports = async function handler(req, res) {
  let store;
  try { store = getStore(); } catch (e) { console.error('[wall] store unavailable:', e.message); store = null; }

  const query = new URL(req.url, 'http://x').searchParams;
  if (query.has('admin')) {
    return admin(req, res, store, (state) => { memo.index = core.publicIndex(state.approved); memo.at = Date.now(); });
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    // local development only: the disk driver's pictures are served through here
    const dev = store && store.kind === 'disk' && query.get('dev');
    if (dev) {
      const buf = /^wall\/[ap]\/[^/]+\.jpg$/.test(dev) ? await store.read(dev) : null;
      if (!buf) { res.statusCode = 404; return res.end(); }
      res.statusCode = 200; res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'no-store');
      return res.end(buf);
    }
    if (!store) return send(res, 200, Object.assign(core.publicIndex([]), { open: false }), { 'Cache-Control': 'public, max-age=0, s-maxage=30' });
    try {
      const index = await list(store);
      // shared by every visitor for half a minute: a new or removed picture normally shows everywhere within a minute
      // (Vercel's CDN keeps s-maxage / stale-while-revalidate to itself; the local dev server has no CDN, so nothing is cached there)
      return send(res, 200, Object.assign({}, index, { open: true }), { 'Cache-Control': store.kind === 'disk' ? 'no-store' : 'public, max-age=0, s-maxage=30, stale-while-revalidate=120' });
    } catch {
      return send(res, 503, { error: 'unavailable' });
    }
  }

  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, HEAD, POST'); return send(res, 405, { error: 'method' }); }
  if (!store) return send(res, 503, { error: 'closed', message: 'The wall is not open yet.' });
  if (!sameOrigin(req)) return send(res, 403, { error: 'origin', message: 'Please upload from the Toycoin site.' });

  const ip = clientIp(req);
  if (!perIp.peek(ip)) return send(res, 429, { error: 'slow_down', message: 'That’s enough pictures for now — try again in an hour.' });
  if (!perHour.peek('all') || !perDay.peek('all')) return send(res, 429, { error: 'busy', message: 'The wall is busy right now — please try again later.' });

  try {
    const body = await readJson(req, 100 * 1024);
    core.validateUpload(body);                             // refuse before anything is counted or stored
    perIp.take(ip); perHour.take('all'); perDay.take('all');
    const { id, name, url, index } = await service.submit(store, body);
    memo.index = index; memo.at = Date.now();           // this instance answers with the new wall at once
    return send(res, 201, { ok: true, id, name, url });
  } catch (e) {
    if (e instanceof core.WallError) return send(res, e.status, { error: e.code, message: e.message });
    console.error('[wall] upload failed:', e.message);
    return send(res, 503, { error: 'unavailable', message: 'The wall can’t take pictures right now — please try again later.' });
  }
};
