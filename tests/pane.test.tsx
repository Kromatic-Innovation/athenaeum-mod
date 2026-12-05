import { expect, mock, test } from 'claude-code/testing'

import { fromError, fromPayload, fromResult, median, NOT_FOUND, precisionText, sparkline, TOO_OLD, trendLine, warnings, whyLine } from '../hooks/snapshot'

const PANE = {
  plugin: 'athenaeum-panel',
  component: 'Pane',
  requestId: 'athenaeum',
  props: { title: 'Athenaeum', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const page = (id: string, classification: string, extra: object = {}) => ({
  id, name: `page-${classification}`, tier: 'open', scope: 'open', token_cost: 10, resolved: true, path: `/wiki/${id}.md`, classification, referenced: null, ...extra,
})

// One page of each classification the viewer reports.
const PAYLOAD = {
  schema_version: 1,
  session_id: '0123456789abcdef',
  has_reference_determination: true,
  pushed_unbidden: [{}, {}, {}],
  pulled_deliberately: [{}, {}],
  overlap: [{}],
  unknown_provenance: [{}],
  server_state: { state: 'current', running_version: '9.9.9', installed_version: '9.9.9' },
  last_turn: {
    present: true, ts: '2026-01-02T03:04:05Z', backend: 'vector', extractor: 'haiku', topics: ['alpha', 'beta'], token_cost: 42,
    items: [page('t1', 'pushed')],
  },
  pages: [
    page('p1', 'pushed'),
    page('p2', 'pushed-recalled', { referenced: true }),
    page('p3', 'breadcrumb'),
    page('p4', 'pulled-cold', { referenced: false }),
    page('p5', 'unknown-provenance'),
    page('p6', 'pulled-no-edges'),
  ],
}

type Run = { exitCode: number; stdout?: string; stderr?: string }

type Opener = { exitCode: number; stderr?: string } | Error

// Opens the pane through /athenaeum with the athenaeum command answering `run` (or failing
// to start), and returns the mounted drawing. Any other command (the page opener) answers
// `opener`. Every argv run is pushed to `argvSeen`; every toast to `toasts`.
async function mountPanel(
  $: any, on: any, run: Run | Error,
  { argvSeen = [], toasts = [], setEnv = true, opener = { exitCode: 0 } }: { argvSeen?: string[][]; toasts?: string[]; setEnv?: boolean; opener?: Opener } = {},
) {
  if (setEnv) mock.env(on, { HOME: '/home/test' })
  const clock = mock.clock(on)
  on('command.register', () => ({ value: { command: 'athenaeum' } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'sess-1' }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    argvSeen.push([...e.argv])
    const answer = e.argv[1] === 'viewer' ? run : opener
    if (answer instanceof Error) return { deny: answer.message } // the call rejects, as a command that cannot start does
    return { value: { exitCode: answer.exitCode, stdout: (answer as Run).stdout ?? '', stderr: answer.stderr ?? '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'athenaeum' })
  await clock.settle()
  return $.ui.mount({ ...PANE, surface: 'desktop' })
}

const textOf = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((n: { text: string }) => n.text).join('\n')

// Mounts the pane, reads the drawing's text rows, and unmounts.
async function panel($: any, on: any, run: Run | Error, argvSeen: string[][] = [], setEnv = true) {
  const ui = await mountPanel($, on, run, { argvSeen, setEnv })
  const text = await textOf(ui)
  await ui.unmount()
  return text
}

test('runs the documented command and renders every classification tag', async ($, on) => {
  const argv: string[][] = []
  const text = await panel($, on, { exitCode: 0, stdout: JSON.stringify(PAYLOAD) + '\n' }, argv)

  expect(argv[0]).toEqual(['athenaeum', 'viewer', '--json', '--session', 'sess-1'])
  for (const tag of ['push', 'used', 'crumb', 'cold', '?', 'pull']) expect(text).toContain(tag)
  for (const name of ['pushed', 'pushed-recalled', 'breadcrumb', 'pulled-cold', 'unknown-provenance', 'pulled-no-edges']) {
    expect(text).toContain(`page-${name}`)
  }
  // Status line, last turn, counts, and the referenced marks.
  expect(text).toContain('server current')
  expect(text).toContain('v9.9.9')
  expect(text).toContain('session 01234567')
  expect(text).toContain('alpha, beta')
  expect(text).toContain('6 pages · 3 pushed · 2 pulled · 1 both · 1 unknown')
  expect(text).toContain('✓')
  expect(text).toContain('✗')
})

test('a payload of another schema version shows one clear line', async ($, on) => {
  const text = await panel($, on, { exitCode: 0, stdout: JSON.stringify({ ...PAYLOAD, schema_version: 2 }) })
  expect(text).toContain("athenaeum's viewer JSON is schema 2; this panel reads schema 1 — update athenaeum or the panel")
  expect(text).not.toContain('page-pushed')
})

test('a payload with no schema version is refused the same way', async ($, on) => {
  const { schema_version: _, ...old } = PAYLOAD
  const text = await panel($, on, { exitCode: 0, stdout: JSON.stringify(old) })
  expect(text).toContain('viewer JSON is schema unknown; this panel reads schema 1')
})

test('an athenaeum that predates --json says it is too old', async ($, on) => {
  const text = await panel($, on, { exitCode: 2, stderr: 'usage: athenaeum [-h]\nathenaeum: error: unrecognized arguments: --json\n' })
  expect(text).toContain(TOO_OLD)
})

test('any other failure shows the first line of stderr', async ($, on) => {
  const text = await panel($, on, { exitCode: 1, stderr: 'ledger unreadable\nTraceback...\n' })
  expect(text).toContain('ledger unreadable')
  expect(text).not.toContain('Traceback')
})

test('a missing command says athenaeum is not on PATH', async ($, on) => {
  const text = await panel($, on, new Error('spawn athenaeum ENOENT'))
  expect(text).toContain(NOT_FOUND)
})

test('ATHENAEUM_BIN overrides the executable', async ($, on) => {
  const argv: string[][] = []
  mock.env(on, { HOME: '/home/test', ATHENAEUM_BIN: '/opt/athenaeum/bin/athenaeum' })
  await panel($, on, { exitCode: 0, stdout: JSON.stringify(PAYLOAD) }, argv, false)
  expect(argv[0]?.[0]).toBe('/opt/athenaeum/bin/athenaeum')
})

// A payload with one resolved and one unresolved page in the session list.
const OPENABLE = {
  ...PAYLOAD,
  pages: [page('p1', 'pushed'), page('p7', 'pulled-cold', { name: 'page-unresolved', resolved: false, path: null })],
}

test('pressing a resolved page opens its file with `open`', async ($, on) => {
  const argv: string[][] = []
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(OPENABLE) }, { argvSeen: argv })
  await ui.press({ key: 'open-session-p1' })
  await ui.unmount()
  expect(argv.at(-1)).toEqual(['open', '/wiki/p1.md'])
})

test('a last-turn page is pressable too', async ($, on) => {
  const argv: string[][] = []
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(OPENABLE) }, { argvSeen: argv })
  await ui.press({ key: 'open-turn-t1' })
  await ui.unmount()
  expect(argv.at(-1)).toEqual(['open', '/wiki/t1.md'])
})

test('a path that starts with `-` is passed so the opener cannot read it as an option', async ($, on) => {
  const argv: string[][] = []
  const dashed = { ...OPENABLE, pages: [page('p1', 'pushed', { path: '-rf.md' })] }
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(dashed) }, { argvSeen: argv })
  await ui.press({ key: 'open-session-p1' })
  await ui.unmount()
  expect(argv.at(-1)).toEqual(['open', './-rf.md'])
})

test('an unresolved page is drawn but not pressable', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(OPENABLE) })
  expect(await textOf(ui)).toContain('page-unresolved')
  expect(await ui.find({ type: 'Button', key: 'open-session-p7' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'open-session-p1' })).toBeDefined()
  await ui.unmount()
})

test('ATHENAEUM_OPEN_CMD overrides the opener', async ($, on) => {
  const argv: string[][] = []
  mock.env(on, { HOME: '/home/test', ATHENAEUM_OPEN_CMD: 'code -r' })
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(OPENABLE) }, { argvSeen: argv, setEnv: false })
  await ui.press({ key: 'open-session-p1' })
  await ui.unmount()
  expect(argv.at(-1)).toEqual(['code', '-r', '/wiki/p1.md'])
})

test('an opener that fails shows its first stderr line as a toast', async ($, on) => {
  const toasts: string[] = []
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(OPENABLE) }, { toasts, opener: { exitCode: 1, stderr: 'The file does not exist.\nmore\n' } })
  await ui.press({ key: 'open-session-p1' })
  await ui.unmount()
  expect(toasts).toEqual(['Could not open /wiki/p1.md: The file does not exist.'])
})

test('an opener that cannot start shows why as a toast', async ($, on) => {
  const toasts: string[] = []
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(OPENABLE) }, { toasts, opener: new Error('spawn open ENOENT') })
  await ui.press({ key: 'open-session-p1' })
  await ui.unmount()
  expect(toasts).toHaveLength(1)
  expect(toasts[0]).toContain('Could not open /wiki/p1.md:')
  expect(toasts[0]).toContain('ENOENT')
})

test('the terminal draws the pressable rows too', async ($, on) => {
  const argv: string[][] = []
  mock.env(on, { HOME: '/home/test' })
  const ui0 = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(OPENABLE) }, { argvSeen: argv, setEnv: false })
  await ui0.unmount()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'open-session-p1' })
  await ui.unmount()
  expect(argv.at(-1)).toEqual(['open', '/wiki/p1.md'])
})

// A payload whose session pages carry the detail fields: one with all of them, one bare.
const DETAILED = {
  ...PAYLOAD,
  pages: [
    page('d1', 'pushed-recalled', { name: 'page-full', description: 'What the full page is about.', tier: 'core', scope: 'personal', token_cost: 77, referenced: true,
      // athenaeum#3731's shape (docs/reference/data-formats.md, "Why pushed / why not").
      push_turns: [
        { ts: '2026-01-02T03:00:00Z', score: -7.25, rank: 2, matched_terms: ['alpha'] },
        { ts: '2026-01-02T03:04:05Z', score: 0.3141, rank: 1, matched_terms: null },
      ] }),
    // athenaeum's documented unresolved row: path "" (docs/reference/data-formats.md, Page row).
    { id: 'd2', name: 'page-bare', classification: 'pulled-cold', token_cost: 3, resolved: false, path: '', referenced: null },
  ],
}

test('selecting a page shows its detail view in place of the session list', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(DETAILED) })
  expect(await textOf(ui)).toContain('This session')
  await ui.press({ key: 'info-session-d1' })
  const text = await textOf(ui)
  await ui.unmount()
  expect(text).not.toContain('This session')
  expect(text).toContain('page-full')
  expect(text).toContain('What the full page is about.')
  expect(text).toContain('used')
  expect(text).toContain('pushed, then recalled by the session')
  expect(text).toContain('core · scope personal')
  expect(text).toContain('77')
  expect(text).toContain('/wiki/d1.md')
  expect(text).toContain('referenced yes ✓')
  expect(text).toContain('Why')
  expect(text).toContain('03:00:00 · rank 2 · score -7.25 · matched alpha')
  // The last turn's line also says how many of that turn's topics matched.
  expect(text).toContain('03:04:05 · rank 1 · score 0.3141 · no topics attributed (0 of 2 topics)')
})

test('a section appears only when its data is present', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify({ ...DETAILED, has_reference_determination: false }) })
  await ui.press({ key: 'info-session-d2' })
  const text = await textOf(ui)
  expect(text).toContain('page-bare')
  expect(text).toContain('(unresolved: no file)')
  for (const absent of ['tier', 'referenced yes', 'referenced no', 'Why', 'rank ', 'What the full page']) expect(text).not.toContain(absent)
  // No file, so no Open; Back is still there.
  expect(await ui.find({ type: 'Button', key: 'detail-open' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'detail-back' })).toBeDefined()
  await ui.unmount()
})

test('referenced is shown only once reference determination has run', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify({ ...DETAILED, has_reference_determination: false }) })
  await ui.press({ key: 'info-session-d1' })
  const text = await textOf(ui)
  await ui.unmount()
  expect(text).not.toContain('referenced yes')
  expect(text).toContain('rank 2')
})

test('Back returns to the session list', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(DETAILED) })
  await ui.press({ key: 'info-session-d1' })
  await ui.press({ key: 'detail-back' })
  const text = await textOf(ui)
  await ui.unmount()
  expect(text).toContain('This session')
  expect(text).toContain('page-bare')
  expect(text).not.toContain('What the full page is about.')
})

test('Open in the detail view runs the opener with the path', async ($, on) => {
  const argv: string[][] = []
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(DETAILED) }, { argvSeen: argv })
  await ui.press({ key: 'info-session-d1' })
  await ui.press({ key: 'detail-open' })
  await ui.unmount()
  expect(argv.at(-1)).toEqual(['open', '/wiki/d1.md'])
})

test('a last-turn page can be selected too', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(DETAILED) })
  await ui.press({ key: 'info-turn-t1' })
  const text = await textOf(ui)
  await ui.unmount()
  expect(text).not.toContain('This session')
  expect(text).toContain('/wiki/t1.md')
  expect(text).toContain('open · scope open')
})

// A payload with nothing to warn about: model topics, every page resolved, no skips key.
const HEALTHY = {
  ...PAYLOAD,
  last_turn: { ...PAYLOAD.last_turn, extractor: 'model', topics_status: 'ok' },
}
const warn = (payload: object) => {
  const snap = fromPayload(payload, '00:00:00')
  if (!snap.ok) throw new Error(snap.error)
  return warnings(snap)
}

test('warnings: a healthy payload has none', () => {
  expect(warn(HEALTHY)).toEqual([])
})

test('warnings: topics that fell back from the model', () => {
  for (const [extractor, topics_status, expected] of [
    ['regex_fallback', 'ok', 'topics not from the model (extractor regex_fallback): athenaeum may have lost its API key'],
    ['regex_only', 'ok', 'topics not from the model (extractor regex_only): athenaeum may have lost its API key'],
    ['', 'ok', 'topics not from the model (extractor not recorded): athenaeum may have lost its API key'],
    ['model', 'not_instrumented', 'topics not from the model (topics not_instrumented): athenaeum may have lost its API key'],
    ['regex_fallback', 'not_instrumented', 'topics not from the model (extractor regex_fallback, topics not_instrumented): athenaeum may have lost its API key'],
  ]) {
    expect(warn({ ...HEALTHY, last_turn: { ...HEALTHY.last_turn, extractor, topics_status } })).toEqual([expected])
  }
})

test('warnings: a missing topics_status key does not warn on its own', () => {
  const { topics_status: _, ...lastTurn } = HEALTHY.last_turn
  expect(warn({ ...HEALTHY, last_turn: lastTurn })).toEqual([])
})

test('warnings: no last turn means no topics warning', () => {
  expect(warn({ ...HEALTHY, last_turn: { present: false } })).toEqual([])
})

test('warnings: unresolved pages are counted', () => {
  const pages = [page('a', 'pushed'), page('b', 'pushed', { resolved: false, path: '' }), page('c', 'breadcrumb', { resolved: false, path: '' })]
  expect(warn({ ...HEALTHY, pages })).toEqual(['2 pages unresolved: no wiki file carries the id'])
  expect(warn({ ...HEALTHY, pages: pages.slice(0, 2) })).toEqual(['1 page unresolved: no wiki file carries the id'])
})

test('warnings: hook skips show a count and the latest time', () => {
  const skips = [
    { ts: '2026-12-05T03:05:00Z', step: 'search', elapsed_ms: 2100, budget_ms: 2000 },
    { ts: '2026-12-05T03:01:00Z', step: 'topics', elapsed_ms: 900, budget_ms: 800 },
  ]
  expect(warn({ ...HEALTHY, skips })).toEqual(['2 recall steps skipped over budget · latest 03:05:00'])
  expect(warn({ ...HEALTHY, skips: skips.slice(1) })).toEqual(['1 recall step skipped over budget · latest 03:01:00'])
})

test('warnings: an absent, empty or malformed skips key renders nothing', () => {
  expect(warn(HEALTHY)).toEqual([])
  expect(warn({ ...HEALTHY, skips: [] })).toEqual([])
  expect(warn({ ...HEALTHY, skips: { count: 3 } })).toEqual([])
  expect(warn({ ...HEALTHY, skips: null })).toEqual([])
})

const WIDGET = { ...PANE, props: { ...PANE.props, placement: 'widget' } } as const

test('a healthy pane draws no warning', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(HEALTHY) })
  expect(await textOf(ui)).not.toContain('⚠')
  await ui.unmount()
})

test('the pane draws the warnings in yellow, right under the status line', async ($, on) => {
  const payload = { ...HEALTHY, last_turn: { ...HEALTHY.last_turn, extractor: 'regex_fallback' }, skips: [{ ts: '2026-12-05T03:05:00Z', step: 'search', elapsed_ms: 1, budget_ms: 0 }] }
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(payload) })
  const lines = (await ui.findAll({ type: 'Text', text: /^⚠ / })) as { text: string; props: { color?: string } }[]
  const all: string[] = (await textOf(ui)).split('\n')
  await ui.unmount()
  // Under the status line, before the session line.
  expect(all.indexOf(lines[0]!.text)).toBeGreaterThan(all.findIndex(l => l.includes('server current')))
  expect(all.indexOf(lines[0]!.text)).toBeLessThan(all.findIndex(l => l.startsWith('session ')))
  expect(lines.map(l => l.text)).toEqual([
    '⚠ topics not from the model (extractor regex_fallback): athenaeum may have lost its API key',
    '⚠ 1 recall step skipped over budget · latest 03:05:00',
  ])
  for (const l of lines) expect(l.props.color).toBe('yellow')
})

test('the minimised widget gets a ! marker only while a warning is active', async ($, on) => {
  await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify({ ...HEALTHY, pages: [page('x', 'pushed', { resolved: false, path: '' })] }) }).then(ui => ui.unmount())
  const warned = await $.ui.mount({ ...WIDGET, surface: 'desktop' })
  const text = await textOf(warned)
  await warned.unmount()
  expect(text.startsWith('! ')).toBe(true)
  expect(text).toContain('1 page')
})

test('a healthy widget has no ! marker', async ($, on) => {
  await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(HEALTHY) }).then(ui => ui.unmount())
  const ui = await $.ui.mount({ ...WIDGET, surface: 'desktop' })
  const text = await textOf(ui)
  await ui.unmount()
  expect(text).not.toContain('!')
  expect(text).toContain('6 pages · last turn 1 (42 tok)')
})

// --- The documented error and render paths (#11) ---

const NOT_JSON = 'athenaeum viewer --json did not print JSON'
const errorOf = (snap: ReturnType<typeof fromResult>) => (snap.ok ? null : snap.error)

test('fromResult: each failure maps to its documented message', () => {
  const cases: [{ exitCode: number; stdout: string; stderr: string }, string][] = [
    [{ exitCode: 127, stdout: '', stderr: 'sh: athenaeum: command not found\n' }, NOT_FOUND],
    [{ exitCode: 2, stdout: '', stderr: 'athenaeum: error: unrecognized arguments: --json\n' }, TOO_OLD],
    [{ exitCode: 2, stdout: '', stderr: 'athenaeum: error: something else\n' }, 'athenaeum: error: something else'],
    [{ exitCode: 1, stdout: '', stderr: 'ledger unreadable\nTraceback\n' }, 'ledger unreadable'],
    [{ exitCode: 3, stdout: '', stderr: '' }, 'athenaeum exited 3 with no message'],
    [{ exitCode: 0, stdout: 'Serving on http://127.0.0.1:8765\n', stderr: '' }, NOT_JSON],
    [{ exitCode: 0, stdout: '', stderr: '' }, NOT_JSON],
  ]
  for (const [res, expected] of cases) expect(errorOf(fromResult(res, '00:00:00'))).toBe(expected)
})

test('fromError: a missing command says not on PATH, a timeout says what happened', () => {
  for (const err of [new Error('spawn athenaeum ENOENT'), new Error('athenaeum: not found'), 'No such file or directory']) {
    expect(errorOf(fromError(err, '00:00:00'))).toBe(NOT_FOUND)
  }
  const timedOut = errorOf(fromError(new Error('process timed out after 20000 ms'), '00:00:00'))
  expect(timedOut).toContain('timed out after 20000 ms')
  expect(timedOut).not.toBe(NOT_FOUND)
})

test('exit code 127 shows the not-found message in the pane', async ($, on) => {
  const text = await panel($, on, { exitCode: 127, stderr: 'env: athenaeum: No such file or directory\n' })
  expect(text).toContain(NOT_FOUND)
})

test('stdout that is not JSON says so in the pane', async ($, on) => {
  const text = await panel($, on, { exitCode: 0, stdout: 'not json at all' })
  expect(text).toContain(NOT_JSON)
})

test('a run that times out shows the timeout in the pane', async ($, on) => {
  const text = await panel($, on, new Error('process timed out after 20000 ms'))
  expect(text).toContain('Could not read athenaeum')
  expect(text).toContain('timed out after 20000 ms')
  expect(text).not.toContain(NOT_FOUND)
})

test('the minimised widget says when nothing was pushed yet', async ($, on) => {
  await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify({ ...HEALTHY, last_turn: { present: false } }) }).then(ui => ui.unmount())
  const ui = await $.ui.mount({ ...WIDGET, surface: 'desktop' })
  const text = await textOf(ui)
  await ui.unmount()
  expect(text).toContain('6 pages · no push yet')
  expect(text).not.toContain('last turn')
})

test('a stale server is drawn yellow with both versions', async ($, on) => {
  const payload = { ...HEALTHY, server_state: { state: 'stale-server', running_version: '0.32.0', installed_version: '0.33.0' } }
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(payload) })
  const status = (await ui.find({ type: 'Text', text: /^● server stale-server$/ })) as { props: { color?: string } } | undefined
  const text = await textOf(ui)
  await ui.unmount()
  expect(status?.props.color).toBe('yellow')
  expect(text).toContain('v0.32.0 (installed 0.33.0)')
  expect(text).not.toContain('server current')
})

test('a current server is drawn green without the installed version', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(HEALTHY) })
  const status = (await ui.find({ type: 'Text', text: /^● server current$/ })) as { props: { color?: string } } | undefined
  const text = await textOf(ui)
  await ui.unmount()
  expect(status?.props.color).toBe('green')
  expect(text).not.toContain('installed')
})

test('Retry runs athenaeum again and draws the data once it succeeds', async ($: any, on: any) => {
  const argv: string[][] = []
  let answer: Run = { exitCode: 1, stderr: 'ledger locked\n' }
  mock.env(on, { HOME: '/home/test' })
  const clock = mock.clock(on)
  on('command.register', () => ({ value: { command: 'athenaeum' } }))
  on('session.start', (_: unknown, e: { readonly cwd: string }) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'sess-1' }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('process.run', (_: unknown, e: { readonly argv: readonly string[] }) => {
    argv.push([...e.argv])
    return { value: { exitCode: answer.exitCode, stdout: answer.stdout ?? '', stderr: answer.stderr ?? '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'athenaeum' })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await textOf(ui)).toContain('ledger locked')

  answer = { exitCode: 0, stdout: JSON.stringify(HEALTHY) }
  await ui.press({ key: 'retry' })
  const text = await textOf(ui)
  await ui.unmount()
  expect(argv).toHaveLength(2)
  expect(text).not.toContain('ledger locked')
  expect(text).toContain('server current')
})

test('/athenaeum closes the panel when it is already open, and runs nothing', async ($: any, on: any) => {
  const closed: string[] = []
  const argv: string[][] = []
  on('command.register', () => ({ value: { command: 'athenaeum' } }))
  on('session.start', (_: unknown, e: { readonly cwd: string }) => ({ cwd: e.cwd }))
  on('ui.panes', () => ({ value: [{ id: 'athenaeum' }] }))
  on('ui.open', () => {
    throw new Error('must not open an open panel')
  })
  on('ui.close', (_: unknown, e: { readonly id: string }) => {
    closed.push(e.id)
    return { value: undefined }
  })
  on('process.run', (_: unknown, e: { readonly argv: readonly string[] }) => {
    argv.push([...e.argv])
    return { value: { exitCode: 0, stdout: '{}', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const res = await $.command.run({ command: 'athenaeum' })
  expect(res?.text).toBe('Athenaeum panel closed.')
  expect(closed).toEqual(['athenaeum'])
  expect(argv).toHaveLength(0)
})

test('a refresh that starts while one is running does not run athenaeum again', async ($: any, on: any) => {
  const argv: string[][] = []
  let release: () => void = () => {}
  const gate = new Promise<void>(r => (release = r))
  mock.env(on, { HOME: '/home/test' })
  const clock = mock.clock(on)
  on('command.register', () => ({ value: { command: 'athenaeum' } }))
  on('session.start', (_: unknown, e: { readonly cwd: string }) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'sess-1' }))
  let open = false
  on('ui.panes', () => ({ value: open ? [{ id: 'athenaeum' }] : [] }))
  on('ui.open', () => {
    open = true
    return { value: { isPlaced: true } }
  })
  on('process.run', async (_: unknown, e: { readonly argv: readonly string[] }) => {
    argv.push([...e.argv])
    await gate // the first run is still going when the second refresh asks
    return { value: { exitCode: 0, stdout: JSON.stringify(HEALTHY), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'athenaeum' }) // starts refresh #1, which blocks on the gate
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await textOf(ui)).toContain('Loading…')
  await clock.advance(20_000) // the 20 s timer asks for refresh #2 while #1 is in flight
  release()
  await clock.settle()
  const text = await textOf(ui)
  await ui.unmount()
  expect(argv).toHaveLength(1)
  expect(text).toContain('server current')
})

// --- Why pushed / withheld near misses (#6) ---

test('fromPayload: push_turns maps athenaeum#3731 objects, and is null when absent', () => {
  const snap = fromPayload(DETAILED, '00:00:00')
  if (!snap.ok) throw new Error(snap.error)
  expect(snap.pages[0]!.pushTurns).toEqual([
    { ts: '2026-01-02T03:00:00Z', score: -7.25, rank: 2, matchedTerms: ['alpha'] },
    { ts: '2026-01-02T03:04:05Z', score: 0.3141, rank: 1, matchedTerms: null },
  ])
  expect(snap.pages[1]!.pushTurns).toBeNull()
  // A field the push record lacked is null; entries of another shape are dropped.
  const odd = fromPayload({ ...PAYLOAD, pages: [page('o', 'pushed', { push_turns: [3, { ts: '2026-01-02T03:00:00Z', score: null, rank: null }] })] }, '00:00:00')
  if (!odd.ok) throw new Error(odd.error)
  expect(odd.pages[0]!.pushTurns).toEqual([{ ts: '2026-01-02T03:00:00Z', score: null, rank: null, matchedTerms: null }])
})

test('fromPayload: last_turn.withheld maps, and both keys are null when absent', () => {
  const withheld = [{ id: 'w1', score: -1.5, reason: 'cap' }, { id: 'w2', score: null, reason: 'below_floor' }, { score: 1 }, 'junk']
  const snap = fromPayload({ ...PAYLOAD, last_turn: { ...PAYLOAD.last_turn, withheld, withheld_total: 14 } }, '00:00:00')
  if (!snap.ok) throw new Error(snap.error)
  expect(snap.lastTurn?.withheld).toEqual([{ id: 'w1', score: -1.5, reason: 'cap' }, { id: 'w2', score: null, reason: 'below_floor' }])
  expect(snap.lastTurn?.withheldTotal).toBe(14)
  const old = fromPayload(PAYLOAD, '00:00:00')
  if (!old.ok) throw new Error(old.error)
  expect(old.lastTurn?.withheld).toBeNull()
  expect(old.lastTurn?.withheldTotal).toBeNull()
})

test('whyLine: each part only when the push record had it', () => {
  const t = { ts: '2026-01-02T03:00:00Z', score: -7.25, rank: 2, matchedTerms: ['alpha', 'beta'] }
  expect(whyLine(t, null)).toBe('03:00:00 · rank 2 · score -7.25 · matched alpha, beta')
  expect(whyLine(t, { ts: '2026-01-02T03:00:00Z', topics: ['alpha', 'beta', 'gamma'] })).toBe('03:00:00 · rank 2 · score -7.25 · matched alpha, beta (2 of 3 topics)')
  expect(whyLine(t, { ts: '2026-01-02T09:00:00Z', topics: ['alpha'] })).toBe('03:00:00 · rank 2 · score -7.25 · matched alpha, beta')
  expect(whyLine({ ts: '', score: null, rank: null, matchedTerms: null }, null)).toBe('? · no topics attributed')
})

test('a page with an empty push_turns (only pulled) has no Why section', async ($, on) => {
  const payload = { ...DETAILED, pages: [page('e1', 'pulled-cold', { name: 'page-pulled', push_turns: [] })] }
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(payload) })
  await ui.press({ key: 'info-session-e1' })
  const text = await textOf(ui)
  await ui.unmount()
  expect(text).toContain('page-pulled')
  expect(text).not.toContain('Why')
})

// A last turn with three listed near misses out of 12: one resolves to a session page.
const WITHHELD = {
  ...PAYLOAD,
  last_turn: {
    ...PAYLOAD.last_turn,
    withheld: [
      { id: 'p1', score: -2.5, reason: 'cap' },
      { id: 'opaque-9', score: -1.25, reason: 'budget' },
      { id: 'opaque-10', score: 0.5, reason: 'below_floor' },
    ],
    withheld_total: 12,
  },
}

test('the Withheld list is collapsed to its total, and expands to one row per candidate', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(WITHHELD) })
  const collapsed = await textOf(ui)
  expect(collapsed).toContain('▸ Withheld 12 (top 3 listed)')
  expect(collapsed).not.toContain('opaque-9')
  await ui.press({ key: 'withheld-toggle' })
  const open = await textOf(ui)
  expect(open).toContain('▾ Withheld 12 (top 3 listed)')
  // The resolved candidate shows its name; the others their id.
  expect(open).toContain('page-pushed')
  expect(open).toMatch(/cap\s+-2\.5/)
  expect(open).toMatch(/budget\s+-1\.25/)
  expect(open).toContain('opaque-9')
  expect(open).toMatch(/below floor\s+0\.5/)
  expect(open).toContain('opaque-10')
  await ui.press({ key: 'withheld-toggle' })
  expect(await textOf(ui)).not.toContain('opaque-9')
  await ui.unmount()
})

test('a withheld candidate that resolves to a path opens like any other row; the rest are not pressable', async ($, on) => {
  const argv: string[][] = []
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(WITHHELD) }, { argvSeen: argv })
  await ui.press({ key: 'withheld-toggle' })
  expect(await ui.find({ type: 'Button', key: 'open-withheld-opaque-9' })).toBeUndefined()
  await ui.press({ key: 'open-withheld-p1' })
  await ui.unmount()
  expect(argv.at(-1)).toEqual(['open', '/wiki/p1.md'])
})

test('withheld with no total says the listed count', async ($, on) => {
  const { withheld_total: _, ...lt } = WITHHELD.last_turn
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify({ ...WITHHELD, last_turn: lt }) })
  const text = await textOf(ui)
  await ui.unmount()
  expect(text).toContain('▸ Withheld 3')
  expect(text).not.toContain('top 3 listed')
})

test('an empty withheld list says 0', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify({ ...WITHHELD, last_turn: { ...WITHHELD.last_turn, withheld: [], withheld_total: 0 } }) })
  const text = await textOf(ui)
  await ui.unmount()
  expect(text).toContain('▸ Withheld 0')
})

test('an older athenaeum without the new keys shows neither section', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify(PAYLOAD) })
  expect(await textOf(ui)).not.toContain('Withheld')
  expect(await ui.find({ type: 'Button', key: 'withheld-toggle' })).toBeUndefined()
  await ui.press({ key: 'info-session-p1' })
  const text = await textOf(ui)
  await ui.unmount()
  expect(text).toContain('/wiki/p1.md')
  expect(text).not.toContain('Why')
  expect(text).not.toContain('rank ')
})

// --- Session precision and the recent-session trend (#5) ---

// athenaeum#3733's keys (docs/reference/data-formats.md, "Session precision").
const PRECISION = {
  ...PAYLOAD,
  precision: { pushed: 7, referenced: 3, value: 3 / 7 },
  recent_precision: [
    { session_id: 's1', ts: '2026-01-01T00:00:00Z', pushed: 4, referenced: 0, value: 0 },
    { session_id: 's2', ts: '2026-01-01T01:00:00Z', pushed: 0, referenced: 0, value: null },
    { session_id: 's3', ts: '2026-01-01T02:00:00Z', pushed: 2, referenced: 1, value: 0.5 },
    { session_id: 's4', ts: '2026-01-01T03:00:00Z', pushed: 7, referenced: 3, value: 3 / 7 },
    { session_id: 's5', ts: '2026-01-01T04:00:00Z', pushed: 1, referenced: 1, value: 1 },
  ],
}

test('fromPayload: precision and recent_precision map, and are null when absent', () => {
  const snap = fromPayload(PRECISION, '00:00:00')
  if (!snap.ok) throw new Error(snap.error)
  expect(snap.precision).toEqual({ pushed: 7, referenced: 3, value: 3 / 7 })
  expect(snap.recentPrecision).toHaveLength(5)
  expect(snap.recentPrecision![0]).toEqual({ sessionId: 's1', ts: '2026-01-01T00:00:00Z', value: 0 })
  expect(snap.recentPrecision![1]!.value).toBeNull()
  const old = fromPayload(PAYLOAD, '00:00:00')
  if (!old.ok) throw new Error(old.error)
  expect(old.precision).toBeNull()
  expect(old.recentPrecision).toBeNull()
  // Null before determination; a malformed object or entry is dropped.
  const odd = fromPayload({ ...PAYLOAD, precision: null, recent_precision: ['junk', { value: 'x' }] }, '00:00:00')
  if (!odd.ok) throw new Error(odd.error)
  expect(odd.precision).toBeNull()
  expect(odd.recentPrecision).toEqual([{ sessionId: '', ts: '', value: null }])
  const bad = fromPayload({ ...PAYLOAD, precision: { value: 0.5 } }, '00:00:00')
  if (!bad.ok) throw new Error(bad.error)
  expect(bad.precision).toBeNull()
})

test('precisionText: counts and a rounded percentage, none when nothing was pushed', () => {
  expect(precisionText({ pushed: 7, referenced: 3, value: 3 / 7 })).toBe('precision 3/7 (43%)')
  expect(precisionText({ pushed: 2, referenced: 2, value: 1 })).toBe('precision 2/2 (100%)')
  expect(precisionText({ pushed: 0, referenced: 0, value: null })).toBe('precision 0/0')
})

test('median, sparkline and trendLine', () => {
  expect(median([])).toBeNull()
  expect(median([0.5, 0, 1])).toBe(0.5)
  expect(median([1, 0, 0.5, 0.25])).toBe(0.375)
  expect(sparkline([0, null, 0.5, 3 / 7, 1])).toBe('▁·▅▄█')
  const list = PRECISION.recent_precision.map(r => ({ sessionId: r.session_id, ts: r.ts, value: r.value }))
  // Median of the four sessions with a value: (3/7 + 0.5) / 2 = 46%.
  expect(trendLine(list, 60)).toBe('recent 5 · median 46% ▁·▅▄█')
  // Narrow: the newest sessions are kept.
  expect(trendLine(list, 'recent 5 · median 46% '.length + 2)).toBe('recent 5 · median 46% ▄█')
  expect(trendLine([], 60)).toBeNull()
  expect(trendLine([{ sessionId: 'a', ts: '', value: null }], 60)).toBe('recent 1 ·')
})

test('the status area shows the session precision and the recent trend', async ($, on) => {
  const text = await panel($, on, { exitCode: 0, stdout: JSON.stringify(PRECISION) })
  expect(text).toContain('precision 3/7 (43%)')
  expect(text).toContain('recent 5 · median 46% ▁·▅▄█')
})

test('before the session ends the trend still shows, without a session precision', async ($, on) => {
  const text = await panel($, on, { exitCode: 0, stdout: JSON.stringify({ ...PRECISION, has_reference_determination: false, precision: null }) })
  expect(text).not.toContain('precision ')
  expect(text).toContain('recent 5 · median 46%')
})

test('an older athenaeum without the precision keys shows neither', async ($, on) => {
  const text = await panel($, on, { exitCode: 0, stdout: JSON.stringify(PAYLOAD) })
  expect(text).not.toContain('precision')
  expect(text).not.toContain('recent ')
  expect(text).not.toContain('median')
})

test('an empty recent_precision shows no trend', async ($, on) => {
  const text = await panel($, on, { exitCode: 0, stdout: JSON.stringify({ ...PRECISION, recent_precision: [] }) })
  expect(text).toContain('precision 3/7 (43%)')
  expect(text).not.toContain('median')
  expect(text).not.toContain('recent ')
})
