// Opens a page's markdown file in the operator's default app. `open` (macOS Launch Services)
// by default; ATHENAEUM_OPEN_CMD overrides it, split on whitespace (`subl`, `code -r`).
import type { EngineInterface } from 'claude-code'

export const DEFAULT_OPEN_CMD = ['open']

// The opener's argv prefix from the env value: the default when unset or blank.
export function openCmd(env: string | undefined | null): string[] {
  const parts = (env ?? '').trim().split(/\s+/).filter(Boolean)
  return parts.length ? parts : DEFAULT_OPEN_CMD
}

// The path as the opener's last argument. A path that starts with `-` would be read as an
// option by `open`, `subl` or `code`, so it is made relative to the current directory instead.
export function pathArg(path: string): string {
  return path.startsWith('-') ? `./${path}` : path
}

// The first line of what went wrong, for a toast.
export function openFailure(res: { exitCode: number; stderr: string }, cmd: string): string {
  const line = res.stderr.trim().split('\n')[0]
  return line || `${cmd} exited ${res.exitCode} with no message`
}

export async function openPage($: EngineInterface, path: string): Promise<void> {
  const cmd = openCmd(await $.env.get('ATHENAEUM_OPEN_CMD'))
  try {
    const res = await $.process.run([...cmd, pathArg(path)], { timeoutMs: 10_000 })
    if (res.exitCode !== 0) $.ui.toast(`Could not open ${path}: ${openFailure(res, cmd[0] ?? 'open')}`)
  } catch (err) {
    $.ui.toast(`Could not open ${path}: ${String(err).trim().split('\n')[0]}`)
  }
}
