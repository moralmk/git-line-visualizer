# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.3.0] - 2026-09-03

### Added

- Blob line counts are persisted in the cache, so changing the extension set or
  switching branches only reads files never seen before.
- Test suite (`npm test`, via `node --test`) covering config resolution, the
  cache, the analyzer against real throwaway repositories, and the http server.
- CI workflow running the tests, a Prettier format check, and `npm pack` on
  Node 20, 22, and 24.

### Changed

- The branch to analyze is now detected from the repository when `--branch` is
  omitted — the remote's default branch, else a local `main` or `master`, else
  the checked-out branch — instead of defaulting to `master`.
- Commits are analyzed in batches through a single `git cat-file --batch` call
  per batch instead of one `git show` process per file, which is dramatically
  faster on repositories with many files or many commits.
- ECharts is now a package dependency (6.x, up from the CDN's 5.x, which
  carried an unpatched XSS advisory) served from the local http server rather
  than loaded from a CDN, so the chart renders without internet access. The
  package therefore no longer advertises zero dependencies.
- Minimum supported Node.js version is 20; 16 and 18 have both reached
  end of life.
- The cache file carries a version, so caches written by earlier releases are
  discarded and rebuilt on the first run. It is also written compactly rather
  than pretty-printed.

### Fixed

- A port that is already in use (or requires privileges) now prints a readable
  message instead of an unhandled `EADDRINUSE` stack trace.
- Author avatars fall back to locally rendered initials when Gravatar cannot be
  reached, instead of showing a broken image.
- git's own error output no longer leaks to the console for failures the tool
  handles itself, such as a repository with no `origin/HEAD`.
- `package-lock.json` was left at 1.1.0 during the 1.2.0 release; it is back in
  sync with `package.json`.

## [1.2.0] - 2026-06-09

### Added

- Month background shading in the chart, with a header toggle. Commits are
  grouped by calendar month and rendered as alternating background bands via an
  ECharts `markArea` on a dedicated, legend-excluded series, so toggling
  extensions in the legend never hides the bands. Band colors follow the active
  dark or light theme, and the toggle state is persisted to `localStorage`.

## [1.1.0] - 2026-06-03

### Added

- Dark/light theme toggle in the header. The selection is persisted to
  `localStorage` and the ECharts instance is re-initialized on toggle so axes,
  legend, and tooltip colors track the active theme.
- Copy button next to the commit hash in the detail panel. The hash is
  truncated to its first six characters and a clipboard icon copies the full
  hash on click, with brief visual confirmation.
- Keyboard navigation between commits using the left and right arrow keys.
  Clicking anywhere inside the chart area selects the commit nearest the click,
  so arrow-key navigation continues from that point even when the click misses
  a data point.
- Per-extension line count delta vs. the previous commit, rendered under each
  count in the detail panel (positive in green, negative in red, zero in
  muted gray). The delta is omitted for the first commit, where no baseline
  exists.

## [1.0.0] - 2026-06-01

### Added

- Initial release.
