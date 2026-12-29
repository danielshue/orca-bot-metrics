// Runs of cloud coding agents, whose transcripts are not on this machine: each project's
// `<repo>/.git/factory/cloud/usage.jsonl` (spec/bot-cloud-usage). They are shown apart from the local bots' runs:
// they are not in the totals, in summary.json or in the weekly budget.
import * as fs from 'node:fs'
import * as path from 'node:path'
import { dayOf, type DayModel } from './collect'

export type CloudRun = {
  provider: string
  session: string
  project: string
  issue: number // 0 when unknown
  pr: number // 0 when unknown
  start: number
  end: number
  /** Null when the provider does not report tokens: never shown as 0. */
  rows: DayModel[] | null
}

const count = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.round(x) : 0)
const text = (x: unknown, max: number): string => (typeof x === 'string' ? x.slice(0, max) : '')
const time = (x: unknown): number => (typeof x === 'string' ? Date.parse(x) || 0 : 0)

function rowsOf(v: unknown): DayModel[] | null {
  if (!Array.isArray(v)) return null
  const rows = new Map<string, DayModel>()
  for (const r of v.slice(0, 2000)) {
    const at = time(r?.at)
    const model = text(r?.model, 80)
    if (!at || !model) continue
    const day = dayOf(at)
    let row = rows.get(day + '|' + model)
    if (!row) rows.set(day + '|' + model, (row = { day, model, inp: 0, cw: 0, cr: 0, out: 0, calls: 0 }))
    for (const k of ['inp', 'cw', 'cr', 'out', 'calls'] as const) row[k] += count(r[k])
  }
  return rows.size ? [...rows.values()] : null
}

/** One file's runs: the latest line (by updated_at) of each provider and session. */
export function parseCloud(content: string, project: string): CloudRun[] {
  const latest = new Map<string, { at: number; run: CloudRun }>()
  for (const line of content.split('\n')) {
    let d: any
    try {
      d = JSON.parse(line)
    } catch {
      continue
    }
    if (d?.schema !== 'cloud-usage/1') continue
    const provider = text(d.provider, 20)
    const session = text(d.session, 120)
    if (!provider || !session) continue
    const at = time(d.updated_at)
    const key = provider + '|' + session
    if ((latest.get(key)?.at ?? -1) > at) continue
    const start = time(d.started_at) || at
    latest.set(key, {
      at,
      run: { provider, session, project, issue: count(d.issue), pr: count(d.pr), start, end: time(d.ended_at) || at || start, rows: rowsOf(d.rows) }
    })
  }
  return [...latest.values()].map((x) => x.run)
}

export function readCloud(projects: Iterable<[string, string]>): CloudRun[] {
  const out: CloudRun[] = []
  for (const [name, repo] of projects) {
    try {
      out.push(...parseCloud(fs.readFileSync(path.join(repo, '.git', 'factory', 'cloud', 'usage.jsonl'), 'utf8'), name))
    } catch {
      /* no cloud runs recorded */
    }
  }
  return out
}
