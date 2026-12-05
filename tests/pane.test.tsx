import { expect, mock, test } from 'claude-code/testing'

import { fromPayload, NOT_FOUND, TOO_OLD, warnings } from '../hooks/snapshot'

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
    page('d1', 'pushed-recalled', { name: 'page-full', description: 'What the full page is about.', tier: 'core', scope: 'personal', token_cost: 77, referenced: true, push_turns: [2, 5] }),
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
  expect(text).toContain('2, 5')
})

test('a section appears only when its data is present', async ($, on) => {
  const ui = await mountPanel($, on, { exitCode: 0, stdout: JSON.stringify({ ...DETAILED, has_reference_determination: false }) })
  await ui.press({ key: 'info-session-d2' })
  const text = await textOf(ui)
  expect(text).toContain('page-bare')
  expect(text).toContain('(unresolved: no file)')
  for (const absent of ['tier', 'referenced yes', 'referenced no', 'pushed on turns', 'What the full page']) expect(text).not.toContain(absent)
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
  expect(text).toContain('2, 5')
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
