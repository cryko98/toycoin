'use strict';
/*
 * Christmas wall — pure rules (no I/O), shared by api/wall.js, api/_lib/wall-admin.js and the tests.
 *
 * A picture lives in the store under a pathname that carries everything we know about it:
 *
 *   wall/a/<id>.<name>.jpg   on the wall — listed in wall/index.json, which is what the site reads
 *   wall/p/<id>.<name>.jpg   held back for review ("pending"), never listed publicly. Not used while
 *                            pictures go up straight away; kept so review-first can be switched back on
 *
 *   <id>   = <ms timestamp, base36>-<16 random hex>   (sortable by time, not guessable)
 *   <name> = base64url of the display name
 *
 * The state is the folder, so the index can always be rebuilt from a listing.
 */
const crypto = require('crypto');

const SIZE = 240;                 // stored pictures are exactly SIZE × SIZE JPEGs (made in the browser)
const MAX_BYTES = 60 * 1024;
const MIN_BYTES = 300;
const NAME_MAX = 24;
const DEFAULT_NAME = 'Toy holder';
const PENDING = 'wall/p/';
const APPROVED = 'wall/a/';
const INDEX = 'wall/index.json';

class WallError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

/* ---------- display name ---------- */
function cleanName(raw) {
  let s = typeof raw === 'string' ? raw.normalize('NFKC') : '';
  s = s.replace(/[^\p{L}\p{N} _.\-@$'’&!]/gu, ' ').replace(/\s+/g, ' ').trim();
  s = [...s].slice(0, NAME_MAX).join('').trim();
  if (!/[\p{L}\p{N}]/u.test(s)) return DEFAULT_NAME;
  return s;
}
// "@handle" (a valid X username) gets a link on the wall
function xHandle(name) {
  const m = /^@([A-Za-z0-9_]{1,15})$/.exec(name || '');
  return m ? m[1] : null;
}

/* ---------- JPEG ---------- */
// Reads the frame size from the JPEG headers; throws unless it is a complete baseline/progressive JPEG.
function jpegSize(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) throw new WallError('not_jpeg', 'Not a JPEG image.');
  if (buf[buf.length - 2] !== 0xFF || buf[buf.length - 1] !== 0xD9) throw new WallError('not_jpeg', 'Incomplete JPEG image.');
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xFF) throw new WallError('not_jpeg', 'Broken JPEG image.');
    const m = buf[i + 1];
    if (m === 0xFF) { i++; continue; }                       // fill byte
    if (m === 0xD8 || (m >= 0xD0 && m <= 0xD7) || m === 0x01) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) throw new WallError('not_jpeg', 'Broken JPEG image.');
    if (m === 0xC0 || m === 0xC1 || m === 0xC2) {
      if (len < 8) throw new WallError('not_jpeg', 'Broken JPEG image.');
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    if (m === 0xDA) break;                                    // image data starts: no frame header seen
    i += 2 + len;
  }
  throw new WallError('not_jpeg', 'Unsupported JPEG image.');
}

/* ---------- upload ---------- */
// body = { image: "data:image/jpeg;base64,…" | base64, name?: string, website?: string (honeypot) }
function validateUpload(body) {
  if (!body || typeof body !== 'object') throw new WallError('bad_request', 'Bad request.');
  if (body.website) throw new WallError('bad_request', 'Bad request.');
  let b64 = typeof body.image === 'string' ? body.image : '';
  const m = /^data:image\/jpeg;base64,/.exec(b64);
  if (m) b64 = b64.slice(m[0].length);
  if (!b64 || b64.length > Math.ceil(MAX_BYTES / 3) * 4 + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    throw new WallError('bad_image', 'The picture could not be read.');
  }
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < MIN_BYTES || buf.length > MAX_BYTES) throw new WallError('bad_image', 'The picture has the wrong size.');
  const { width, height } = jpegSize(buf);
  if (width !== SIZE || height !== SIZE) throw new WallError('bad_image', 'The picture has the wrong dimensions.');
  return { buf, name: cleanName(body.name) };
}

/* ---------- ids & pathnames ---------- */
const ID_RE = /^[0-9a-z]{8,11}-[0-9a-f]{16}$/;
function makeId(now = Date.now(), rand = crypto.randomBytes(8)) {
  return now.toString(36).padStart(9, '0') + '-' + Buffer.from(rand).toString('hex');
}
const idTime = (id) => parseInt(id.split('-')[0], 36);
const enc = (name) => Buffer.from(name, 'utf8').toString('base64url');
const pathFor = (state, id, name) => (state === 'approved' ? APPROVED : PENDING) + id + '.' + enc(name) + '.jpg';

function parsePath(pathname) {
  const state = pathname.startsWith(APPROVED) ? 'approved' : pathname.startsWith(PENDING) ? 'pending' : null;
  if (!state) return null;
  const m = /^([^./]+)\.([A-Za-z0-9_-]+)\.jpg$/.exec(pathname.slice(state === 'approved' ? APPROVED.length : PENDING.length));
  if (!m || !ID_RE.test(m[1])) return null;
  let name;
  try { name = cleanName(Buffer.from(m[2], 'base64url').toString('utf8')); } catch { return null; }
  return { state, id: m[1], name, at: idTime(m[1]) };
}

// store listing ([{ pathname, url }]) → { pending, approved }, newest first
function splitListing(blobs) {
  const out = { pending: [], approved: [] };
  for (const b of blobs || []) {
    const p = parsePath(b.pathname);
    if (p) out[p.state].push({ id: p.id, name: p.name, at: p.at, url: b.url, pathname: b.pathname });
  }
  const newest = (a, b) => b.at - a.at || (a.id < b.id ? 1 : -1);
  out.pending.sort(newest); out.approved.sort(newest);
  return out;
}

// what the site gets: no pathnames, newest first
function publicIndex(approved, now = Date.now()) {
  return {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    count: approved.length,
    frames: approved.map(({ id, name, at, url }) => ({ id, name, at, url }))
  };
}

/* ---------- small in-memory limiter (per instance; a second line of defence, not the only one) ---------- */
function makeLimiter({ limit, windowMs, maxKeys = 5000 }) {
  const hits = new Map();
  return {
    take(key, now = Date.now()) {
      const fresh = (hits.get(key) || []).filter((t) => now - t < windowMs);
      if (fresh.length >= limit) { hits.set(key, fresh); return false; }
      fresh.push(now); hits.set(key, fresh);
      if (hits.size > maxKeys) for (const [k, v] of hits) { if (!v.some((t) => now - t < windowMs)) hits.delete(k); if (hits.size <= maxKeys) break; }
      return true;
    },
    peek(key, now = Date.now()) { return (hits.get(key) || []).filter((t) => now - t < windowMs).length < limit; }
  };
}

function sameKey(given, expected) {
  if (typeof given !== 'string' || !given || typeof expected !== 'string' || expected.length < 16) return false;
  const h = (s) => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(h(given), h(expected));
}

module.exports = {
  SIZE, MAX_BYTES, NAME_MAX, DEFAULT_NAME, PENDING, APPROVED, INDEX, ID_RE,
  WallError, cleanName, xHandle, jpegSize, validateUpload, makeId, idTime, pathFor, parsePath,
  splitListing, publicIndex, makeLimiter, sameKey
};
