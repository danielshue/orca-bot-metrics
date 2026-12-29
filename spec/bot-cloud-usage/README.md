# Cloud usage, version 1

Token use of cloud coding agents, whose transcripts are not on the machine Bot Metrics reads. Any tool may write it.

## The file

- Path: `<git common dir>/factory/cloud/usage.jsonl` of the project the agents work on.
- UTF-8 JSON Lines, appended. The latest line (by `updated_at`) of each `provider` and `session` wins, so a writer
  sends running totals, not increments.

## A line

```json
{"schema":"cloud-usage/1","provider":"claude","session":"cse_01","issue":12,"pr":34,"started_at":"2026-12-28T22:00:00Z","ended_at":"2026-12-28T23:00:00Z","updated_at":"2026-12-28T23:00:00Z","rows":[{"at":"2026-12-28T22:00:00Z","model":"claude-opus-5-6","inp":2,"cw":28602,"cr":58691,"out":966,"calls":1}]}
```

| Field | Required | Meaning |
|---|---|---|
| `schema` | yes | Always `"cloud-usage/1"`. |
| `provider`, `session` | yes | Who ran it, and the run's id there. |
| `rows` | yes | Tokens per hour and model: input, cache writes, cache reads, output and calls. `null` when the provider reports no tokens: shown as "tokens not reported", never as 0. |
| `updated_at` | yes | RFC 3339, UTC. |
| `issue`, `pr` | no | Numbers, or `null`. A run with a `pr` counts towards that PR's cost. |
| `started_at`, `ended_at` | no | For the run's elapsed time. |

## Where the numbers go

The **Cloud runs** table under Usage, and the cost per PR and per merged PR. They are **not** in the Usage totals,
charts, Canvas, Optimize, `summary.json` or the weekly budget.
