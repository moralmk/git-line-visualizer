'use strict';

const fs = require('fs');
const path = require('path');

const CACHE_FILENAME = '.gitline-cache.json';

// Bumped whenever the on-disk shape changes; older caches are discarded.
const CACHE_VERSION = 2;

function cachePath(cwd) {
  return path.join(cwd, CACHE_FILENAME);
}

function emptyCache() {
  return { version: CACHE_VERSION, extensions: [], commitOrder: [], data: {}, blobs: {} };
}

/**
 * Load the cache.
 * Returns { version, extensions, commitOrder, data, blobs } — an empty shape if
 * the file is missing, corrupt, or written by an older cache version.
 */
function load(cwd) {
  const file = cachePath(cwd);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed.version !== CACHE_VERSION) return emptyCache();
    return {
      version: CACHE_VERSION,
      extensions: Array.isArray(parsed.extensions) ? parsed.extensions : [],
      commitOrder: Array.isArray(parsed.commitOrder) ? parsed.commitOrder : [],
      data: parsed.data && typeof parsed.data === 'object' ? parsed.data : {},
      blobs: parsed.blobs && typeof parsed.blobs === 'object' ? parsed.blobs : {},
    };
  } catch {
    // Missing file or invalid JSON -> start fresh.
    return emptyCache();
  }
}

/**
 * Persist the cache. `blobs` (sha -> line count) is written compactly since it
 * is machine-only and by far the largest section.
 */
function save(cwd, cache) {
  const payload = {
    version: CACHE_VERSION,
    extensions: cache.extensions,
    commitOrder: cache.commitOrder,
    data: cache.data,
    blobs: cache.blobs,
  };
  fs.writeFileSync(cachePath(cwd), JSON.stringify(payload), 'utf8');
}

module.exports = { load, save, cachePath, emptyCache, CACHE_FILENAME, CACHE_VERSION };
