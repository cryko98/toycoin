'use strict';
/*
 * Christmas wall — what the two endpoints do, on top of a store (see wall-store.js) and the rules (wall-core.js).
 *
 * Pictures go on the wall the moment they are uploaded; the owner looks through them afterwards in
 * /admin (wall-admin.html) and removes what should not be there. The published list (wall/index.json) is always
 * rewritten from a fresh listing of the store, so removing a picture simply closes the gap.
 */
const core = require('./wall-core');

const EMPTY = () => core.publicIndex([]);

// one writer at a time per instance: an upload's listing must not run between another one's put and publish
let chain = Promise.resolve();
const serial = (fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };

// everything in the store, split by state
async function adminState(store) {
  return core.splitListing(await store.list('wall/'));
}

// Write wall/index.json from what is actually in the approved folder. Cached for 5 minutes at the store's CDN:
// each uncached read counts against the free plan's 10,000 reads a month, and the instance that made the change
// does not need to read it back (api/wall.js keeps its own copy).
async function publish(store, approved, now = Date.now()) {
  const index = core.publicIndex(approved, now);
  await store.put(core.INDEX, Buffer.from(JSON.stringify(index)), { contentType: 'application/json', maxAge: 300, overwrite: true });
  return index;
}

// a visitor's upload → straight onto the wall
async function submit(store, body, now = Date.now()) {
  const { buf, name } = core.validateUpload(body);
  const id = core.makeId(now);
  return serial(async () => {
    const put = await store.put(core.pathFor('approved', id, name), buf, { contentType: 'image/jpeg' });
    const index = await publish(store, (await adminState(store)).approved, now);
    return { id, name, url: put.url, index };
  });
}

// the public list, as last published
async function readIndex(store) {
  const raw = await store.read(core.INDEX);
  if (!raw) return EMPTY();
  try {
    const j = JSON.parse(raw.toString('utf8'));
    if (!j || !Array.isArray(j.frames)) return EMPTY();
    return j;
  } catch { return EMPTY(); }
}

/*
 * action: remove  (delete pictures from the wall)
 *         approve (pending → wall) | reject (delete pending) — only for pictures held back in wall/p/, which
 *                 nothing creates at the moment; kept so the wall can be switched back to review-first
 *         rebuild (republish the list from the store)
 * Always ends by re-listing the store and republishing, so a half-finished earlier run heals itself.
 */
async function moderate(store, action, ids, now = Date.now()) {
  if (!['approve', 'reject', 'remove', 'rebuild'].includes(action)) throw new core.WallError('bad_request', 'Unknown action.');
  const want = new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && core.ID_RE.test(id)));
  if (action !== 'rebuild' && !want.size) throw new core.WallError('bad_request', 'Nothing selected.');
  return serial(async () => {
    const before = await adminState(store);
    let done = 0;
    if (action === 'approve') {
      for (const p of before.pending.filter((x) => want.has(x.id))) {
        await store.copy(p.pathname, core.pathFor('approved', p.id, p.name));
        await store.del([p.pathname]);
        done++;
      }
    } else if (action === 'reject' || action === 'remove') {
      const gone = before[action === 'reject' ? 'pending' : 'approved'].filter((x) => want.has(x.id));
      await store.del(gone.map((x) => x.pathname));
      done = gone.length;
    }
    const changed = done || action === 'rebuild';
    const after = changed ? await adminState(store) : before;
    if (changed) await publish(store, after.approved, now);
    return { done, state: after };
  });
}

module.exports = { submit, readIndex, adminState, publish, moderate };
