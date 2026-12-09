'use strict';
/*
 * /api/wall?admin — looking after the Christmas wall (used by /admin (wall-admin.html)). Pictures are public as soon as
 * they are uploaded; this is where the owner removes the ones that should not be there.
 * Every request needs the key from the WALL_ADMIN_KEY environment variable in the x-admin-key header.
 *
 * Runs inside api/wall.js, not as a function of its own, so that a removal reaches the instance that answers
 * the public list straight away (onChange) instead of waiting for the stored list's cache to expire.
 *
 *   GET                                   → { pending: [...], approved: [...] }
 *   POST { action, ids }                  → same, after the change
 *        action = remove | rebuild   (approve | reject for pictures held back in wall/p/, unused for now)
 */
const core = require('./wall-core');
const service = require('./wall-service');
const { send, readJson, clientIp } = require('./wall-http');

const wrongKey = core.makeLimiter({ limit: 8, windowMs: 10 * 60 * 1000 });
const view = (state) => ({
  pending: state.pending.map(({ id, name, at, url }) => ({ id, name, at, url })),
  approved: state.approved.map(({ id, name, at, url }) => ({ id, name, at, url }))
});

module.exports = async function admin(req, res, store, onChange = () => {}) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const expected = process.env.WALL_ADMIN_KEY;
  if (!expected || expected.length < 16) return send(res, 503, { error: 'not_configured' });

  const ip = clientIp(req);
  if (!wrongKey.peek(ip)) return send(res, 429, { error: 'slow_down' });
  if (!core.sameKey(req.headers['x-admin-key'], expected)) { wrongKey.take(ip); return send(res, 401, { error: 'unauthorized' }); }

  if (!store) return send(res, 503, { error: 'no_store' });

  try {
    if (req.method === 'GET') { const state = await service.adminState(store); onChange(state); return send(res, 200, view(state)); }
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return send(res, 405, { error: 'method' }); }
    const body = await readJson(req, 64 * 1024);
    const { done, state } = await service.moderate(store, body && body.action, body && body.ids);
    onChange(state);
    return send(res, 200, Object.assign({ done }, view(state)));
  } catch (e) {
    if (e instanceof core.WallError) return send(res, e.status, { error: e.code, message: e.message });
    console.error('[wall-admin] failed:', e.message);
    return send(res, 503, { error: 'unavailable', message: e.message });
  }
};
