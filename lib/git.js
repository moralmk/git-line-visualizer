'use strict';

const { execFileSync } = require('child_process');

// Unit separator — a safe field delimiter that won't appear in commit metadata.
const FIELD_SEP = '\x1f';

/**
 * Run a git command and return stdout as a string.
 * Uses execFileSync (no shell) so commit messages / paths can't inject.
 */
function git(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 64, // 64MB — logs and blobs can be large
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

/** Raw content of a blob (by blob SHA or <commit>:<path>). */
function showBlob(ref, cwd) {
  try {
    return git(['show', ref], cwd);
  } catch {
    return ''; // missing file -> treat as empty
  }
}

module.exports = {
  isRepo,
  branchExists,
  getCommits,
  listBlobs,
  showBlob,
};
