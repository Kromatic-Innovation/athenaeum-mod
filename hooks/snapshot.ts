// Turns what `athenaeum viewer --json` printed (or how it failed) into the panel's Snapshot.
// Pure functions, no engine calls, so the mapping is testable on its own.
import type { PageRow, Precision, PushTurn, RecentPrecision, Snapshot, Withheld } from '../types'

// The version of athenaeum's documented viewer payload that this panel reads. athenaeum bumps
// it when a documented key is removed or re-typed; additive keys keep it.
export const SCHEMA_VERSION = 1

export const TOO_OLD = 'athenaeum is too old for this panel: it needs `athenaeum viewer --json` (update athenaeum)'
export const NOT_FOUND = 'athenaeum not found on PATH (install it, or set ATHENAEUM_BIN to the athenaeum executable)'

type Fail = { ok: false; at: string; error: string }
type Raw = Record<string, any> // the payload is untrusted JSON: every field is read defensively

const fail = (at: string, error: string): Fail => ({ ok: false, at, error })

const row = (p: Raw, referenced: boolean | null | undefined): PageRow => ({
  id: p.id ?? '',
  name: p.name || p.id || '',
  cls: p.classification ?? '',
  tokens: p.token_cost || 0,
  referenced: referenced ?? null,
  resolved: p.resolved !== false,
  path: typeof p.path === 'string' && p.path ? p.path : null, // athenaeum sends "" for an unresolved page
  description: typeof p.description === 'string' && p.description ? p.description : null,
  tier: typeof p.tier === 'string' && p.tier ? p.tier : null,
  scope: typeof p.scope === 'string' && p.scope ? p.scope : null,
  pushTurns: pushTurns(p.push_turns),
})

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const isObj = (v: unknown): v is Raw => v !== null && typeof v === 'object' && !Array.isArray(v)

// athenaeum#3731's `push_turns`: `[{ts, score, rank, matched_terms}]`, oldest first. Entries of
// any other shape are dropped; null when the key is absent, so the Why section hides.
function pushTurns(v: unknown): PushTurn[] | null {
  if (!Array.isArray(v)) return null
  return v.filter(isObj).map(t => ({
    ts: typeof t.ts === 'string' ? t.ts : '',
    score: num(t.score),
    rank: num(t.rank),
    matchedTerms: Array.isArray(t.matched_terms) ? t.matched_terms.filter((m: unknown) => typeof m === 'string') : null,
  }))
}

// `last_turn.withheld`: `[{id, score, reason}]`, or null when this athenaeum does not send it.
function withheld(v: unknown): Withheld[] | null {
  if (!Array.isArray(v)) return null
  return v
    .filter(isObj)
    .filter(w => typeof w.id === 'string' && w.id)
    .map(w => ({ id: w.id, score: num(w.score), reason: typeof w.reason === 'string' ? w.reason : '' }))
}

const len = (v: unknown) => (Array.isArray(v) ? v.length : 0)

// The command's result to a Snapshot: a rendered payload, or the one-line reason it is not.
export function fromResult(res: { exitCode: number; stdout: string; stderr: string }, at: string): Snapshot {
  if (res.exitCode !== 0) {
    const lines = res.stderr.trim().split('\n')
    // An athenaeum that predates the flag: argparse exits 2 naming the argument it refused.
    if (res.exitCode === 2 && /unrecognized arguments/.test(res.stderr)) return fail(at, TOO_OLD)
    if (res.exitCode === 127) return fail(at, NOT_FOUND)
    return fail(at, lines[0] || `athenaeum exited ${res.exitCode} with no message`)
  }
  let payload: Raw
  try {
    payload = JSON.parse(res.stdout)
  } catch {
    return fail(at, 'athenaeum viewer --json did not print JSON')
  }
  return fromPayload(payload, at)
}

// A thrown spawn error (no such file) or timeout, to a Snapshot.
export function fromError(err: unknown, at: string): Snapshot {
  const text = String(err)
  return fail(at, /ENOENT|not found|no such file/i.test(text) ? NOT_FOUND : text)
}

export function fromPayload(d: Raw, at: string): Snapshot {
  if (d === null || typeof d !== 'object' || d.schema_version !== SCHEMA_VERSION) {
    const n = d?.schema_version === undefined ? 'unknown' : String(d.schema_version)
    return fail(at, `athenaeum's viewer JSON is schema ${n}; this panel reads schema ${SCHEMA_VERSION} — update athenaeum or the panel`)
  }
  const lt: Raw = d.last_turn ?? {}
  const s: Raw = d.server_state ?? {}
  return {
    ok: true,
    at,
    sessionId: d.session_id ?? '',
    server: { state: s.state ?? 'unknown', running: s.running_version ?? '', installed: s.installed_version ?? null },
    hasReference: Boolean(d.has_reference_determination),
    counts: { pushed: len(d.pushed_unbidden), pulled: len(d.pulled_deliberately), overlap: len(d.overlap), unknown: len(d.unknown_provenance) },
    lastTurn: !lt.present
      ? null
      : {
          ts: lt.ts ?? '',
          backend: lt.backend ?? '',
          extractor: lt.extractor ?? '',
          topicsStatus: typeof lt.topics_status === 'string' ? lt.topics_status : null,
          tokens: lt.token_cost || 0,
          topics: lt.topics ?? null,
          items: (Array.isArray(lt.items) ? lt.items : []).map((i: Raw) => row(i, null)),
          withheld: withheld(lt.withheld),
          withheldTotal: num(lt.withheld_total),
        },
    pages: (Array.isArray(d.pages) ? d.pages : []).map((p: Raw) => row(p, p.referenced)),
    skips: skips(d.skips),
    precision: precision(d.precision),
    recentPrecision: recentPrecision(d.recent_precision),
  }
}

// athenaeum#3733's `precision`: `{pushed, referenced, value}`, or null before reference
// determination has run (and when an older athenaeum does not send the key).
function precision(v: unknown): Precision | null {
  if (!isObj(v)) return null
  const pushed = num(v.pushed)
  const referenced = num(v.referenced)
  if (pushed === null || referenced === null) return null
  return { pushed, referenced, value: num(v.value) }
}

// athenaeum#3733's `recent_precision`: one entry per recently ended session, oldest first.
// Null when the key is absent, so the trend hides.
function recentPrecision(v: unknown): RecentPrecision[] | null {
  if (!Array.isArray(v)) return null
  return v.filter(isObj).map(r => ({
    sessionId: typeof r.session_id === 'string' ? r.session_id : '',
    ts: typeof r.ts === 'string' ? r.ts : '',
    value: num(r.value),
  }))
}

// The viewer's `skips` key (athenaeum#3732: `[{ts, step, elapsed_ms, budget_ms}]`), or null
// when this athenaeum does not send it, so the warning degrades to nothing.
function skips(v: unknown): { count: number; latest: string } | null {
  if (!Array.isArray(v)) return null
  const ts = v.map((s: Raw) => (typeof s?.ts === 'string' ? s.ts : '')).filter(Boolean).sort()
  return { count: v.length, latest: ts.at(-1) ?? '' }
}

const clock = (ts: string) => (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(ts) ? ts.slice(11, 19) : ts)
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// The ways recall silently degrades, one line each, in display order; empty when healthy.
export function warnings(snap: Extract<Snapshot, { ok: true }>): string[] {
  const out: string[] = []
  const lt = snap.lastTurn
  if (lt) {
    const why: string[] = []
    if (lt.extractor !== 'model') why.push(`extractor ${lt.extractor || 'not recorded'}`)
    // A payload without the key says nothing about it: only a stated non-ok status warns.
    if (lt.topicsStatus !== null && lt.topicsStatus !== 'ok') why.push(`topics ${lt.topicsStatus || 'status empty'}`)
    if (why.length) out.push(`topics not from the model (${why.join(', ')}): athenaeum may have lost its API key`)
  }
  const unresolved = snap.pages.filter(p => !p.resolved).length
  if (unresolved) out.push(`${plural(unresolved, 'page', 'pages')} unresolved: no wiki file carries the id`)
  if (snap.skips && snap.skips.count > 0) {
    const latest = snap.skips.latest ? ` · latest ${clock(snap.skips.latest)}` : ''
    out.push(`${plural(snap.skips.count, 'recall step', 'recall steps')} skipped over budget${latest}`)
  }
  return out
}

// One line of the detail view's Why section: when, rank, score and the matched topics. The
// turn's own topics are known only for the last turn, so only that line says "of N topics".
export function whyLine(t: PushTurn, lastTurn: { ts: string; topics: string[] | null } | null): string {
  const parts = [clock(t.ts) || '?']
  if (t.rank !== null) parts.push(`rank ${t.rank}`)
  if (t.score !== null) parts.push(`score ${t.score}`)
  const of = lastTurn && lastTurn.ts === t.ts && lastTurn.topics ? ` (${t.matchedTerms?.length ?? 0} of ${lastTurn.topics.length} topics)` : ''
  parts.push(t.matchedTerms && t.matchedTerms.length ? `matched ${t.matchedTerms.join(', ')}${of}` : `no topics attributed${of}`)
  return parts.join(' · ')
}

const pct = (v: number) => `${Math.round(v * 100)}%`

// The status area's precision: `precision 3/7 (43%)`. With nothing pushed athenaeum's value is
// null, so there is no percentage to give.
export function precisionText(p: Precision): string {
  return `precision ${p.referenced}/${p.pushed}${p.value === null ? '' : ` (${pct(p.value)})`}`
}

// The median of the values, or null when there are none.
export function median(values: number[]): number | null {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

const BARS = '▁▂▃▄▅▆▇█'

// One character per session, oldest first, on an absolute 0–100% scale so the bars mean the
// same thing in every panel. A session with no value (nothing pushed) is `·`.
export function sparkline(values: (number | null)[]): string {
  return values
    .map(v => (v === null ? '·' : BARS[Math.min(BARS.length - 1, Math.max(0, Math.floor(v * BARS.length)))]))
    .join('')
}

// The trend line: `recent 12 · median 43% ▃▅█▁…`. The sparkline keeps its newest end when the
// line is wider than `columns`. Null when there are no recent sessions to show.
export function trendLine(list: RecentPrecision[], columns: number): string | null {
  if (!list.length) return null
  const values = list.map(r => r.value)
  const m = median(values.filter((v): v is number => v !== null))
  const head = `recent ${list.length}${m === null ? '' : ` · median ${pct(m)}`} `
  const room = Math.max(0, columns - head.length)
  return head + sparkline(values.slice(-room || values.length))
}
