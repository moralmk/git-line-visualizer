'use strict';

const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');

const server = require('../lib/server.js');

const META = { branch: 'main', dir: 'src', extensions: ['js'], commits: 1 };

function startTest(port) {
  return server.start({ port, meta: META, getDataset: () => [{ hash: 'abc' }], open: false });
}

async function get(url) {
  const res = await fetch(url);
  return { status: res.status, type: res.headers.get('content-type'), body: await res.text() };
}

test('serves the dataset, the page, and a local echarts bundle', async (t) => {
  const { server: s, url } = await startTest(0);
  t.after(() => s.close());
  const base = `http://localhost:${s.address().port}`;
  assert.ok(url.startsWith('http://localhost:'));

  const data = await get(`${base}/data`);
  assert.strictEqual(data.status, 200);
  assert.deepStrictEqual(JSON.parse(data.body), { meta: META, data: [{ hash: 'abc' }] });

  const page = await get(`${base}/`);
  assert.strictEqual(page.status, 200);
  assert.match(page.type, /text\/html/);
  assert.match(page.body, /vendor\/echarts\.min\.js/);

  const echarts = await get(`${base}/vendor/echarts.min.js`);
  assert.strictEqual(echarts.status, 200);
  assert.match(echarts.type, /javascript/);
  assert.ok(echarts.body.length > 100000);
});

test('refuses to escape the public directory', async (t) => {
  const { server: s } = await startTest(0);
  t.after(() => s.close());
  // fetch() would normalize the traversal away, so the request line is sent raw.
  const status = await rawGet(s.address().port, '/../package.json');
  assert.strictEqual(status, 403);
});

/** Send an unnormalized request line and return the response status. */
function rawGet(port, target) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, 'localhost', () => {
      socket.write(`GET ${target} HTTP/1.0\r\nHost: localhost\r\n\r\n`);
    });
    let out = '';
    socket.on('data', (chunk) => {
      out += chunk;
    });
    socket.on('end', () => resolve(Number(out.split(' ')[1])));
    socket.on('error', reject);
  });
}

test('rejects with a readable message when the port is taken', async (t) => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, resolve));
  t.after(() => blocker.close());

  await assert.rejects(startTest(blocker.address().port), /already in use/);
});
