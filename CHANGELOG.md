# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
