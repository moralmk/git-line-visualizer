'use strict';

const { execFileSync } = require('child_process');

// Unit separator — a safe field delimiter that won't appear in commit metadata.
const FIELD_SEP = '\x1f';

const MAX_BUFFER = 1024 * 1024 * 256; // 256MB — a batch of blobs can be large.

// Cap on the bytes requested from a single `git cat-file --batch` call, so a
// directory full of huge files can't blow past maxBuffer.
const BATCH_BYTE_BUDGET = 1024 * 1024 * 64;

/**
 * Run a git command and return stdout as utf8, or as a Buffer when `raw` is set.
 * Uses execFileSync (no shell) so commit messages / paths can't inject.
 * `input` feeds stdin, always as bytes so it survives a raw call.
 */
function git(args, cwd, opts = {}) {
  return execFileSync('git', args, {
    cwd,
    encoding: opts.raw ? undefined : 'utf8',
    input: opts.input === undefined ? undefined : Buffer.from(opts.input),
    // Capture stderr rather than letting git's own messages leak to the
    // console — failures here are expected and handled by the callers.
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: MAX_BUFFER,
  });
}

/** True if the given cwd is inside a git work tree. */
function isRepo(cwd) {
  try {
    git(['rev-parse', '--is-inside-work-tree'], cwd);
    return true;
  } catch {
    return false;
  }
}

/** True if the branch / ref exists. */
function branchExists(branch, cwd) {
  try {
    git(['rev-parse', '--verify', '--quiet', branch], cwd);
    return true;
  } catch {
    return false;
  }
}

/**
 * Best guess at the branch a user means when they don't name one:
 * the remote's default branch, then a local main/master, then whatever is
 * checked out. Returns null in a repo with no commits at all.
 */
function detectDefaultBranch(cwd) {
  try {
    const ref = git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], cwd).trim();
    if (ref) return ref;
  } catch {
    /* no origin, or origin/HEAD was never set */
  }
  for (const name of ['main', 'master']) {
    if (branchExists(name, cwd)) return name;
  }
  try {
    const head = git(['symbolic-ref', '--short', 'HEAD'], cwd).trim();
    if (head && branchExists(head, cwd)) return head;
  } catch {
    /* detached HEAD */
  }
  return branchExists('HEAD', cwd) ? 'HEAD' : null;
}

/**
 * Ordered commit list for a branch, oldest -> newest.
 * Returns: [{ hash, author, email, date, message }, ...]
 */
function getCommits(branch, cwd) {
  const fmt = ['%H', '%an', '%ae', '%aI', '%s'].join(FIELD_SEP);
  const out = git(['log', branch, '--reverse', `--pretty=format:${fmt}`], cwd);
  if (!out.trim()) return [];
  return out.split('\n').map((line) => {
    const [hash, author, email, date, ...rest] = line.split(FIELD_SEP);
    // Rejoin defensively in case the message somehow contains the separator.
    return { hash, author, email, date, message: rest.join(FIELD_SEP) };
  });
}

/**
 * List blobs under `dir` matching the given extensions at a commit.
 * `extensions` are dot-prefixed (e.g. ['.js', '.scss']).
 * Returns: [{ sha, path }, ...]
 * `git ls-tree -r` output: "<mode> blob <sha>\t<path>"
 */
function listBlobs(hash, dir, extensions, cwd) {
  let out;
  try {
    out = git(['ls-tree', '-r', hash, '--', dir], cwd);
  } catch {
    return []; // dir may not exist at this commit
  }
  if (!out.trim()) return [];

  const result = [];
  for (const line of out.split('\n')) {
    if (!line) continue;
    const tabIdx = line.indexOf('\t');
    if (tabIdx === -1) continue;
    const meta = line.slice(0, tabIdx).split(/\s+/); // [mode, type, sha]
    const path = line.slice(tabIdx + 1);
    if (meta[1] !== 'blob') continue;
    if (extensions.some((ext) => path.endsWith(ext))) {
      result.push({ sha: meta[2], path });
    }
  }
  return result;
}

/**
 * Byte size of each blob, via a single `git cat-file --batch-check` call.
 * Returns a Map of sha -> size; unknown or non-blob objects are omitted.
 */
function batchBlobSizes(shas, cwd) {
  const sizes = new Map();
  if (!shas.length) return sizes;

  const out = git(['cat-file', '--batch-check'], cwd, { input: `${shas.join('\n')}\n` });
  for (const line of out.split('\n')) {
    if (!line) continue;
    const [sha, type, size] = line.split(' ');
    if (type !== 'blob') continue; // "<sha> missing" lands here too
    sizes.set(sha, Number(size));
  }
  return sizes;
}

/**
 * Newline counts for many blobs, using `git cat-file --batch` so the whole set
 * is read by one git process instead of one per blob.
 *
 * Requests are chunked to stay within BATCH_BYTE_BUDGET, using sizes from a
 * prior --batch-check pass. Returns a Map of sha -> line count; blobs git
 * cannot resolve are omitted.
 */
function batchBlobLineCounts(shas, cwd) {
  const counts = new Map();
  if (!shas.length) return counts;

  const sizes = batchBlobSizes(shas, cwd);
  const known = shas.filter((sha) => sizes.has(sha));

  let chunk = [];
  let chunkBytes = 0;
  const flush = () => {
    if (!chunk.length) return;
    readBatch(chunk, cwd, counts);
    chunk = [];
    chunkBytes = 0;
  };

  for (const sha of known) {
    const size = sizes.get(sha);
    if (chunk.length && chunkBytes + size > BATCH_BYTE_BUDGET) flush();
    chunk.push(sha);
    chunkBytes += size;
  }
  flush();

  return counts;
}

/**
 * Read one chunk of blobs and record their line counts.
 * `git cat-file --batch` writes "<sha> blob <size>\n<contents>\n" per request,
 * so the stream is walked by the declared sizes rather than by parsing content.
 */
function readBatch(shas, cwd, counts) {
  const buf = git(['cat-file', '--batch'], cwd, {
    input: `${shas.join('\n')}\n`,
    raw: true,
  });

  let pos = 0;
  while (pos < buf.length) {
    const nl = buf.indexOf(0x0a, pos);
    if (nl === -1) break;
    const header = buf.toString('utf8', pos, nl);
    pos = nl + 1;

    const [sha, type, size] = header.split(' ');
    if (type !== 'blob') break; // a "missing" line has no payload to skip past
    const end = pos + Number(size);
    counts.set(sha, countNewlines(buf, pos, end));
    pos = end + 1; // git appends a newline after each object's contents
  }
}

/**
 * Line count of a buffer slice: newlines, plus one for a final unterminated
 * line. Matches "a\nb" -> 2, "a\nb\n" -> 2, "" -> 0.
 */
function countNewlines(buf, start, end) {
  let lines = 0;
  for (let i = start; i < end; i += 1) {
    if (buf[i] === 0x0a) lines += 1;
  }
  if (end > start && buf[end - 1] !== 0x0a) lines += 1;
  return lines;
}

module.exports = {
  isRepo,
  branchExists,
  detectDefaultBranch,
  getCommits,
  listBlobs,
  batchBlobSizes,
  batchBlobLineCounts,
};
