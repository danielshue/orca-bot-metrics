// The Bot Metrics panel as a small read-only web page outside Orca. See web/README.md.
// It serves panel/index.html and answers the panel's requests with the plugin's own worker (src/worker.ts),
// run against a stand-in for Orca's API that can read but not change anything of the plugin's.
import * as fs from 'node:fs'
import * as http from 'node:http'
import { register } from 'node:module'
import * as net from 'node:net'
import * as os from 'node:os'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

/** The requests that only read. Everything else (budget, notes, artifacts, opening apps) is refused. */
export const READS = new Set(['metrics.get', 'session.get', 'canvas.get', 'board.get'])

const PRIVATE = [
  ['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10], // 100.64/10: VPNs such as Tailscale
  ['::1', 128], ['fc00::', 7]
]

const family = (ip) => (net.isIP(ip) === 6 ? 'ipv6' : 'ipv4')

/** `address` or `address/prefix`, only when all of it lies in a private range. */
export function privateRange(entry) {
  const [ip, bits, ...rest] = String(entry).split('/')
  const v = net.isIP(ip)
  const prefix = bits === undefined ? (v === 6 ? 128 : 32) : /^\d+$/.test(bits) ? Number(bits) : NaN
  if (!v || rest.length || !(prefix <= (v === 6 ? 128 : 32))) throw new Error(`Not an address or CIDR range: ${entry}`)
  const inside = PRIVATE.some(([base, min]) => {
    if (family(base) !== family(ip) || prefix < min) return false
    const list = new net.BlockList()
    list.addSubnet(base, min, family(base))
    return list.check(ip, family(ip))
  })
  if (!inside) throw new Error(`Not a private address range: ${entry}`)
  return [ip, prefix, family(ip)]
}

/** Who may connect: this machine, plus each `--allow` entry. */
export function allowList(entries) {
  const list = new net.BlockList()
  for (const e of ['127.0.0.0/8', '::1', ...entries]) list.addSubnet(...privateRange(e))
  return (address) => {
    const ip = String(address ?? '').replace(/^::ffff:(?=\d+\.)/i, '').split('%')[0]
    return net.isIP(ip) !== 0 && list.check(ip, family(ip))
  }
}

const SHIM = `<style>
  /* Read-only: no controls that would change something, and no Artifacts view. */
  .bud-form, .note-form, [data-act="budoff"], [data-act="unmark"], [data-act="factory"], [data-v="files"] { display: none !important; }
</style>
<script>
window.orca = { plugin: { request: async (name, input) => {
  const r = await fetch('/api/' + encodeURIComponent(name), { method: 'POST', headers: { 'content-type': 'application/json', 'x-bot-metrics': '1' }, body: JSON.stringify(input || {}) })
  const body = await r.json()
  if (!r.ok) throw new Error(body.error)
  return body.output
} } }
</script>
`

export function page(panel) {
  if (!panel.includes('</head>')) throw new Error('panel/index.html has no </head> to put the shim before')
  return panel.replace('</head>', () => SHIM + '</head>')
}

const HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff'
}

/** A name the page may be asked for by (`--name`): a DNS name only, no port or path. */
export function hostName(name) {
  const out = String(name).toLowerCase()
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(out)) throw new Error(`Not a host name: ${name}`)
  return out
}

/** The HTTP server. `hosts`: the names the page may be asked for by (guards against DNS rebinding). */
export function createServer({ handlers, html, allowed, hosts }) {
  const send = (res, status, type, body) => res.writeHead(status, { ...HEADERS, 'content-type': type }).end(body)
  const json = (res, status, body) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(body))

  const server = http.createServer(async (req, res) => {
    try {
      let host = ''
      try {
        host = new URL(`http://${req.headers.host}`).hostname.replace(/^\[|\]$/g, '')
      } catch {
        /* refused below */
      }
      if (!hosts.has(host)) return json(res, 421, { error: 'Unknown host name' })
      if (req.method === 'GET' && req.url === '/') return send(res, 200, 'text/html; charset=utf-8', html())
      if (req.method !== 'POST' || !req.url.startsWith('/api/')) return json(res, 404, { error: 'Not found' })
      // A header another site's page cannot set without a preflight, which is never answered.
      if (req.headers['x-bot-metrics'] !== '1') return json(res, 403, { error: 'Not from this page' })
      const name = req.url.slice('/api/'.length)
      const handler = READS.has(name) ? handlers.get(name) : undefined
      if (!handler) return json(res, 403, { error: 'Not available in the web view, which only reads' })
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 10_000) return json(res, 413, { error: 'Request too large' })
      }
      let input
      try {
        input = JSON.parse(text || '{}')
      } catch {
        return json(res, 400, { error: 'Not JSON' })
      }
      if (!input || typeof input !== 'object') return json(res, 400, { error: 'Not an object' })
      json(res, 200, { output: await handler(input) })
    } catch (e) {
      console.error(e)
      if (!res.headersSent) json(res, 500, { error: 'Could not read the data; see the server log' })
    }
  })
  // A device that is not allowed gets nothing: the connection is dropped before any request is read.
  server.prependListener('connection', (socket) => {
    if (!allowed(socket.remoteAddress)) socket.destroy()
  })
  return server
}

/** Starts the plugin's worker and returns its request handlers. The plugin's own storage is read, never written. */
export async function loadWorker(storageFile) {
  register(new URL('./resolve.mjs', import.meta.url))
  const { default: activate } = await import('../src/worker.ts')
  const handlers = new Map()
  activate({
    log: (m) => console.log(m),
    commands: { register: () => {} },
    panels: { handle: (name, fn) => handlers.set(name, fn) },
    host: { call: async () => {} }, // no status bar and no notifications outside Orca
    storage: {
      get: async (key) => {
        try {
          return JSON.parse(fs.readFileSync(storageFile, 'utf8'))[key]
        } catch {
          return undefined // no budget or notes saved yet
        }
      },
      set: async () => {}
    }
  })
  return handlers
}

/** This server's own cache folder. Never the plugin's: the collector writes and deletes files in it. */
export function stateDir(dir, home = os.homedir()) {
  const out = path.resolve(dir || path.join(home, '.local', 'state', 'bot-metrics-web'))
  const real = (p) => {
    try {
      return fs.realpathSync(p)
    } catch {
      return p
    }
  }
  const plugin = real(path.join(home, '.orca'))
  if (real(out) === plugin || real(out).startsWith(plugin + path.sep)) throw new Error('The web view must not keep its cache under ~/.orca, where the plugin keeps its data')
  return out
}

async function main() {
  const { values } = parseArgs({
    options: {
      host: { type: 'string', default: '127.0.0.1' },
      port: { type: 'string', default: '4319' },
      allow: { type: 'string', multiple: true, default: [] },
      name: { type: 'string', multiple: true, default: [] },
      state: { type: 'string' },
      storage: { type: 'string' }
    }
  })
  if (!process.features.typescript) throw new Error('Needs Node 22.18 or newer')
  const { host } = values
  privateRange(host) // one private address: no host names, 0.0.0.0 or public addresses
  const loopback = allowList([])(host)
  if (!loopback && !values.allow.length) throw new Error('Listening beyond this machine needs --allow <address or CIDR> for each device that may connect')
  const port = Number(values.port)
  const names = values.name.map(hostName)
  const allowed = allowList(values.allow)

  process.env.BOT_METRICS_STATE = stateDir(values.state)
  const storage = values.storage ?? path.join(os.homedir(), '.config', 'orca', 'plugins-data', 'ngoclinh93qt.bot-metrics', 'storage.json')
  const handlers = await loadWorker(storage)
  const panel = fileURLToPath(new URL('../panel/index.html', import.meta.url))

  const server = createServer({ handlers, allowed, html: () => page(fs.readFileSync(panel, 'utf8')), hosts: new Set([host, 'localhost', '127.0.0.1', ...names]) })
  server.listen(port, host, () => console.log(`Bot Metrics (read-only): http://${host.includes(':') ? `[${host}]` : host}:${port}/  Ctrl-C stops it.`))
  // The worker keeps timers of its own, so closing the server alone would not end the process.
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0))
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
