'use strict';
/*
 * Christmas wall — what the two endpoints do, on top of a store (see wall-store.js) and the rules (wall-core.js).
 */
const core = require('./wall-core');

const EMPTY = () => core.publicIndex([]);

// a visitor's upload → stored as pending; nothing public changes
async function submit(store, body, now = Date.now()) {
  const { buf, name } = core.validateUpload(body);
  const id = core.makeId(now);
  await store.put(core.pathFor('pending', id, name), buf, { contentType: 'image/jpeg' });
  return { id, name };
}

// the public list (approved only), as last published
async function readIndex(store) {
  const raw = await store.read(core.INDEX);
  if (!raw) return EMPTY();
  try {
    const j = JSON.parse(raw.toString('utf8'));
    if (!j || !Array.isArray(j.frames)) return EMPTY();
    return j;
  } catch { return EMPTY(); }
}

// everything, for the moderator
async function adminState(store) {
  return core.splitListing(await store.list('wall/'));
}

// write wall/index.json from what is actually in the approved folder
async function publish(store, approved, now = Date.now()) {
  const index = core.publicIndex(approved, now);
  await store.put(core.INDEX, Buffer.from(JSON.stringify(index)), { contentType: 'application/json', maxAge: 60, overwrite: true });
  return index;
}

/*
 * action: approve (pending → approved) | reject (delete pending) | remove (delete approved) | rebuild
 * Always ends by re-listing the store and republishing the index, so a half-finished earlier run heals itself.
 */
async function moderate(store, action, ids, now = Date.now()) {
  if (!['approve', 'reject', 'remove', 'rebuild'].includes(action)) throw new core.WallError('bad_request', 'Unknown action.');
  const want = new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && core.ID_RE.test(id)));
  if (action !== 'rebuild' && !want.size) throw new core.WallError('bad_request', 'Nothing selected.');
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
  const after = done || action === 'rebuild' ? await adminState(store) : before;
  if (done || action === 'rebuild') await publish(store, after.approved, now);
  return { done, state: after };
}

module.exports = { submit, readIndex, adminState, publish, moderate };
