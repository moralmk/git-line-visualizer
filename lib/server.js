'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// ECharts is served from the installed package rather than a CDN, so the chart
// renders on machines with no internet access.
const ECHARTS_ROUTE = '/vendor/echarts.min.js';
const ECHARTS_FILE = require.resolve('echarts/dist/echarts.min.js');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

/** Open a URL in the default browser, branching per OS. */
function openBrowser(url) {
  const platform = process.platform;
  let cmd;
  let args;
  if (platform === 'darwin') {
    cmd = 'open';
    args = [url];
  } else if (platform === 'win32') {
    cmd = 'cmd';
    args = ['/c', 'start', '', url];
  } else {
    cmd = 'xdg-open';
    args = [url];
  }
  execFile(cmd, args, (err) => {
    if (err) {
      console.log(`Could not open the browser automatically. Open it manually: ${url}`);
    }
  });
}

function sendFile(res, filePath) {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

/**
 * Start an http server that serves the chart UI and exposes the dataset.
 * `getDataset` returns the array consumed by /data (called lazily per request).
 * Rejects with a readable message when the port is taken or restricted.
 */
function start({ port, getDataset, meta, open = true }) {
  const server = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];

    if (url === '/data') {
      res.writeHead(200, { 'Content-Type': MIME['.json'] });
      res.end(JSON.stringify({ meta, data: getDataset() }));
      return;
    }

    if (url === ECHARTS_ROUTE) {
      sendFile(res, ECHARTS_FILE);
      return;
    }

    const rel = url === '/' ? 'index.html' : url.replace(/^\/+/, '');
    const filePath = path.join(PUBLIC_DIR, rel);

    // Prevent path traversal outside public/.
    if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    sendFile(res, filePath);
  });

  return new Promise((resolve, reject) => {
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        reject(new Error(`port ${port} is already in use — try another one with --port`));
      } else if (err.code === 'EACCES') {
        reject(new Error(`port ${port} requires elevated privileges — try a port above 1023`));
      } else {
        reject(err);
      }
    });
    server.listen(port, () => {
      const url = `http://localhost:${port}`;
      console.log(`Server running: ${url}`);
      if (open) openBrowser(url);
      resolve({ server, url });
    });
  });
}

module.exports = { start, openBrowser };
