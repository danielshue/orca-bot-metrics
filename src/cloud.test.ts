// Cloud runs: read from a project's usage.jsonl, listed apart, and kept out of summary.json.
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import { parseCloud, readCloud } from './cloud'
import { build, summaryFile } from './summary'

const now = Date.parse('2026-12-28T12:00:00')
const iso = (ms: number) => new Date(ms).toISOString()
const line = (o: object) => JSON.stringify({ schema: 'cloud-usage/1', provider: 'claude', session: 's1', started_at: iso(now - 7_200_000), updated_at: iso(now - 3_600_000), ...o })
const row = (out: number) => ({ at: iso(now - 3_600_000), model: 'claude-opus-5-6', inp: 2, cw: 100, cr: 1000, out, calls: 1 })
const file = [
  line({ pr: 7, rows: [row(5)], updated_at: iso(now - 5_000_000) }),
  line({ pr: 7, issue: 3, rows: [row(50)] }),
  line({ pr: 7, rows: [row(1)], updated_at: iso(now - 6_000_000) }), // older, written later: ignored
  line({ provider: 'codex', session: 's2', issue: 4, rows: null }),
  'not json',
  JSON.stringify({ schema: 'cloud-usage/2', provider: 'claude', session: 's3' })
].join('\n')
const input = { sessions: [], runs: {}, days: 7, now, markers: [], scan: null, scanning: false }

test('the latest line per session wins, and no tokens stays null', () => {
  const runs = parseCloud(file, 'demo')
  assert.equal(runs.length, 2)
  assert.equal(runs[0].rows![0].out, 50)
  assert.equal(runs[0].issue, 3)
  assert.equal(runs[1].rows, null)
})

test('cloud runs are listed apart and cost their PR, never the totals or summary.json', () => {
  const out = build({ ...input, cloud: parseCloud(file, 'demo') })
  assert.equal(out.cloud.tokens, 1152)
  assert.equal(out.cloud.unreported, 1)
  assert.deepEqual(out.cloud.runs.map((r) => r.total).sort(), [1152, null])
  assert.equal(out.totals.total, 0)
  assert.deepEqual(out.byStation, {})
  assert.deepEqual(summaryFile(out), summaryFile(build(input)))
  assert.equal(build({ ...input, cloud: parseCloud(file, 'demo'), filter: { bot: 'Gilfoyle' } }).cloud.runs.length, 0)
})

test('a project without the file has no cloud runs', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-metrics-cloud-'))
  try {
    assert.deepEqual(readCloud([['demo', repo]]), [])
    fs.mkdirSync(path.join(repo, '.git', 'factory', 'cloud'), { recursive: true })
    fs.writeFileSync(path.join(repo, '.git', 'factory', 'cloud', 'usage.jsonl'), file)
    assert.equal(readCloud([['demo', repo]]).length, 2)
  } finally {
    fs.rmSync(repo, { recursive: true, force: true })
  }
})
