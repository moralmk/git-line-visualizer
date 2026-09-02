'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { parseArgs, normalizeExtensions, resolveConfig } = require('../bin/index.js');

test('parseArgs reads both --key value and --key=value', () => {
  assert.deepStrictEqual(parseArgs(['--dir', 'app', '--ext=ts,tsx', '--port', '5050']), {
    dir: 'app',
    ext: 'ts,tsx',
    port: '5050',
  });
});

test('parseArgs treats a flag with no value as true', () => {
  assert.deepStrictEqual(parseArgs(['--help']), { help: true });
  assert.deepStrictEqual(parseArgs(['--help', '--dir', 'app']), { help: true, dir: 'app' });
});

test('parseArgs ignores positional arguments', () => {
  assert.deepStrictEqual(parseArgs(['analyze', '--dir', 'app']), { dir: 'app' });
});

test('normalizeExtensions lowercases, strips dots, and de-duplicates', () => {
  assert.deepStrictEqual(normalizeExtensions('.JS, scss ,js,'), ['js', 'scss']);
  assert.deepStrictEqual(normalizeExtensions(['.ts', 'TS', 'tsx']), ['ts', 'tsx']);
  assert.deepStrictEqual(normalizeExtensions(''), []);
});

test('resolveConfig layers defaults < package.json < CLI', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitline-cfg-'));
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ gitline: { dir: 'lib', ext: 'ts', port: 1234 } }),
  );

  const fromPkg = resolveConfig(dir, []);
  assert.strictEqual(fromPkg.dir, 'lib');
  assert.strictEqual(fromPkg.port, 1234);
  assert.deepStrictEqual(fromPkg.extensions, ['ts']);

  const fromCli = resolveConfig(dir, ['--dir', 'app', '--port', '9999']);
  assert.strictEqual(fromCli.dir, 'app');
  assert.strictEqual(fromCli.port, 9999);
  assert.deepStrictEqual(fromCli.extensions, ['ts']);
});

test('resolveConfig leaves branch unset so it can be detected', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitline-cfg-'));
  assert.strictEqual(resolveConfig(dir, []).branch, undefined);
  assert.strictEqual(resolveConfig(dir, ['--branch', 'develop']).branch, 'develop');
});

test('resolveConfig falls back to the default port for a non-numeric value', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitline-cfg-'));
  assert.strictEqual(resolveConfig(dir, ['--port', 'abc']).port, 4711);
});
