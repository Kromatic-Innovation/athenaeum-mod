import { expect, mock, test } from 'claude-code/testing'

import { NOT_FOUND, TOO_OLD } from '../hooks/snapshot'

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

// Opens the pane through /athenaeum with the athenaeum command answering `run` (or failing
// to start), and returns the drawing's text rows.
async function panel($: any, on: any, run: Run | Error, argvSeen: string[][] = [], setEnv = true) {
  if (setEnv) mock.env(on, { HOME: '/home/test' })
  const clock = mock.clock(on)
  on('command.register', () => ({ value: { command: 'athenaeum' } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'sess-1' }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    argvSeen.push([...e.argv])
    if (run instanceof Error) return { deny: run.message } // the call rejects, as a command that cannot start does
    return { value: { exitCode: run.exitCode, stdout: run.stdout ?? '', stderr: run.stderr ?? '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'athenaeum' })
  await clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const text = (await ui.findAll({ type: 'Text' })).map((n: { text: string }) => n.text).join('\n')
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
