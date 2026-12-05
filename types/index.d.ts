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
  pushTurns: number[] | null // the turns that pushed it; null when the viewer does not say
}

export type LastTurn = {
  ts: string
  backend: string
  extractor: string // model | regex_fallback | regex_only | "" (not recorded)
  topicsStatus: string | null // ok | not_instrumented; null when the payload omits the key
  tokens: number
  topics: string[] | null // null: not instrumented
  items: PageRow[]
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
    'athenaeum-panel': { snapshot: Shaped<Snapshot | null>; isLoading: boolean; selected: string | null }
  }
}
