'use strict';

const crypto = require('crypto');
const git = require('./git');

// Commits are analyzed in batches so one `git cat-file` call covers many
// commits' blobs, while the per-batch blob lists stay bounded in memory.
const COMMIT_BATCH = 100;

/**
 * Gravatar hash for an email: trimmed, lowercased, then MD5 (hex).
 * Returns '' when there is no email.
 */
function gravatarHash(email) {
  if (!email) return '';
  return crypto.createHash('md5').update(String(email).trim().toLowerCase()).digest('hex');
}

/** True if two arrays contain the same set of values (order-independent). */
function sameSet(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((x) => setB.has(x));
}

/** Sum a commit's blob line counts into per-extension totals. */
function totalsFor(blobs, extensions, blobLines) {
  const totals = {};
  for (const ext of extensions) totals[ext] = 0;
  for (const { sha, path } of blobs) {
    const ext = extensions.find((e) => path.endsWith(`.${e}`));
    if (!ext) continue;
    totals[ext] += blobLines.get(sha) || 0;
  }
  return totals;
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
 * If the configured extension set differs from the cached one, per-commit totals
 * are recomputed — but the blob line cache survives, so the re-analysis reads
 * only files it has never seen.
 *
 * @param onProgress optional (done, total) callback for newly analyzed commits.
 * @returns { dataset, cache, analyzedCount, totalCount }
 */
function analyze({ branch, dir, extensions, cwd, cache, onProgress }) {
  const commits = git.getCommits(branch, cwd);

  // Reuse cached commit totals only when the extension set matches; blob line
  // counts are keyed by content and stay valid regardless.
  const reusable = sameSet(cache.extensions, extensions) ? cache.data : {};
  const blobLines = new Map(Object.entries(cache.blobs || {}));

  const newData = { ...reusable };
  const commitOrder = commits.map((c) => c.hash);
  const toAnalyze = commits.filter((c) => !reusable[c.hash]);
  const dotExts = extensions.map((e) => `.${e}`);
  let done = 0;

  for (let i = 0; i < toAnalyze.length; i += COMMIT_BATCH) {
    const batch = toAnalyze.slice(i, i + COMMIT_BATCH);
    const blobsByCommit = batch.map((c) => git.listBlobs(c.hash, dir, dotExts, cwd));

    const unknown = [];
    const queued = new Set();
    for (const blobs of blobsByCommit) {
      for (const { sha } of blobs) {
        if (blobLines.has(sha) || queued.has(sha)) continue;
        queued.add(sha);
        unknown.push(sha);
      }
    }
    for (const [sha, lines] of git.batchBlobLineCounts(unknown, cwd)) {
      blobLines.set(sha, lines);
    }

    batch.forEach((commit, k) => {
      newData[commit.hash] = {
        hash: commit.hash,
        message: commit.message,
        date: commit.date,
        author: commit.author,
        email: commit.email,
        lines: totalsFor(blobsByCommit[k], extensions, blobLines),
      };
      done += 1;
      if (onProgress) onProgress(done, toAnalyze.length);
    });
  }

  // Commit metadata (author/email/date/message) always comes from the current
  // git log, while line counts come from the (possibly cached) analysis. This
  // lets older caches gain new metadata fields without a re-analysis.
  const dataset = commits.map((c) => ({
    hash: c.hash,
    shortHash: c.hash.slice(0, 7),
    message: c.message,
    date: c.date,
    author: c.author,
    email: c.email,
    gravatar: gravatarHash(c.email),
    lines: newData[c.hash].lines,
  }));

  return {
    dataset,
    cache: { extensions, commitOrder, data: newData, blobs: Object.fromEntries(blobLines) },
    analyzedCount: toAnalyze.length,
    totalCount: commits.length,
  };
}

module.exports = { analyze, sameSet, gravatarHash };
