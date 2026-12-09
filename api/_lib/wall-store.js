'use strict';
/*
 * Christmas wall — storage. Two drivers behind one small interface:
 *
 *   blob   Vercel Blob (public store). Used whenever the project has a Blob store connected
 *          (BLOB_READ_WRITE_TOKEN, set by Vercel when the store is linked).
 *   disk   a local folder (.wall-dev/), for `npm run dev` and the tests. Never used on Vercel.
 *
 * Interface: put(pathname, buffer, { contentType, maxAge }) → { url, pathname }
 *            copy(fromPathname, toPathname)                 → { url, pathname }
 *            del(pathnames[])
 *            list(prefix)                                   → [{ pathname, url }]
 *            read(pathname)                                 → Buffer | null   (through the public URL)
 *
 * Free-plan budget (Vercel Hobby, per month): 1 GB, 2,000 "advanced" operations (put / copy / list),
 * 10,000 "simple" ones (uncached reads), 10 GB transfer; deletes are free. So: one put per upload,
 * and the public page never lists — it reads wall/index.json, which the CDN caches.
 */
const fs = require('fs');
const path = require('path');

const MONTH = 30 * 24 * 3600;

function blobDriver(env) {
  const sdk = require('@vercel/blob');
  const token = env.BLOB_READ_WRITE_TOKEN;
  const opts = (extra) => Object.assign({ access: 'public', token }, extra);
  // public base URL of the store: explicit, or derived from the token (vercel_blob_rw_<storeId>_<secret>)
  const storeId = (/^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(token || '') || [])[1];
  const base = (env.WALL_BLOB_BASE || (storeId ? `https://${storeId.toLowerCase()}.public.blob.vercel-storage.com` : '')).replace(/\/+$/, '');
  return {
    kind: 'blob',
    async put(pathname, buf, { contentType, maxAge = MONTH, overwrite = false } = {}) {
      const r = await sdk.put(pathname, buf, opts({ contentType, cacheControlMaxAge: maxAge, addRandomSuffix: false, allowOverwrite: overwrite }));
      return { url: r.url, pathname: r.pathname };
    },
    async copy(from, to) {
      const r = await sdk.copy(from, to, opts({ contentType: 'image/jpeg', cacheControlMaxAge: MONTH, addRandomSuffix: false }));
      return { url: r.url, pathname: r.pathname };
    },
    async del(pathnames) { if (pathnames.length) await sdk.del(pathnames, { token }); },
    async list(prefix) {
      const out = [];
      let cursor;
      do {
        const r = await sdk.list(opts({ prefix, limit: 1000, cursor }));
        for (const b of r.blobs) out.push({ pathname: b.pathname, url: b.url });
        cursor = r.hasMore ? r.cursor : undefined;
      } while (cursor);
      return out;
    },
    async read(pathname) {
      if (!base) throw new Error('store base URL unknown (set WALL_BLOB_BASE)');
      const r = await fetch(base + '/' + pathname, { signal: AbortSignal.timeout(8000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('store read failed: HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    }
  };
}

function diskDriver(dir) {
  const file = (p) => {
    const f = path.join(dir, p);
    if (!f.startsWith(dir + path.sep) || p.includes('..')) throw new Error('bad pathname');
    return f;
  };
  const url = (p) => '/api/wall?dev=' + encodeURIComponent(p);
  const walk = (d) => !fs.existsSync(d) ? [] : fs.readdirSync(d, { withFileTypes: true })
    .flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  return {
    kind: 'disk',
    async put(pathname, buf) { const f = file(pathname); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); return { url: url(pathname), pathname }; },
    async copy(from, to) { const t = file(to); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.copyFileSync(file(from), t); return { url: url(to), pathname: to }; },
    async del(pathnames) { for (const p of pathnames) fs.rmSync(file(p), { force: true }); },
    async list(prefix) {
      return walk(dir).map((f) => path.relative(dir, f).split(path.sep).join('/')).filter((p) => p.startsWith(prefix)).sort()
        .map((p) => ({ pathname: p, url: url(p) }));
    },
    async read(pathname) { try { return fs.readFileSync(file(pathname)); } catch { return null; } }
  };
}

let cached = null;
function getStore(env = process.env) {
  if (cached) return cached;
  if (env.BLOB_READ_WRITE_TOKEN) cached = blobDriver(env);
  else if (env.VERCEL) cached = null;                               // on Vercel without a store: feature is off
  else cached = diskDriver(path.resolve(env.WALL_DEV_DIR || path.join(__dirname, '..', '..', '.wall-dev')));
  return cached;
}

module.exports = { getStore, diskDriver, blobDriver };
