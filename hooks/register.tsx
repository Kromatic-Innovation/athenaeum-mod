// Athenaeum panel: what `athenaeum demo` shows, as a pane beside the chat instead of a
// browser tab. Closed by default; /athenaeum opens or closes it. While it is open it
// refreshes after every turn and every REFRESH_MS. The data comes from the same helper
// the demo serves, read through athenaeum's documented one-shot command
// (`athenaeum viewer --json`), so the panel and the demo always agree. It reads only;
// recall itself stays in the settings.json UserPromptSubmit hook.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { PageRow } from '../types'
import { openPage } from './open'
import { fromError, fromResult, precisionText, trendLine, warnings, whyLine } from './snapshot'

const PANE = 'athenaeum'
const TITLE = 'Athenaeum'
const REFRESH_MS = 20_000

const snapshot = atom({ plugin: 'athenaeum-panel', key: 'snapshot' } as const, null, { shape: 'snapshot-5' })
const isLoading = atom({ plugin: 'athenaeum-panel', key: 'isLoading' } as const, false)
// The page whose detail view is shown in place of the session list, or null.
const selected = atom({ plugin: 'athenaeum-panel', key: 'selected' } as const, null)
// Whether the last turn's Withheld list is expanded. Collapsed by default.
const withheldOpen = atom({ plugin: 'athenaeum-panel', key: 'withheldOpen' } as const, false)

// The viewer's classifications, most interesting first, with a short tag and a colour.
const CLASSES: Record<string, { tag: string; color: string; meaning: string }> = {
  'pulled-cold': { tag: 'cold', color: 'red', meaning: 'pulled with no push leading to it (a miss)' },
  'pushed-recalled': { tag: 'used', color: 'green', meaning: 'pushed, then recalled by the session' },
  breadcrumb: { tag: 'crumb', color: 'cyan', meaning: 'pulled via a link from a pushed page' },
  pushed: { tag: 'push', color: '#7aa2f7', meaning: 'pushed, not taken up (neutral)' },
  'unknown-provenance': { tag: '?', color: 'gray', meaning: 'record predates provenance' },
  'pulled-no-edges': { tag: 'pull', color: 'yellow', meaning: 'pulled; pushed pages had no links' },
}
const cls = (c: string) => CLASSES[c] ?? { tag: c, color: 'gray', meaning: c }

// Why a withheld candidate was not pushed (athenaeum's `reason`).
const REASONS: Record<string, string> = { below_floor: 'below floor', cap: 'cap', budget: 'budget' }

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    await $.command.register({ name: 'athenaeum', description: 'Open or close the Athenaeum recall panel' }).catch(() => {})
    // Only work while the panel is open: nothing runs for a closed panel.
    $.clock.every(REFRESH_MS, () => void refreshIfOpen($).catch(() => {}))
    return r
  })

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (!e.agentId) void refreshIfOpen($).catch(() => {})
    return r
  })

  on('command.run', { command: 'athenaeum' }, async $ => {
    if (await isOpen($)) {
      await $.ui.close({ id: PANE })
      return { text: 'Athenaeum panel closed.' }
    }
    const opened = await $.ui.open({ id: PANE, title: TITLE, columns: 56 })
    void refresh($).catch(() => {})
    return { text: opened.isPlaced ? 'Athenaeum panel opened. /athenaeum closes it.' : `Athenaeum panel could not open: ${opened.reason}` }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const snap = await read($, snapshot)
    const loading = await read($, isLoading)
    const selectedId = await read($, selected)
    const showWithheld = await read($, withheldOpen)
    const width = e.props.bodyColumns

    if (!snap) return <Text dimColor>{loading ? 'Loading…' : 'No data yet.'}</Text>
    if (!snap.ok) {
      return (
        <Box flexDirection="column">
          <Text color="red">Could not read athenaeum ({snap.at})</Text>
          <Text dimColor wrap="wrap">{snap.error}</Text>
          <Button key="retry" label="Retry" onPress={() => refresh($)} />
        </Box>
      )
    }

    const lt = snap.lastTurn
    const warns = warnings(snap)
    // Widget (minimised on desktop): one glance line.
    if (e.props.placement === 'widget') {
      return (
        <Text wrap="truncate-end">
          {warns.length > 0 && <Text color="yellow" bold>! </Text>}
          <Text bold>{`${snap.pages.length} pages`}</Text>
          <Text dimColor>{lt ? ` · last turn ${lt.items.length} (${lt.tokens} tok)` : ' · no push yet'}</Text>
        </Text>
      )
    }

    const stale = snap.server.state !== 'current'
    const trend = snap.recentPrecision && trendLine(snap.recentPrecision, width)
    // One line per page: a `›` Button that shows the page's details, then the page itself.
    // A resolved page is a Button that opens its file; an unresolved one (no path) is drawn
    // dim and is not pressable. `list` keeps keys unique across the two lists.
    const page = (p: PageRow, showRef: boolean, list: string) => {
      const c = cls(p.cls)
      const ref = !showRef ? '' : p.referenced === null ? '' : p.referenced ? ' ✓' : ' ✗'
      const parts = [
        <Text color={c.color}>{c.tag.padEnd(6)}</Text>,
        <Text dimColor>{`${String(p.tokens).padStart(4)} `}</Text>,
        <Text>{p.name}</Text>,
        <Text color={p.referenced ? 'green' : 'gray'}>{ref}</Text>,
      ]
      const path = p.path
      return (
        <Box key={`${list}-${p.id}`} flexDirection="row" gap={1} height={1} overflow="hidden">
          <Button key={`info-${list}-${p.id}`} plain dimColor onPress={() => update($, selected, () => p.id)}>
            ›
          </Button>
          {path ? (
            <Button key={`open-${list}-${p.id}`} plain onPress={() => openPage($, path)}>
              <Text wrap="truncate-end">{parts}</Text>
            </Button>
          ) : (
            <Text dimColor wrap="truncate-end">
              {parts}
            </Text>
          )}
        </Box>
      )
    }

    // The detail view of one page: each section only when its data is present.
    const detail = (p: PageRow) => {
      const c = cls(p.cls)
      const path = p.path
      const line = (label: string, value: string) => (
        <Text wrap="wrap">
          <Text dimColor>{`${label} `}</Text>
          <Text>{value}</Text>
        </Text>
      )
      return (
        <Box flexDirection="column">
          <Text bold wrap="wrap">{p.name}</Text>
          {p.description && <Text wrap="wrap">{p.description}</Text>}
          {p.cls && (
            <Text wrap="wrap">
              <Text color={c.color}>{c.tag}</Text>
              <Text dimColor>{` ${c.meaning}`}</Text>
            </Text>
          )}
          {(p.tier || p.scope) && line('tier', `${p.tier ?? '?'} · scope ${p.scope ?? '?'}`)}
          {line('tokens', String(p.tokens))}
          {line('path', path ?? '(unresolved: no file)')}
          {snap.hasReference && p.referenced !== null && line('referenced', p.referenced ? 'yes ✓' : 'no ✗')}
          {p.pushTurns && p.pushTurns.length > 0 && (
            <Box flexDirection="column">
              <Text bold>Why</Text>
              {p.pushTurns.map(t => (
                <Text wrap="wrap">{whyLine(t, lt)}</Text>
              ))}
            </Box>
          )}
          <Box flexDirection="row" gap={1}>
            {path && <Button key="detail-open" label="Open" onPress={() => openPage($, path)} />}
            <Button key="detail-back" label="Back" onPress={() => update($, selected, () => null)} />
          </Box>
        </Box>
      )
    }
    // The last turn's near misses: a toggle with the total, then (expanded) one row per listed
    // candidate. A candidate the session list resolves to a file opens like any other row.
    const withheldList = (list: NonNullable<NonNullable<typeof lt>['withheld']>, total: number) => (
      <Box flexDirection="column">
        <Button key="withheld-toggle" plain onPress={() => update($, withheldOpen, v => !v)}>
          <Text dimColor wrap="truncate-end">{`${showWithheld ? '▾' : '▸'} Withheld ${total}${total > list.length ? ` (top ${list.length} listed)` : ''}`}</Text>
        </Button>
        {showWithheld &&
          list.map(w => {
            const known = snap.pages.find(p => p.id === w.id)
            const path = known?.path ?? null
            const label = [
              <Text color="yellow">{(REASONS[w.reason] ?? (w.reason || '?')).padEnd(12)}</Text>,
              <Text dimColor>{`${w.score === null ? '' : String(w.score)} `.padStart(9)}</Text>,
              <Text>{known?.name || w.id}</Text>,
            ]
            return (
              <Box key={`withheld-${w.id}`} flexDirection="row" height={1} overflow="hidden">
                {path ? (
                  <Button key={`open-withheld-${w.id}`} plain onPress={() => openPage($, path)}>
                    <Text wrap="truncate-end">{label}</Text>
                  </Button>
                ) : (
                  <Text dimColor wrap="truncate-end">
                    {label}
                  </Text>
                )}
              </Box>
            )
          })}
      </Box>
    )

    // The selected page, from the session list first. A page that has since left both lists
    // shows the session list again.
    const chosen = selectedId === null ? undefined : snap.pages.find(p => p.id === selectedId) ?? lt?.items.find(p => p.id === selectedId)
    const used = new Set(snap.pages.map(p => p.cls))

    return (
      <Box flexDirection="column" width={width}>
        <Text wrap="truncate-end">
          <Text color={stale ? 'yellow' : 'green'}>{stale ? '● server ' + snap.server.state : '● server current'}</Text>
          <Text dimColor>{` v${snap.server.running}${stale && snap.server.installed ? ` (installed ${snap.server.installed})` : ''} · ${snap.at}${loading ? ' · refreshing' : ''}`}</Text>
        </Text>
        {warns.map(w => (
          <Text color="yellow" wrap="truncate-end">{`⚠ ${w}`}</Text>
        ))}
        <Text dimColor wrap="truncate-end">{`session ${snap.sessionId.slice(0, 8)} · referenced: ${snap.hasReference ? 'determined' : 'pending (fills at session end)'}`}</Text>
        {snap.precision && <Text wrap="truncate-end">{precisionText(snap.precision)}</Text>}
        {trend && <Text dimColor wrap="truncate-end">{trend}</Text>}

        <Text> </Text>
        <Text bold>Last turn</Text>
        {!lt && <Text dimColor>Nothing pushed yet this session.</Text>}
        {lt && (
          <Box flexDirection="column">
            <Text dimColor wrap="truncate-end">{`${lt.ts.slice(11, 19)} · ${lt.backend}${lt.extractor ? ` · ${lt.extractor} topics` : ''} · ${lt.items.length} pages · ${lt.tokens} tok`}</Text>
            <Text wrap="truncate-end">
              <Text dimColor>topics </Text>
              <Text>{lt.topics ? lt.topics.join(', ') || '(none)' : '(not instrumented)'}</Text>
            </Text>
            {lt.items.map(p => page(p, false, 'turn'))}
            {lt.withheld && withheldList(lt.withheld, lt.withheldTotal ?? lt.withheld.length)}
          </Box>
        )}

        <Text> </Text>
        {chosen ? (
          detail(chosen)
        ) : (
          <Box flexDirection="column">
            <Text wrap="truncate-end">
              <Text bold>This session</Text>
              <Text dimColor>{` ${snap.pages.length} pages · ${snap.counts.pushed} pushed · ${snap.counts.pulled} pulled · ${snap.counts.overlap} both${snap.counts.unknown ? ` · ${snap.counts.unknown} unknown` : ''}`}</Text>
            </Text>
            {snap.pages.map(p => page(p, snap.hasReference, 'session'))}

            <Text> </Text>
            {Object.entries(CLASSES).filter(([k]) => used.has(k)).map(([, c]) => (
              <Text dimColor wrap="truncate-end">
                <Text color={c.color}>{c.tag.padEnd(6)}</Text>
                {c.meaning}
              </Text>
            ))}
          </Box>
        )}
        <Box flexDirection="row" gap={1}>
          <Button key="refresh" label="Refresh" onPress={() => refresh($)} />
          <Button key="close" label="Close" onPress={() => $.ui.close({ id: PANE })} />
        </Box>
      </Box>
    )
  })
}

async function isOpen($: EngineInterface) {
  return (await $.ui.panes()).some(p => p.id === PANE)
}

async function refreshIfOpen($: EngineInterface) {
  if (await isOpen($)) await refresh($)
}

async function refresh($: EngineInterface) {
  if (await read($, isLoading)) return
  await update($, isLoading, () => true)
  const at = new Date().toISOString().slice(11, 19)
  try {
    const home = (await $.env.get('HOME')) ?? ''
    const bin = (await $.env.get('ATHENAEUM_BIN')) || 'athenaeum'
    const sid = await $.session.id()
    const res = await $.process.run([bin, 'viewer', '--json', '--session', sid], { cwd: home || undefined, timeoutMs: 20_000 })
    await update($, snapshot, () => fromResult(res, at))
  } catch (err) {
    await update($, snapshot, () => fromError(err, at))
  } finally {
    await update($, isLoading, () => false)
  }
}
