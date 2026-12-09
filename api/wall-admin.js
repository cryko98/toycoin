'use strict';
/*
 * /api/wall-admin — looking after the Christmas wall (used by /wall-admin.html). Pictures are public as soon as
 * they are uploaded; this is where the owner removes the ones that should not be there.
 * Every request needs the key from the WALL_ADMIN_KEY environment variable in the x-admin-key header.
 *
 *   GET                                   → { pending: [...], approved: [...] }
 *   POST { action, ids }                  → same, after the change
 *        action = remove | rebuild   (approve | reject for pictures held back in wall/p/, unused for now)
 */
const core = require('./_lib/wall-core');
const service = require('./_lib/wall-service');
const { getStore } = require('./_lib/wall-store');
const { send, readJson, clientIp } = require('./_lib/wall-http');

const wrongKey = core.makeLimiter({ limit: 8, windowMs: 10 * 60 * 1000 });
const view = (state) => ({
  pending: state.pending.map(({ id, name, at, url }) => ({ id, name, at, url })),
  approved: state.approved.map(({ id, name, at, url }) => ({ id, name, at, url }))
});

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const expected = process.env.WALL_ADMIN_KEY;
  if (!expected || expected.length < 16) return send(res, 503, { error: 'not_configured' });

  const ip = clientIp(req);
  if (!wrongKey.peek(ip)) return send(res, 429, { error: 'slow_down' });
  if (!core.sameKey(req.headers['x-admin-key'], expected)) { wrongKey.take(ip); return send(res, 401, { error: 'unauthorized' }); }

  let store;
  try { store = getStore(); } catch (e) { console.error('[wall-admin] store unavailable:', e.message); }
  if (!store) return send(res, 503, { error: 'no_store' });

  try {
    if (req.method === 'GET') return send(res, 200, view(await service.adminState(store)));
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return send(res, 405, { error: 'method' }); }
    const body = await readJson(req, 64 * 1024);
    const { done, state } = await service.moderate(store, body && body.action, body && body.ids);
    return send(res, 200, Object.assign({ done }, view(state)));
  } catch (e) {
    if (e instanceof core.WallError) return send(res, e.status, { error: e.code, message: e.message });
    console.error('[wall-admin] failed:', e.message);
    return send(res, 503, { error: 'unavailable', message: e.message });
  }
};
