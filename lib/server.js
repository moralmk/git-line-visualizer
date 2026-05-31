'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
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

/**
 * Start an http server that serves the chart UI and exposes the dataset.
 * `getDataset` returns the array consumed by /data (called lazily per request).
 */
function start({ port, getDataset, meta }) {
  const server = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];

    if (url === '/data') {
      res.writeHead(200, { 'Content-Type': MIME['.json'] });
      res.end(JSON.stringify({ meta, data: getDataset() }));
      return;
    }

    // Static files from public/ (only index.html exists today, but serve generally).
    const rel = url === '/' ? 'index.html' : url.replace(/^\/+/, '');
    const filePath = path.join(PUBLIC_DIR, rel);

    // Prevent path traversal outside public/.
    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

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
  });

  return new Promise((resolve) => {
    server.listen(port, () => {
      const url = `http://localhost:${port}`;
      console.log(`Server running: ${url}`);
      openBrowser(url);
      resolve({ server, url });
    });
  });
}

module.exports = { start, openBrowser };
