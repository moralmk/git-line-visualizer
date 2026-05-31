'use strict';

const crypto = require('crypto');
const git = require('./git');

/**
 * Gravatar hash for an email: trimmed, lowercased, then MD5 (hex).
 * Returns '' when there is no email. Computed with the built-in crypto module
 * so the package keeps zero external dependencies.
 */
function gravatarHash(email) {
  if (!email) return '';
  return crypto.createHash('md5').update(String(email).trim().toLowerCase()).digest('hex');
}

/**
 * Count lines in a blob's text content.
 * A trailing newline does not add a phantom empty line.
 */
function countLines(content) {
  if (!content) return 0;
  const n = content.split('\n').length;
  return content.endsWith('\n') ? n - 1 : n;
}

/** True if two arrays contain the same set of values (order-independent). */
function sameSet(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((x) => setB.has(x));
}

/**
 * Aggregate per-extension line totals for a single commit.
 * `blobLineCache` maps blob SHA -> line count, shared across commits so
 * unchanged files (identical blob SHA) are only counted once per run.
 */
function analyzeCommit(commit, dir, extensions, cwd, blobLineCache) {
  const totals = {};
  for (const ext of extensions) totals[ext] = 0;

  const dotExts = extensions.map((e) => `.${e}`);
  const blobs = git.listBlobs(commit.hash, dir, dotExts, cwd);

  for (const { sha, path } of blobs) {
    const ext = extensions.find((e) => path.endsWith(`.${e}`));
    if (!ext) continue;

    let lines = blobLineCache.get(sha);
    if (lines === undefined) {
      lines = countLines(git.showBlob(sha, cwd));
      blobLineCache.set(sha, lines);
    }
    totals[ext] += lines;
  }

  return {
    hash: commit.hash,
    message: commit.message,
    date: commit.date,
    author: commit.author,
    email: commit.email,
    lines: totals,
  };
}

/**
 * Build the full ordered dataset for `branch`, reusing cached commit entries
 * where the hash is unchanged and analyzing only newly-seen commits.
 *
 * Incremental strategy: the current `git log` is the source of truth for order.
 * Any commit whose hash already exists in the cache is reused as-is; squash /
 * rebase / revert simply produce new hashes that fall through to analysis,
 * while dropped hashes are naturally excluded from the new commitOrder.
 *
 * The cached `data` map accumulates across branches: entries analyzed for other
 * branches are kept, so switching branches only analyzes commits not seen before.
 * Only `commitOrder` is scoped to the branch currently being viewed.
 *
 * If the configured extension set differs from the cached one, the cache is
 * invalidated (a full re-analysis) since the stored line totals no longer match.
 *
 * @param onProgress optional (done, total) callback for newly analyzed commits.
 * @returns { dataset, cache, analyzedCount, totalCount }
 */
function analyze({ branch, dir, extensions, cwd, cache, onProgress }) {
  const commits = git.getCommits(branch, cwd);
  const blobLineCache = new Map();

  // Reuse cached entries only when the extension set matches.
  const reusable = sameSet(cache.extensions, extensions) ? cache.data : {};

  // Start from the existing (extension-compatible) cache so commits analyzed for
  // other branches are preserved, then layer this branch's analysis on top.
  // Only commitOrder is scoped to the current branch.
  const newData = { ...reusable };
  const commitOrder = [];
  const toAnalyze = commits.filter((c) => !reusable[c.hash]);
  let done = 0;

  for (const commit of commits) {
    commitOrder.push(commit.hash);
    if (!reusable[commit.hash]) {
      newData[commit.hash] = analyzeCommit(commit, dir, extensions, cwd, blobLineCache);
      done += 1;
      if (onProgress) onProgress(done, toAnalyze.length);
    }
  }

  // Commit metadata (author/email/date/message) always comes from the current
  // git log, while line counts come from the (possibly cached) analysis. This
  // lets older caches gain new metadata fields without a re-analysis.
  const commitByHash = new Map(commits.map((c) => [c.hash, c]));
  const dataset = commitOrder.map((hash) => {
    const c = commitByHash.get(hash);
    return {
      hash,
      shortHash: hash.slice(0, 7),
      message: c.message,
      date: c.date,
      author: c.author,
      email: c.email,
      gravatar: gravatarHash(c.email),
      lines: newData[hash].lines,
    };
  });

  return {
    dataset,
    cache: { extensions, commitOrder, data: newData },
    analyzedCount: toAnalyze.length,
    totalCount: commits.length,
  };
}

module.exports = { analyze, countLines };
