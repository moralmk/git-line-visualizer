'use strict';

const fs = require('fs');
const path = require('path');

const CACHE_FILENAME = '.gitline-cache.json';

function cachePath(cwd) {
  return path.join(cwd, CACHE_FILENAME);
}

/**
 * Load the cache.
 * Returns { extensions: string[], commitOrder: string[], data: Object } —
 * an empty shape if the file is missing or corrupt.
 */
function load(cwd) {
  const file = cachePath(cwd);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      extensions: Array.isArray(parsed.extensions) ? parsed.extensions : [],
      commitOrder: Array.isArray(parsed.commitOrder) ? parsed.commitOrder : [],
      data: parsed.data && typeof parsed.data === 'object' ? parsed.data : {},
    };
  } catch {
    // Missing file or invalid JSON -> start fresh.
    return { extensions: [], commitOrder: [], data: {} };
  }
}

/** Persist the cache as pretty JSON. */
function save(cwd, cache) {
  const file = cachePath(cwd);
  const payload = {
    extensions: cache.extensions,
    commitOrder: cache.commitOrder,
    data: cache.data,
  };
  fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
}

module.exports = { load, save, cachePath, CACHE_FILENAME };
