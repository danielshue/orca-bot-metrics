// Run with: node --test web/server.test.mjs
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { allowList, createServer, hostName, page, privateRange, stateDir } from './server.mjs'

test('only private addresses can be listened on or allowed', () => {
  for (const ok of ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.1.0/24', '100.64.0.7', 'fd00::1', '::1']) privateRange(ok)
  for (const bad of ['0.0.0.0', '::', '8.8.8.8', '172.32.0.1', '192.168.0.0/8', '0.0.0.0/0', 'example.test', '10.0.0.1/x', '10.0.0.1/33']) assert.throws(() => privateRange(bad), undefined, bad)
})

test('the allow list is this machine plus what was named', () => {
  const allowed = allowList(['192.168.1.20'])
  for (const ip of ['127.0.0.1', '::1', '192.168.1.20', '::ffff:192.168.1.20']) assert.ok(allowed(ip), ip)
  for (const ip of ['192.168.1.21', '8.8.8.8', '', undefined]) assert.ok(!allowed(ip), String(ip))
})

test('the cache is never kept where the plugin keeps its data', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bmw-'))
  assert.equal(stateDir(undefined, home), path.join(home, '.local', 'state', 'bot-metrics-web'))
  assert.throws(() => stateDir(path.join(home, '.orca', 'state', 'bot-metrics'), home))
  fs.rmSync(home, { recursive: true })
})

test('extra host names are plain DNS names', () => {
  assert.equal(hostName('Metrics.Example.test'), 'metrics.example.test')
  for (const bad of ['', 'a b', 'name:4319', 'http://name', '*.example.test', '-a']) assert.throws(() => hostName(bad), undefined, bad)
})

async function serve(allowed, handlers, run) {
  const server = createServer({ handlers, allowed, html: () => page('<head></head>ok'), hosts: new Set(['127.0.0.1', 'metrics.example.test']) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const ask = (url, { method = 'GET', headers = {}, body } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: server.address().port, path: url, method, headers, agent: false }, (res) => {
        let text = ''
        res.on('data', (c) => (text += c)).on('end', () => resolve({ status: res.statusCode, text }))
      })
      req.on('error', reject).end(body)
    })
  try {
    await run(ask)
  } finally {
    server.close()
  }
}

test('serves the page and the reading requests, and refuses the rest', async () => {
  let wrote = false
  const handlers = new Map([['metrics.get', async (i) => ({ days: i.days })], ['budget.set', async () => (wrote = true)]])
  const post = { method: 'POST', headers: { 'x-bot-metrics': '1' }, body: '{"days":7}' }
  await serve(allowList([]), handlers, async (ask) => {
    assert.match((await ask('/')).text, /window\.orca/)
    assert.deepEqual(JSON.parse((await ask('/api/metrics.get', post)).text), { output: { days: 7 } })
    assert.equal((await ask('/api/budget.set', post)).status, 403)
    assert.equal((await ask('/api/metrics.get', { ...post, headers: {} })).status, 403)
    assert.equal((await ask('/', { headers: { host: 'elsewhere.test' } })).status, 421)
    assert.equal((await ask('/', { headers: { host: 'Metrics.Example.test:4319' } })).status, 200)
    assert.equal((await ask('/../package.json')).status, 404)
  })
  assert.equal(wrote, false)
})

test('a device that is not allowed gets nothing', async () => {
  await serve(() => false, new Map(), async (ask) => {
    await assert.rejects(ask('/'))
  })
})
