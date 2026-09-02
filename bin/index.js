#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const git = require('../lib/git');
const cacheStore = require('../lib/cache');
const analyzer = require('../lib/analyzer');
const server = require('../lib/server');

// `branch` has no static default — it is detected from the repository.
const DEFAULTS = { dir: 'src', port: 4711, ext: 'js,scss' };

/** Parse `--key value` and `--key=value` CLI flags. */
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        out[arg.slice(2)] = next;
        i += 1;
      } else {
        out[arg.slice(2)] = true;
      }
    }
  }
  return out;
}

/**
 * Normalize an extensions setting (comma-separated string or array) into a
 * clean list of lowercase, dot-free, de-duplicated extensions.
 */
function normalizeExtensions(value) {
  const raw = Array.isArray(value) ? value : String(value).split(',');
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const ext = String(item).trim().replace(/^\.+/, '').toLowerCase();
    if (ext && !seen.has(ext)) {
      seen.add(ext);
      out.push(ext);
    }
  }
  return out;
}

/** Merge defaults < package.json "gitline" < CLI args. */
function resolveConfig(cwd, argv) {
  let pkgCfg = {};
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
    if (pkg.gitline && typeof pkg.gitline === 'object') pkgCfg = pkg.gitline;
  } catch {
    /* no package.json in the target project — that's fine */
  }
  const cli = parseArgs(argv);
  const cfg = { ...DEFAULTS, ...pkgCfg, ...cli };
  cfg.port = Number(cfg.port) || DEFAULTS.port;
  cfg.extensions = normalizeExtensions(cfg.ext);
  return cfg;
}

function printHelp() {
  console.log(`
Git Line Count Visualizer

Usage:
  gitline [options]

Options:
  --dir <path>      Directory to analyze (default: src)
  --branch <name>   Branch to analyze (default: the repository's default branch)
  --ext <list>      Comma-separated file extensions (default: js,scss)
  --port <number>   Local server port (default: 4711)
  --help            Show this help

Settings can also be provided via the "gitline" field in the target
project's package.json. CLI arguments take precedence.
`);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    return;
  }

  const cwd = process.cwd();
  const cfg = resolveConfig(cwd, argv);

  // --- Preconditions ---
  if (!git.isRepo(cwd)) {
    console.error(`Error: the current directory is not a git repository (${cwd})`);
    process.exit(1);
  }
  if (cfg.branch) {
    if (!git.branchExists(cfg.branch, cwd)) {
      console.error(`Error: branch '${cfg.branch}' was not found.`);
      process.exit(1);
    }
  } else {
    cfg.branch = git.detectDefaultBranch(cwd);
    if (!cfg.branch) {
      console.error('Error: this repository has no commits to analyze.');
      process.exit(1);
    }
    console.log(`Branch not specified — using '${cfg.branch}'.`);
  }
  if (cfg.extensions.length === 0) {
    console.error('Error: no file extensions configured (see --ext).');
    process.exit(1);
  }

  console.log(`Analyzing: branch=${cfg.branch}, dir=${cfg.dir}/, ext=${cfg.extensions.join(', ')}`);

  // --- 1. Load cache ---
  const cache = cacheStore.load(cwd);
  if (cache.commitOrder.length) {
    console.log(`Cache loaded: ${cache.commitOrder.length} commits on record`);
  } else {
    console.log('No cache found — analyzing the full history.');
  }

  // --- 2~3. Analyze (incremental) ---
  const result = analyzer.analyze({
    branch: cfg.branch,
    dir: cfg.dir,
    extensions: cfg.extensions,
    cwd,
    cache,
    onProgress: (done, total) => {
      process.stdout.write(`\rAnalyzing... ${done}/${total}`);
    },
  });
  if (result.analyzedCount > 0) process.stdout.write('\n');

  console.log(
    `Done: ${result.analyzedCount} newly analyzed, ` +
      `${result.totalCount - result.analyzedCount} reused from cache ` +
      `(${result.totalCount} commits total)`,
  );

  if (result.totalCount === 0) {
    console.error('No commits to analyze.');
    process.exit(1);
  }

  // --- 4. Save cache ---
  cacheStore.save(cwd, result.cache);
  console.log(`Cache saved: ${cacheStore.CACHE_FILENAME}`);

  // --- 5~6. Serve + open browser ---
  await server.start({
    port: cfg.port,
    getDataset: () => result.dataset,
    meta: {
      branch: cfg.branch,
      dir: cfg.dir,
      extensions: cfg.extensions,
      commits: result.totalCount,
    },
  });

  console.log('\nPress Ctrl+C to stop.');
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`\nError: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { parseArgs, normalizeExtensions, resolveConfig };
