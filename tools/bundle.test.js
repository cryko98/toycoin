'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { isCurrent, SOURCES } = require('./bundle');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('js/bundle.js and index.html are in sync with the sources (run `npm run bundle`)', () => {
  assert.ok(isCurrent());
});

test('the page loads the hashed bundle and stylesheet, not the individual sources', () => {
  assert.match(html, /<script src="js\/bundle\.js\?v=[0-9a-f]{10}"><\/script>/);
  assert.match(html, /href="css\/style\.css\?v=[0-9a-f]{10}"/);
  for (const f of SOURCES) assert.ok(!html.includes(`src="${f}"`), `${f} should not be loaded separately`);
  assert.match(html, /<link rel="icon"[^>]*href="data:image\/png;base64,/);
});

test('every source and the bundle parse as JavaScript (a syntax error would stop the whole page script)', () => {
  const vm = require('vm');
  for (const f of [...SOURCES, 'js/bundle.js']) {
    assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }), `${f} has a syntax error`);
  }
});

test('every section has a direct link (toycoin.fun/wall → /#wall) and none points at a section that is gone', () => {
  const sections = [...html.matchAll(/<section[^>]*\sid="([a-z-]+)"/g)].map((m) => m[1]).filter((id) => id !== 'top');
  const redirects = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).redirects;
  assert.ok(sections.length >= 8);
  for (const id of sections) {
    assert.ok(redirects.some((r) => r.source === `/${id}` && r.destination === `/#${id}` && r.permanent === false), `no direct link for #${id}`);
    assert.ok(!fs.existsSync(path.join(root, id)) && !fs.existsSync(path.join(root, `${id}.html`)), `/${id} is also a file`);
  }
  for (const r of redirects) assert.ok(sections.includes(r.destination.replace('/#', '')), `${r.source} points nowhere`);
});
