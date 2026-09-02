// Color palette assigned to extensions in order.
const PALETTE = [
  '#f7c948',
  '#56b6c2',
  '#c678dd',
  '#98c379',
  '#e06c75',
  '#61afef',
  '#d19a66',
  '#56cc8a',
];

const THEME_STORAGE_KEY = 'glv-theme';
const BANDS_STORAGE_KEY = 'glv-bands';
const initialTheme = localStorage.getItem(THEME_STORAGE_KEY) || 'dark';
document.documentElement.setAttribute('data-theme', initialTheme);
let bandsEnabled = localStorage.getItem(BANDS_STORAGE_KEY) !== 'off';

let chart = echarts.init(document.getElementById('chart'), initialTheme === 'dark' ? 'dark' : null);
let dataset = [];
let extensions = [];
let selectedIndex = -1;

function selectCommit(idx) {
  if (idx < 0 || idx >= dataset.length) return;
  selectedIndex = idx;
  const prev = idx > 0 ? dataset[idx - 1] : null;
  renderDetail(dataset[idx], prev);
  chart.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: idx });
}

function themeVars() {
  const cs = getComputedStyle(document.documentElement);
  return {
    text: cs.getPropertyValue('--text').trim(),
    muted: cs.getPropertyValue('--muted').trim(),
    border: cs.getPropertyValue('--border').trim(),
    split: cs.getPropertyValue('--split').trim(),
    bandA: cs.getPropertyValue('--band-a').trim(),
    bandB: cs.getPropertyValue('--band-b').trim(),
  };
}

function getMonthBands(ds) {
  if (!ds.length) return [];
  const bands = [];
  let startIdx = 0;
  let current = (ds[0].date || '').slice(0, 7);
  for (let i = 1; i < ds.length; i++) {
    const m = (ds[i].date || '').slice(0, 7);
    if (m !== current) {
      bands.push({ start: startIdx, end: i - 1, month: current });
      startIdx = i;
      current = m;
    }
  }
  bands.push({ start: startIdx, end: ds.length - 1, month: current });
  return bands;
}

function colorFor(i) {
  return PALETTE[i % PALETTE.length];
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c],
  );
}

function fmtDelta(n) {
  if (n === 0) return '±0';
  const sign = n > 0 ? '+' : '−';
  return `${sign}${Math.abs(n).toLocaleString()}`;
}

function deltaClass(n) {
  if (n > 0) return 'up';
  if (n < 0) return 'down';
  return 'zero';
}

function renderDetail(d, prev) {
  const detail = document.getElementById('detail');
  if (!d) {
    detail.innerHTML = '<p class="empty">Click a commit point on the chart to see its details.</p>';
    return;
  }
  const date = new Date(d.date);
  const dateStr = isNaN(date) ? d.date : date.toLocaleString();
  const counts = extensions
    .map((ext, i) => {
      const n = (d.lines && d.lines[ext]) || 0;
      let deltaHtml = '';
      if (prev) {
        const p = (prev.lines && prev.lines[ext]) || 0;
        const dt = n - p;
        deltaHtml = `<span class="delta ${deltaClass(dt)}">${fmtDelta(dt)}</span>`;
      }
      return `<div class="c" style="color:${colorFor(i)}">${n.toLocaleString()}<span class="lbl">${ext.toUpperCase()}</span>${deltaHtml}</div>`;
    })
    .join('');
  detail.innerHTML = `
        <div class="field">
          <div class="label">Commit hash</div>
          <div class="value mono hash">
            <span>${d.hash.slice(0, 6)}</span>
            <button type="button" class="copy-btn" data-hash="${d.hash}" title="Copy full hash" aria-label="Copy full hash">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
              </svg>
            </button>
          </div>
        </div>
        <div class="field">
          <div class="label">Message</div>
          <div class="value">${escapeHtml(d.message)}</div>
        </div>
        <div class="field">
          <div class="label">Author</div>
          <div class="value author">
            ${avatarHtml(d, 32)}
            <div>
              <div>${escapeHtml(d.author)}</div>
              <div class="email">${escapeHtml(d.email || '')}</div>
            </div>
          </div>
        </div>
        <div class="field">
          <div class="label">Date</div>
          <div class="value">${dateStr}</div>
        </div>
        <div class="field">
          <div class="label">Line count</div>
          <div class="counts">${counts}</div>
        </div>`;
}

function shortDate(iso) {
  return iso ? String(iso).slice(0, 10) : '';
}

// Gravatar is a network call, so the avatar is layered over locally rendered
// initials: offline the image simply drops out and the initials remain.
function initials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function avatarHtml(d, size) {
  const url = `https://www.gravatar.com/avatar/${d.gravatar || ''}?d=identicon&s=${size * 2}`;
  return `<span class="avatar" style="--avatar-size:${size}px" data-initials="${escapeHtml(initials(d.author))}"><img src="${url}" alt="" onerror="this.remove()" /></span>`;
}

function buildOption() {
  const t = themeVars();
  const x = dataset.map((d) => shortDate(d.date));
  const series = extensions.map((ext, i) => ({
    name: ext.toUpperCase(),
    type: 'line',
    data: dataset.map((d) => (d.lines && d.lines[ext]) || 0),
    showSymbol: true,
    symbolSize: 6,
    smooth: false,
    lineStyle: { color: colorFor(i) },
    itemStyle: { color: colorFor(i) },
  }));

  const bands = bandsEnabled ? getMonthBands(dataset) : [];
  if (bands.length) {
    series.push({
      name: '__month_bands__',
      type: 'line',
      data: [],
      silent: true,
      tooltip: { show: false },
      markArea: {
        silent: true,
        itemStyle: { borderWidth: 0 },
        data: bands.map((b, j) => [
          {
            xAxis: b.start,
            itemStyle: { color: j % 2 === 0 ? t.bandA : t.bandB },
          },
          { xAxis: b.end },
        ]),
      },
    });
  }

  return {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      formatter: (params) => {
        const idx = params[0].dataIndex;
        const d = dataset[idx];
        const date = new Date(d.date);
        const dateStr = isNaN(date) ? d.date : date.toLocaleDateString();
        const rows = extensions
          .map((ext, i) => {
            const n = (d.lines && d.lines[ext]) || 0;
            return `<span class="dot" style="background:${colorFor(i)}"></span>${ext.toUpperCase()}: <b>${n.toLocaleString()}</b>`;
          })
          .join('<br/>');
        return `
              <div style="font-family:monospace">${d.shortHash}</div>
              <div style="max-width:260px;white-space:normal;margin:4px 0">${escapeHtml(d.message)}</div>
              <div style="color:var(--muted);font-size:11px;display:flex;align-items:center;gap:6px">
                ${avatarHtml(d, 16)}
                ${escapeHtml(d.author)} · ${dateStr}
              </div>
              <div style="margin-top:4px">${rows}</div>`;
      },
    },
    legend: {
      data: extensions.map((e) => e.toUpperCase()),
      top: 8,
      textStyle: { color: t.text },
    },
    grid: { left: 60, right: 30, top: 50, bottom: 80 },
    xAxis: {
      type: 'category',
      data: x,
      axisLabel: { color: t.muted, hideOverlap: true },
      axisLine: { lineStyle: { color: t.border } },
    },
    yAxis: {
      type: 'value',
      name: 'lines',
      nameTextStyle: { color: t.muted },
      axisLabel: { color: t.muted },
      splitLine: { lineStyle: { color: t.split } },
    },
    dataZoom: [
      { type: 'inside', start: 0, end: 100 },
      { type: 'slider', start: 0, end: 100, bottom: 20, height: 22 },
    ],
    series,
  };
}

function handleChartClick(e) {
  if (!dataset.length) return;
  const point = [e.offsetX, e.offsetY];
  if (!chart.containPixel('grid', point)) return;
  const xVal = chart.convertFromPixel({ seriesIndex: 0 }, point)[0];
  if (xVal == null || Number.isNaN(xVal)) return;
  const idx = Math.max(0, Math.min(dataset.length - 1, Math.round(xVal)));
  selectCommit(idx);
}
chart.getZr().on('click', handleChartClick);

window.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
  if (!dataset.length) return;
  e.preventDefault();
  const base = selectedIndex < 0 ? dataset.length : selectedIndex;
  const next = e.key === 'ArrowLeft' ? base - 1 : base + 1;
  if (next < 0 || next >= dataset.length) return;
  selectCommit(next);
});

function setTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem(THEME_STORAGE_KEY, t);
  chart.dispose();
  chart = echarts.init(document.getElementById('chart'), t === 'dark' ? 'dark' : null);
  chart.getZr().on('click', handleChartClick);
  if (dataset.length) chart.setOption(buildOption());
}

document.getElementById('theme-toggle').addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme');
  setTheme(current === 'dark' ? 'light' : 'dark');
});

const bandsBtn = document.getElementById('bands-toggle');
bandsBtn.setAttribute('aria-pressed', String(bandsEnabled));
bandsBtn.addEventListener('click', () => {
  bandsEnabled = !bandsEnabled;
  localStorage.setItem(BANDS_STORAGE_KEY, bandsEnabled ? 'on' : 'off');
  bandsBtn.setAttribute('aria-pressed', String(bandsEnabled));
  if (dataset.length) chart.setOption(buildOption(), { replaceMerge: ['series'] });
});

document.getElementById('detail').addEventListener('click', (e) => {
  const btn = e.target.closest('.copy-btn');
  if (!btn) return;
  const hash = btn.dataset.hash;
  navigator.clipboard.writeText(hash).then(() => {
    btn.classList.add('copied');
    setTimeout(() => btn.classList.remove('copied'), 1200);
  });
});
window.addEventListener('resize', () => chart.resize());

fetch('/data')
  .then((r) => r.json())
  .then((payload) => {
    dataset = payload.data || [];
    const m = payload.meta || {};
    extensions = m.extensions || [];
    document.getElementById('meta').textContent =
      `branch: ${m.branch}  ·  dir: ${m.dir}/  ·  ext: ${extensions.join(', ')}  ·  commits: ${m.commits}`;
    chart.setOption(buildOption());
    if (dataset.length) selectCommit(dataset.length - 1);
  })
  .catch((err) => {
    document.getElementById('detail').innerHTML =
      `<p class="empty">Failed to load data: ${escapeHtml(err.message)}</p>`;
  });
