export type PageRow = {
  id: string
  name: string
  cls: string // the viewer's classification: pushed, pushed-recalled, breadcrumb, pulled-cold, ...
  tokens: number
  referenced: boolean | null // null until session-end reference determination runs
  path: string | null
  resolved: boolean // false when no wiki page carries the id any more
  description: string | null
  tier: string | null
  scope: string | null
  pushTurns: PushTurn[] | null // one per push of this page, oldest first; null when the viewer does not say
}

// One push of a page (athenaeum's `push_turns` entry). A field the push record lacked is null.
export type PushTurn = {
  ts: string
  score: number | null // the backend's own relevance score; scales differ by backend
  rank: number | null // 1-based position in that push
  matchedTerms: string[] | null // the turn's topics that matched the page; null when not attributable
}

// A candidate the last turn's push did not carry (athenaeum's `last_turn.withheld` entry).
export type Withheld = {
  id: string
  score: number | null
  reason: string // below_floor | cap | budget
}

export type LastTurn = {
  ts: string
  backend: string
  extractor: string // model | regex_fallback | regex_only | "" (not recorded)
  topicsStatus: string | null // ok | not_instrumented; null when the payload omits the key
  tokens: number
  topics: string[] | null // null: not instrumented
  items: PageRow[]
  withheld: Withheld[] | null // null when the viewer does not send the key (an older athenaeum)
  withheldTotal: number | null // every withheld candidate, including those past the listed ones
}

export type Snapshot =
  | {
      ok: true
      at: string
      sessionId: string
      server: { state: string; running: string; installed: string | null }
      hasReference: boolean
      counts: { pushed: number; pulled: number; overlap: number; unknown: number }
      lastTurn: LastTurn | null
      pages: PageRow[]
      skips: { count: number; latest: string } | null // recall steps skipped over budget; null when the viewer has no `skips` key
    }
  | { ok: false; at: string; error: string }

declare module 'claude-code' {
  interface PluginState {
    'athenaeum-panel': { snapshot: Shaped<Snapshot | null>; isLoading: boolean; selected: string | null; withheldOpen: boolean }
  }
}
