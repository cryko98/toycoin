'use strict';
/* Christmas wall — request helpers shared by api/wall.js and api/_lib/wall-admin.js. */
const { WallError } = require('./wall-core');

function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!('Cache-Control' in headers)) res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}

// JSON body, whether the platform already parsed it (Vercel) or not (local dev server); capped in size
async function readJson(req, maxBytes) {
  let pre;
  try { pre = req.body; } catch { throw new WallError('bad_request', 'Bad request.'); }
  if (pre !== undefined && pre !== null) {
    if (Buffer.isBuffer(pre)) pre = pre.toString('utf8');
    if (typeof pre === 'string') {
      if (pre.length > maxBytes) throw new WallError('too_large', 'The upload is too large.', 413);
      try { return JSON.parse(pre); } catch { throw new WallError('bad_request', 'Bad request.'); }
    }
    return pre;
  }
  if (+req.headers['content-length'] > maxBytes) throw new WallError('too_large', 'The upload is too large.', 413);
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > maxBytes) throw new WallError('too_large', 'The upload is too large.', 413);
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new WallError('bad_request', 'Bad request.'); }
}

const clientIp = (req) => String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || 'unknown');

// a browser form post from another site carries that site's Origin — refuse it
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try { return new URL(origin).host === String(req.headers['x-forwarded-host'] || req.headers.host || ''); } catch { return false; }
}

module.exports = { send, readJson, clientIp, sameOrigin };
