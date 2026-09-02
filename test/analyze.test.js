'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const git = require('../lib/git.js');
const analyzer = require('../lib/analyzer.js');
const cacheStore = require('../lib/cache.js');

function run(args, cwd) {
  execFileSync('git', args, { cwd, stdio: 'pipe' });
}

/** A throwaway repo with an initial branch name and deterministic identity. */
function newRepo(branch = 'main') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitline-repo-'));
  run(['init', '-b', branch], dir);
  run(['config', 'user.name', 'Test User'], dir);
  run(['config', 'user.email', 'test@example.com'], dir);
  return dir;
}

function commit(dir, files, message) {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  run(['add', '-A'], dir);
  run(['commit', '-m', message], dir);
}

function analyze(dir, extensions, cache) {
  return analyzer.analyze({
    branch: 'main',
    dir: 'src',
    extensions,
    cwd: dir,
    cache: cache || cacheStore.emptyCache(),
  });
}

test('counts lines per extension across history', () => {
  const dir = newRepo();
  commit(dir, { 'src/a.js': 'one\ntwo\n' }, 'first');
  commit(dir, { 'src/b.js': 'x\n', 'src/c.scss': 'a\nb\nc\n' }, 'second');

  const { dataset, totalCount } = analyze(dir, ['js', 'scss']);
  assert.strictEqual(totalCount, 2);
  assert.deepStrictEqual(dataset[0].lines, { js: 2, scss: 0 });
  assert.deepStrictEqual(dataset[1].lines, { js: 3, scss: 3 });
});

test('a file with no trailing newline still counts its last line', () => {
  const dir = newRepo();
  commit(dir, { 'src/a.js': 'one\ntwo' }, 'no trailing newline');
  assert.strictEqual(analyze(dir, ['js']).dataset[0].lines.js, 2);
});

test('an empty file counts zero lines', () => {
  const dir = newRepo();
  commit(dir, { 'src/a.js': '', 'src/b.js': 'x\n' }, 'empty file');
  assert.strictEqual(analyze(dir, ['js']).dataset[0].lines.js, 1);
});

test('files outside the analyzed dir and other extensions are ignored', () => {
  const dir = newRepo();
  commit(dir, { 'src/a.js': 'x\n', 'other/b.js': 'y\ny\n', 'src/c.md': 'z\n' }, 'scoped');
  assert.deepStrictEqual(analyze(dir, ['js']).dataset[0].lines, { js: 1 });
});

test('a commit before the dir exists reports zeros', () => {
  const dir = newRepo();
  commit(dir, { 'README.md': 'hi\n' }, 'no src yet');
  commit(dir, { 'src/a.js': 'x\n' }, 'add src');

  const { dataset } = analyze(dir, ['js']);
  assert.deepStrictEqual(dataset[0].lines, { js: 0 });
  assert.deepStrictEqual(dataset[1].lines, { js: 1 });
});

test('re-running against the saved cache analyzes nothing new', () => {
  const dir = newRepo();
  commit(dir, { 'src/a.js': 'x\n' }, 'first');
  commit(dir, { 'src/a.js': 'x\ny\n' }, 'second');

  const first = analyze(dir, ['js']);
  assert.strictEqual(first.analyzedCount, 2);

  const second = analyze(dir, ['js'], first.cache);
  assert.strictEqual(second.analyzedCount, 0);
  assert.deepStrictEqual(second.dataset, first.dataset);

  commit(dir, { 'src/a.js': 'x\ny\nz\n' }, 'third');
  const third = analyze(dir, ['js'], second.cache);
  assert.strictEqual(third.analyzedCount, 1);
  assert.strictEqual(third.dataset[2].lines.js, 3);
});

test('changing the extension set recomputes totals but keeps the blob cache', () => {
  const dir = newRepo();
  commit(dir, { 'src/a.js': 'x\ny\n', 'src/b.scss': 'p\n' }, 'first');

  const jsOnly = analyze(dir, ['js']);
  assert.deepStrictEqual(jsOnly.dataset[0].lines, { js: 2 });

  const both = analyze(dir, ['js', 'scss'], jsOnly.cache);
  assert.strictEqual(both.analyzedCount, 1); // totals are per-extension, so recomputed
  assert.deepStrictEqual(both.dataset[0].lines, { js: 2, scss: 1 });
  // The js blob was read during the first run and carried over, not re-read.
  assert.ok(Object.keys(jsOnly.cache.blobs).every((sha) => sha in both.cache.blobs));
});

test('commit metadata reaches the dataset', () => {
  const dir = newRepo();
  commit(dir, { 'src/a.js': 'x\n' }, 'a message');

  const [d] = analyze(dir, ['js']).dataset;
  assert.strictEqual(d.message, 'a message');
  assert.strictEqual(d.author, 'Test User');
  assert.strictEqual(d.email, 'test@example.com');
  assert.strictEqual(d.shortHash, d.hash.slice(0, 7));
  assert.match(d.gravatar, /^[0-9a-f]{32}$/);
  assert.ok(!Number.isNaN(Date.parse(d.date)));
});

test('detectDefaultBranch prefers main, then master, then the checked-out branch', () => {
  const onMain = newRepo('main');
  commit(onMain, { 'src/a.js': 'x\n' }, 'first');
  assert.strictEqual(git.detectDefaultBranch(onMain), 'main');

  const onMaster = newRepo('master');
  commit(onMaster, { 'src/a.js': 'x\n' }, 'first');
  assert.strictEqual(git.detectDefaultBranch(onMaster), 'master');

  const onDevelop = newRepo('develop');
  commit(onDevelop, { 'src/a.js': 'x\n' }, 'first');
  assert.strictEqual(git.detectDefaultBranch(onDevelop), 'develop');
});

test('detectDefaultBranch returns null in a repo with no commits', () => {
  assert.strictEqual(git.detectDefaultBranch(newRepo()), null);
});

test('batchBlobLineCounts skips objects git cannot resolve', () => {
  const dir = newRepo();
  commit(dir, { 'src/a.js': 'x\ny\n' }, 'first');
  const [blob] = git.listBlobs('main', 'src', ['.js'], dir);

  const counts = git.batchBlobLineCounts([blob.sha, '0'.repeat(40)], dir);
  assert.strictEqual(counts.get(blob.sha), 2);
  assert.strictEqual(counts.size, 1);
});
