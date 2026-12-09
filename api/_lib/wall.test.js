'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');

const core = require('./wall-core');
const service = require('./wall-service');
const { diskDriver } = require('./wall-store');

// a structurally valid JPEG of the given frame size, padded to `bytes`
function fakeJpeg(w = core.SIZE, h = core.SIZE, bytes = 4000) {
  const sof = Buffer.from([0xFF, 0xC0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  const app0 = Buffer.from([0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const sos = Buffer.from([0xFF, 0xDA, 0x00, 0x08, 0x01, 1, 0, 0, 0x3F, 0]);
  const pad = Buffer.alloc(Math.max(0, bytes - 2 - app0.length - sof.length - sos.length - 2), 0x55);
  return Buffer.concat([Buffer.from([0xFF, 0xD8]), app0, sof, sos, pad, Buffer.from([0xFF, 0xD9])]);
}
const b64 = (buf) => buf.toString('base64');
const tmpStore = () => diskDriver(fs.mkdtempSync(path.join(os.tmpdir(), 'toywall-')));

test('names are cleaned, capped and never empty', () => {
  assert.strictEqual(core.cleanName('  Patrik   the\tElf  '), 'Patrik the Elf');
  assert.strictEqual(core.cleanName('<script>alert(1)</script>'), 'script alert 1 script');
  assert.strictEqual(core.cleanName(''), core.DEFAULT_NAME);
  assert.strictEqual(core.cleanName('   '), core.DEFAULT_NAME);
  assert.strictEqual(core.cleanName('@@@'), core.DEFAULT_NAME);
  assert.strictEqual(core.cleanName(42), core.DEFAULT_NAME);
  assert.strictEqual([...core.cleanName('x'.repeat(80))].length, core.NAME_MAX);
  assert.strictEqual(core.cleanName('Zoé Ünnep'), 'Zoé Ünnep');
  assert.strictEqual(core.cleanName('a\u0000b‮c'), 'a b c');
});

test('only a plain valid X handle becomes a link', () => {
  assert.strictEqual(core.xHandle('@toycoin_toys'), 'toycoin_toys');
  assert.strictEqual(core.xHandle('toycoin_toys'), null);
  assert.strictEqual(core.xHandle('@bad handle'), null);
  assert.strictEqual(core.xHandle('@' + 'a'.repeat(16)), null);
});

test('jpegSize reads the frame size and rejects anything that is not a whole JPEG', () => {
  assert.deepStrictEqual(core.jpegSize(fakeJpeg(240, 240)), { width: 240, height: 240 });
  assert.deepStrictEqual(core.jpegSize(fakeJpeg(640, 480)), { width: 640, height: 480 });
  assert.throws(() => core.jpegSize(Buffer.from('<svg onload=alert(1)>')), core.WallError);
  assert.throws(() => core.jpegSize(Buffer.from([0x89, 0x50, 0x4E, 0x47])), core.WallError);
  assert.throws(() => core.jpegSize(fakeJpeg().subarray(0, 500)), core.WallError);            // truncated
  assert.throws(() => core.jpegSize(Buffer.from([0xFF, 0xD8, 0xFF, 0xD9])), core.WallError);  // no frame
});

test('validateUpload accepts exactly the picture the page makes', () => {
  const img = fakeJpeg();
  const ok = core.validateUpload({ image: 'data:image/jpeg;base64,' + b64(img), name: ' @toycoin_toys ' });
  assert.ok(ok.buf.equals(img));
  assert.strictEqual(ok.name, '@toycoin_toys');
  assert.strictEqual(core.validateUpload({ image: b64(img) }).name, core.DEFAULT_NAME);

  const bad = (body, code) => assert.throws(() => core.validateUpload(body), (e) => e instanceof core.WallError && e.code === code);
  bad(null, 'bad_request');
  bad({ image: b64(img), website: 'http://spam' }, 'bad_request');                           // honeypot filled
  bad({}, 'bad_image');
  bad({ image: 'data:image/png;base64,' + b64(img) }, 'bad_image');
  bad({ image: 'not base64 !!' }, 'bad_image');
  bad({ image: b64(fakeJpeg(240, 240, 100)) }, 'bad_image');                                  // too small
  bad({ image: b64(fakeJpeg(240, 240, core.MAX_BYTES + 1)) }, 'bad_image');                   // too large
  bad({ image: b64(fakeJpeg(241, 240)) }, 'bad_image');                                       // wrong size
  bad({ image: b64(fakeJpeg(1024, 1024)) }, 'bad_image');
  bad({ image: b64(Buffer.alloc(4000, 0x41)) }, 'not_jpeg');
});

test('ids sort by time and pathnames round-trip', () => {
  const a = core.makeId(1_800_000_000_000), b = core.makeId(1_800_000_000_001);
  assert.match(a, core.ID_RE);
  assert.ok(a < b);
  assert.notStrictEqual(core.makeId(5), core.makeId(5));
  assert.strictEqual(core.idTime(a), 1_800_000_000_000);

  const p = core.pathFor('pending', a, 'Zoé & the elves');
  assert.ok(p.startsWith('wall/p/') && p.endsWith('.jpg'));
  assert.deepStrictEqual(core.parsePath(p), { state: 'pending', id: a, name: 'Zoé & the elves', at: 1_800_000_000_000 });
  assert.strictEqual(core.parsePath(core.pathFor('approved', a, 'x')).state, 'approved');
  assert.strictEqual(core.parsePath('wall/index.json'), null);
  assert.strictEqual(core.parsePath('wall/a/../../x.jpg'), null);
  assert.strictEqual(core.parsePath('wall/a/notanid.eA.jpg'), null);
  assert.strictEqual(core.parsePath('other/' + a + '.eA.jpg'), null);
});

test('the limiter allows `limit` hits per window and recovers afterwards', () => {
  const l = core.makeLimiter({ limit: 2, windowMs: 1000 });
  assert.ok(l.take('a', 0)); assert.ok(l.take('a', 10));
  assert.ok(!l.peek('a', 20)); assert.ok(!l.take('a', 20));
  assert.ok(l.take('b', 20));
  assert.ok(l.take('a', 1005));
});

test('sameKey needs the exact key and a real one', () => {
  const key = 'k'.repeat(40);
  assert.ok(core.sameKey(key, key));
  assert.ok(!core.sameKey(key + 'x', key));
  assert.ok(!core.sameKey('', key));
  assert.ok(!core.sameKey(undefined, key));
  assert.ok(!core.sameKey('short', 'short'));                                                 // too short to be a key
});

test('an upload stays hidden until approved; reject and remove delete it', async () => {
  const store = tmpStore();
  const img = b64(fakeJpeg());
  const one = await service.submit(store, { image: img, name: 'First' }, 1000);
  const two = await service.submit(store, { image: img, name: '@second' }, 2000);
  const three = await service.submit(store, { image: img }, 3000);

  assert.deepStrictEqual((await service.readIndex(store)).frames, []);                         // nothing public yet
  let s = await service.adminState(store);
  assert.deepStrictEqual(s.pending.map((x) => x.name), [core.DEFAULT_NAME, '@second', 'First']); // newest first
  assert.strictEqual(s.approved.length, 0);

  let r = await service.moderate(store, 'approve', [one.id, two.id], 5000);
  assert.strictEqual(r.done, 2);
  assert.deepStrictEqual(r.state.pending.map((x) => x.id), [three.id]);
  let index = await service.readIndex(store);
  assert.deepStrictEqual(index.frames.map((f) => f.name), ['@second', 'First']);
  assert.strictEqual(index.count, 2);
  assert.ok(index.frames.every((f) => f.url && !('pathname' in f)));
  assert.ok((await store.read(core.pathFor('approved', one.id, 'First'))).length > 0);
  assert.strictEqual(await store.read(core.pathFor('pending', one.id, 'First')), null);       // moved, not copied

  r = await service.moderate(store, 'reject', [three.id]);
  assert.strictEqual(r.done, 1);
  assert.strictEqual(r.state.pending.length, 0);

  r = await service.moderate(store, 'remove', [one.id]);
  assert.strictEqual(r.done, 1);
  index = await service.readIndex(store);
  assert.deepStrictEqual(index.frames.map((f) => f.name), ['@second']);

  // approving something that is not pending changes nothing
  r = await service.moderate(store, 'approve', [one.id]);
  assert.strictEqual(r.done, 0);
  await assert.rejects(service.moderate(store, 'approve', []), core.WallError);
  await assert.rejects(service.moderate(store, 'approve', ['../../etc']), core.WallError);
  await assert.rejects(service.moderate(store, 'nuke', [two.id]), core.WallError);
});

test('rebuild republishes the index from what is really in the store', async () => {
  const store = tmpStore();
  const a = await service.submit(store, { image: b64(fakeJpeg()), name: 'Kept' }, 1000);
  await service.moderate(store, 'approve', [a.id]);
  await store.put(core.INDEX, Buffer.from('{broken'), {});
  assert.deepStrictEqual((await service.readIndex(store)).frames, []);                         // broken index → empty, not a crash
  await service.moderate(store, 'rebuild');
  assert.deepStrictEqual((await service.readIndex(store)).frames.map((f) => f.name), ['Kept']);
});

/* ---------- the endpoints, against a throw-away disk store ---------- */
function call(handler, { method = 'GET', url = '/api/wall', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const req = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]);
    Object.assign(req, { method, url, headers: Object.assign({ host: 'toy.test' }, headers), socket: { remoteAddress: '10.0.0.1' } });
    const out = { status: 0, headers: {}, body: null };
    const res = {
      set statusCode(v) { out.status = v; }, get statusCode() { return out.status; },
      setHeader(k, v) { out.headers[k.toLowerCase()] = v; },
      end(b) { out.raw = b; try { out.body = JSON.parse(b); } catch { /* not JSON */ } resolve(out); }
    };
    handler(req, res);
  });
}

test('endpoints: upload → moderate → public list, with the guards in place', async () => {
  process.env.WALL_DEV_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'toywall-http-'));
  delete process.env.BLOB_READ_WRITE_TOKEN; delete process.env.VERCEL;
  process.env.WALL_ADMIN_KEY = 'test-key-0123456789abcdef';
  const wall = require('../wall');
  const admin = require('../wall-admin');
  const origin = { origin: 'https://toy.test', 'content-type': 'application/json' };
  const key = { 'x-admin-key': process.env.WALL_ADMIN_KEY };
  const img = b64(fakeJpeg());

  let r = await call(wall);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.frames, []);
  assert.match(r.headers['cache-control'], /s-maxage=60/);

  // guards
  assert.strictEqual((await call(wall, { method: 'POST', body: { image: img } })).status, 403);                                   // no Origin
  assert.strictEqual((await call(wall, { method: 'POST', headers: { origin: 'https://evil.test' }, body: { image: img } })).status, 403);
  assert.strictEqual((await call(wall, { method: 'POST', headers: origin, body: '{nope' })).status, 400);
  assert.strictEqual((await call(wall, { method: 'POST', headers: origin, body: { image: b64(fakeJpeg(500, 500)) } })).status, 400);
  assert.strictEqual((await call(wall, { method: 'POST', headers: origin, body: { image: 'A'.repeat(200 * 1024) } })).status, 413);
  assert.strictEqual((await call(wall, { method: 'DELETE' })).status, 405);

  // three uploads per hour per address, and rejected attempts above did not use them up
  const ids = [];
  for (const name of ['One', 'Two', 'Three']) {
    r = await call(wall, { method: 'POST', headers: origin, body: { image: img, name } });
    assert.strictEqual(r.status, 201);
    ids.push(r.body.id);
  }
  r = await call(wall, { method: 'POST', headers: origin, body: { image: img, name: 'Four' } });
  assert.strictEqual(r.status, 429);
  r = await call(wall, { method: 'POST', headers: Object.assign({ 'x-real-ip': '10.0.0.2' }, origin), body: { image: img, name: 'Other visitor' } });
  assert.strictEqual(r.status, 201);

  // moderation needs the key
  assert.strictEqual((await call(admin, { url: '/api/wall-admin' })).status, 401);
  assert.strictEqual((await call(admin, { url: '/api/wall-admin', headers: { 'x-admin-key': 'wrong-key-0123456789abcdef' } })).status, 401);
  r = await call(admin, { url: '/api/wall-admin', headers: key });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.pending.length, 4);
  assert.strictEqual(r.body.approved.length, 0);
  assert.strictEqual(r.headers['cache-control'], 'no-store');

  r = await call(admin, { method: 'POST', url: '/api/wall-admin', headers: key, body: { action: 'approve', ids: [ids[0], ids[2]] } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.done, 2);
  assert.deepStrictEqual(r.body.approved.map((x) => x.name), ['Three', 'One']);
  r = await call(admin, { method: 'POST', url: '/api/wall-admin', headers: key, body: { action: 'reject', ids: [ids[1]] } });
  assert.strictEqual(r.body.pending.length, 1);
  assert.strictEqual((await call(admin, { method: 'POST', url: '/api/wall-admin', headers: key, body: { action: 'approve', ids: [] } })).status, 400);

  // the stored picture is served back (dev store only) and nothing else is reachable through that door
  const picture = await call(wall, { url: r.body.approved[0].url });
  assert.strictEqual(picture.status, 200);
  assert.strictEqual(picture.headers['content-type'], 'image/jpeg');
  assert.strictEqual((await call(wall, { url: '/api/wall?dev=' + encodeURIComponent('wall/index.json') })).status, 404);
  assert.strictEqual((await call(wall, { url: '/api/wall?dev=' + encodeURIComponent('wall/a/../../package.json') })).status, 404);

  // too many wrong keys from one address locks that address out for a while
  for (let i = 0; i < 8; i++) await call(admin, { url: '/api/wall-admin', headers: { 'x-real-ip': '10.9.9.9', 'x-admin-key': 'wrong-key-0123456789abcdef' } });
  assert.strictEqual((await call(admin, { url: '/api/wall-admin', headers: Object.assign({ 'x-real-ip': '10.9.9.9' }, key) })).status, 429);
});

test('without a key configured the admin endpoint is closed', async () => {
  const saved = process.env.WALL_ADMIN_KEY;
  delete process.env.WALL_ADMIN_KEY;
  const admin = require('../wall-admin');
  assert.strictEqual((await call(admin, { url: '/api/wall-admin', headers: { 'x-admin-key': '' } })).status, 503);
  process.env.WALL_ADMIN_KEY = saved;
});
