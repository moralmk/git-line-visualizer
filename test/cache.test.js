'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const cacheStore = require('../lib/cache.js');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gitline-cache-'));
}

test('load returns an empty cache when no file exists', () => {
  assert.deepStrictEqual(cacheStore.load(tmpdir()), cacheStore.emptyCache());
});

test('save then load round-trips every section', () => {
  const dir = tmpdir();
  const cache = {
    extensions: ['js'],
    commitOrder: ['aaa'],
    data: { aaa: { lines: { js: 10 } } },
    blobs: { deadbeef: 10 },
  };
  cacheStore.save(dir, cache);
  assert.deepStrictEqual(cacheStore.load(dir), { version: cacheStore.CACHE_VERSION, ...cache });
});

test('load discards a cache written by an older version', () => {
  const dir = tmpdir();
  fs.writeFileSync(
    cacheStore.cachePath(dir),
    JSON.stringify({ extensions: ['js'], commitOrder: ['aaa'], data: { aaa: {} } }),
  );
  assert.deepStrictEqual(cacheStore.load(dir), cacheStore.emptyCache());
});

test('load recovers from a corrupt cache file', () => {
  const dir = tmpdir();
  fs.writeFileSync(cacheStore.cachePath(dir), '{ not json');
  assert.deepStrictEqual(cacheStore.load(dir), cacheStore.emptyCache());
});
