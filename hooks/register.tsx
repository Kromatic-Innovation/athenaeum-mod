// Athenaeum panel: what `athenaeum demo` shows, as a pane beside the chat instead of a
// browser tab. Closed by default; /athenaeum opens or closes it. While it is open it
// refreshes after every turn and every REFRESH_MS. The data comes from the same helper
// the demo serves, read through athenaeum's documented one-shot command
// (`athenaeum viewer --json`), so the panel and the demo always agree. It reads only;
// recall itself stays in the settings.json UserPromptSubmit hook.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { PageRow } from '../types'
import { fromError, fromResult } from './snapshot'

const PANE = 'athenaeum'
const TITLE = 'Athenaeum'
const REFRESH_MS = 20_000

const snapshot = atom({ plugin: 'athenaeum-panel', key: 'snapshot' } as const, null, { shape: 'snapshot-1' })
const isLoading = atom({ plugin: 'athenaeum-panel', key: 'isLoading' } as const, false)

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
    // Widget (minimised on desktop): one glance line.
    if (e.props.placement === 'widget') {
      return (
        <Text wrap="truncate-end">
          <Text bold>{`${snap.pages.length} pages`}</Text>
          <Text dimColor>{lt ? ` · last turn ${lt.items.length} (${lt.tokens} tok)` : ' · no push yet'}</Text>
        </Text>
      )
    }

    const stale = snap.server.state !== 'current'
    const page = (p: PageRow, showRef: boolean) => {
      const c = cls(p.cls)
      const ref = !showRef ? '' : p.referenced === null ? '' : p.referenced ? ' ✓' : ' ✗'
      return (
        <Text wrap="truncate-end">
          <Text color={c.color}>{c.tag.padEnd(6)}</Text>
          <Text dimColor>{`${String(p.tokens).padStart(4)} `}</Text>
          <Text>{p.name}</Text>
          <Text color={p.referenced ? 'green' : 'gray'}>{ref}</Text>
        </Text>
      )
    }
    const used = new Set(snap.pages.map(p => p.cls))

    return (
      <Box flexDirection="column" width={width}>
        <Text wrap="truncate-end">
          <Text color={stale ? 'yellow' : 'green'}>{stale ? '● server ' + snap.server.state : '● server current'}</Text>
          <Text dimColor>{` v${snap.server.running}${stale && snap.server.installed ? ` (installed ${snap.server.installed})` : ''} · ${snap.at}${loading ? ' · refreshing' : ''}`}</Text>
        </Text>
        <Text dimColor wrap="truncate-end">{`session ${snap.sessionId.slice(0, 8)} · referenced: ${snap.hasReference ? 'determined' : 'pending (fills at session end)'}`}</Text>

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
            {lt.items.map(p => page(p, false))}
          </Box>
        )}

        <Text> </Text>
        <Text wrap="truncate-end">
          <Text bold>This session</Text>
          <Text dimColor>{` ${snap.pages.length} pages · ${snap.counts.pushed} pushed · ${snap.counts.pulled} pulled · ${snap.counts.overlap} both${snap.counts.unknown ? ` · ${snap.counts.unknown} unknown` : ''}`}</Text>
        </Text>
        {snap.pages.map(p => page(p, snap.hasReference))}

        <Text> </Text>
        {Object.entries(CLASSES).filter(([k]) => used.has(k)).map(([, c]) => (
          <Text dimColor wrap="truncate-end">
            <Text color={c.color}>{c.tag.padEnd(6)}</Text>
            {c.meaning}
          </Text>
        ))}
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
