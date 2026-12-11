# athenaeum-mod

A Claude Code side panel for **[athenaeum](https://github.com/Kromatic-Innovation/athenaeum)**,
the knowledge memory system that pushes relevant wiki pages into every Claude Code turn.

Athenaeum's recall happens invisibly: a `UserPromptSubmit` hook injects context you never
see. `athenaeum demo` shows it in a browser tab. This mod shows the same thing in a panel
beside the chat that stays closed until you want it.

**You need athenaeum first.** This mod only displays what athenaeum records. Set it up
before installing the panel (steps below).

- [athenaeum](https://github.com/Kromatic-Innovation/athenaeum): the project, install, and MCP server
- [Passive recall via hooks](https://github.com/Kromatic-Innovation/athenaeum/blob/v0.32.0/docs/guides/sidecar.md): the per-turn recall hook this panel reports on
- [`athenaeum demo` / `athenaeum viewer`](https://github.com/Kromatic-Innovation/athenaeum/blob/develop/docs/reference/cli.md): the browser viewer this panel mirrors

## What the panel shows

For the current Claude Code session, the same data `athenaeum demo` serves:

- **Status line:** whether athenaeum's MCP server is current or running older code than
  is installed, when the panel last refreshed, and whether session-end reference
  determination has run.
- **Precision,** under the status line: once the session has ended, the share of pushed
  pages it went on to use, such as `precision 3/7 (43%)`. Below it, the trend over recently
  ended sessions: how many, their median, and one bar per session, oldest first, on a 0–100%
  scale (`·` for a session that pushed nothing), such as `recent 20 · median 41% ▃▅▁█▄…`.
  Both need an athenaeum that reports them
  ([athenaeum#3733](https://github.com/Kromatic-Innovation/athenaeum/issues/3733)); older
  versions show neither.
- **Warnings,** in yellow under the status line, for the ways recall silently degrades: the
  last turn's topics did not come from the model (athenaeum fell back to regex extraction,
  which is what happens when it loses its API key), pages athenaeum could not resolve to a
  wiki file, and recall steps the hook skipped for running over budget (shown once athenaeum
  reports them; older versions simply show nothing).
- **Last turn:** time, search backend, how topics were extracted, the topics, token cost,
  and each page pushed. Below them, a collapsed **Withheld** line gives how many candidates
  the push left out; click it for the near misses, each with its reason (`below floor`,
  `cap` or `budget`), its score and its name, or its id when athenaeum could not resolve it.
  A near miss that resolves to a file opens like any other page.
- **This session:** pushed / pulled / both counts, then every page with a coloured tag:
  - `cold` (red): pulled with no push leading to it, a recall miss
  - `used` (green): pushed, then recalled by the session
  - `crumb` (cyan): pulled through a `related:` link on a pushed page
  - `push` (blue): pushed, not taken up (neutral)
  - once the session ends, a check mark or cross for whether each page was referenced
  - click a page to open its markdown file (see Configuration), or click the `›` before it
    for its details: description, what its tag means, tier and scope, token cost, path,
    whether it was referenced, and **Why**: one line per turn that pushed it, with the time,
    its rank in that push, its score and the topics that matched it (for the last turn, also
    out of how many topics). Scores are the search backend's own and are not comparable
    across backends. Each shows only when athenaeum reports it; Why and Withheld need an
    athenaeum that records them
    ([athenaeum#3731](https://github.com/Kromatic-Innovation/athenaeum/issues/3731)). **Open** opens the file; **Back** returns to the list.
- **Minimised** (desktop app widget): one line, such as `39 pages · last turn 7 (559 tok)`,
  starting with `!` while any warning is active.

`/athenaeum` opens or closes it. It does no work while closed. While open it refreshes after
every turn and every 20 seconds.

The panel only reads. Recall itself stays in athenaeum's hook, so removing this mod changes
nothing about what Claude sees.

## Before you install: athenaeum and its recall hook

**1. Install athenaeum 0.32.0 or later.** athenaeum needs Python 3.13 or later. Its
[install guide](https://github.com/Kromatic-Innovation/athenaeum/blob/develop/docs/guides/install.md#i-want-to-install-the-package)
installs it with [uv](https://docs.astral.sh/uv/getting-started/installation/):

```bash
uv tool install --python 3.13 athenaeum
athenaeum --version
```

`athenaeum --version` must print 0.32.0 or later, the first release with
`athenaeum viewer --json`, which the panel runs. The Why, Withheld and precision displays
need 0.34.0 or later and are hidden on an older athenaeum. If you see `command not found`, run
`uv tool update-shell` once and open a new shell. The install guide also covers `pip` and the
wrong-interpreter trap. If you have no knowledge base yet, `athenaeum init` creates one at
`~/knowledge`. To update an older athenaeum, see its
[upgrading guide](https://github.com/Kromatic-Innovation/athenaeum/blob/develop/docs/guides/upgrading.md).

**2. Wire athenaeum's per-turn recall hook into Claude Code.** The panel shows data only
after this step. athenaeum does not install the hook for you. The hook is athenaeum's
`athenaeum-claude-hook` command, which the step 1 install puts on your `PATH`. Add it to the
`hooks` block of `~/.claude/settings.json`:

```json
"hooks": {
  "UserPromptSubmit": [
    {
      "matcher": "",
      "hooks": [
        {
          "type": "command",
          "command": "athenaeum-claude-hook 2>/dev/null || true",
          "timeout": 15
        }
      ]
    }
  ]
}
```

If `which athenaeum-claude-hook` finds nothing in the shell Claude Code starts from, use the
command's absolute path instead. The hook searches athenaeum's recall index and pushes
nothing until that index exists; athenaeum's
[Passive recall via hooks](https://github.com/Kromatic-Innovation/athenaeum/blob/v0.32.0/docs/guides/sidecar.md)
guide (linked at athenaeum 0.32.0, the minimum this panel supports) covers building the
index at session start and the other hooks it ships. Without the hook, athenaeum records no
pushes, and the panel opens but shows `Nothing pushed yet this session.` and no pages.

## Install

Requires Claude Code 2.1.332 or newer (the version CI tests against), and athenaeum set up as
above.

At the prompt of a terminal session:

```
/plugin install athenaeum-panel --marketplace Kromatic-Innovation/athenaeum-mod
```

Answer `y` to add the marketplace, then pick a scope (user is first).

From a shell:

```bash
claude plugin install athenaeum-panel --marketplace Kromatic-Innovation/athenaeum-mod
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then
Plugins, Add marketplace with `Kromatic-Innovation/athenaeum-mod`, then Add plugin.

### What an install tracks, and how to pin a release

These commands install from the tip of the `develop` branch, and every plugin update
follows `develop`. Every change reaches `develop` through a pull request that has to pass CI
(`claude plugin validate .` and `claude plugin test .`) before it merges.

For a stable setup, pin the latest release instead: add `#` and its tag to the marketplace
source, from a shell. The latest release is `v0.3.0`:

```bash
claude plugin install athenaeum-panel --marketplace Kromatic-Innovation/athenaeum-mod#v0.3.0
```

Updates then stay on that tag (`claude plugin marketplace list` shows the marketplace as
`Kromatic-Innovation/athenaeum-mod@v0.3.0`). Releases are the repository's
[`v*` tags](https://github.com/Kromatic-Innovation/athenaeum-mod/tags), and
[CHANGELOG.md](CHANGELOG.md) says what each one changed. This page describes `develop`, which
can be ahead of the latest release: a pinned install has only what CHANGELOG.md lists up to
its tag, not the changes under Unreleased.

To switch an existing install to a tag, or from one tag to another, remove the marketplace
first. Claude Code refuses to add it again from a different source. Removing it also removes
the panel and its saved settings. Then install again with the new tag:

```bash
claude plugin marketplace remove athenaeum-mod
claude plugin install athenaeum-panel --marketplace Kromatic-Innovation/athenaeum-mod#v0.3.0
```

### Check it works

Start a new Claude Code session, send one prompt, then run `/athenaeum`. The panel opens
beside the chat. Under **Last turn** you should see the time, the search backend and the
pages athenaeum pushed for that prompt (if nothing in your knowledge base matched it, try a
prompt about something you know is there). `/athenaeum` again closes it.

- `athenaeum not found on PATH`: step 1 did not put `athenaeum` on the `PATH` Claude Code
  sees. Set `ATHENAEUM_BIN` (see Configuration).
- `athenaeum is too old for this panel`: `athenaeum --version` is below 0.32.0. Update it.
- `Nothing pushed yet this session.`: the recall hook from step 2 is not wired, or has not
  run in this session yet.

## Configuration

The panel runs `athenaeum viewer --json`, so `athenaeum` must be on your `PATH`. To point it
at a different executable, set `ATHENAEUM_BIN` to its absolute path, for example in the `env`
block of `~/.claude/settings.json`.

Clicking a page in the panel opens its markdown file with `open`, which on macOS uses your
default app for `.md` files. `open` is a macOS command: on Linux, set `ATHENAEUM_OPEN_CMD` to
`xdg-open`, or clicks only show an error. To use another app, set `ATHENAEUM_OPEN_CMD` the
same way, for example `subl` or `code -r`: the panel splits it on spaces and adds the file's
path as the last argument (a path that starts with `-` is passed as `./<path>`). If the
command fails, the panel shows its first line of error output. Pages athenaeum could not
resolve to a file are drawn dim and cannot be clicked.

The knowledge root is athenaeum's default (`~/knowledge`).

Minimum athenaeum: 0.32.0 or later (the first release with `athenaeum viewer --json`,
[athenaeum#3408](https://github.com/Kromatic-Innovation/athenaeum/issues/3408)). Against an
older athenaeum the panel says so instead of showing data. The detail view's **Why** and
**Withheld** sections and the session precision trend need athenaeum 0.34.0 or later (the
first release with [athenaeum#3731](https://github.com/Kromatic-Innovation/athenaeum/issues/3731)
and [athenaeum#3733](https://github.com/Kromatic-Innovation/athenaeum/issues/3733)); against
an older athenaeum they are hidden.

## How it gets its data

Each refresh runs `athenaeum viewer --json --session <id>`, athenaeum's documented one-shot
output of the same payload `athenaeum demo` and `athenaeum viewer` serve, so the panel and the
browser viewer always agree. The contract (keys, `schema_version`, exit codes) is in
[athenaeum's data-formats reference](https://github.com/Kromatic-Innovation/athenaeum/blob/develop/docs/reference/data-formats.md).
It takes about 0.7 s on a 25k-page corpus.

The panel reads payload `schema_version` 1. If athenaeum prints another version, the panel
shows `athenaeum's viewer JSON is schema N; this panel reads schema 1`; if athenaeum predates
the flag it shows `athenaeum is too old for this panel`; if the command is missing it shows
`athenaeum not found on PATH`; any other failure shows the first line of athenaeum's stderr.

## Changes

What changed in each version, breaking changes first, is in [CHANGELOG.md](CHANGELOG.md).

## Development

CI runs `claude plugin validate .` and `claude plugin test .`. `claude plugin validate .`
prints `Validation passed` with two notes that are expected and do not fail it:

- `ICON_MISSING`, under its plugin directory checks: the plugin has no icon. Those checks are
  for submitting a plugin to Claude's plugin directory and do not change the validation
  result.
- `Hosts not declared` for `hooks/register.tsx`: the panel makes no network requests and
  declares no `network.hosts`. It runs local commands only (`athenaeum`, and the opener when
  you click a page).

Any other warning is new and worth a look. CI does not type-check,
because Claude Code's type declarations are not redistributable and so are not committed.
Type-check locally: loading the mod in Claude Code makes the engine write
`.claude-plugin/types/` (gitignored), then run:

```bash
npx -p typescript@5.6.3 tsc -p .
```

This local type-check is required before every release tag: see [CONTRIBUTING.md](CONTRIBUTING.md),
"Releasing".

To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see
[SECURITY.md](SECURITY.md).

## Licence

Apache-2.0, as athenaeum.
