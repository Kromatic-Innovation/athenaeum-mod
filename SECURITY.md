# Security policy

## Supported versions

The athenaeum panel (`athenaeum-panel`) is pre-1.0. Security fixes go to the latest release
only, as a new release; older releases are not patched. Fixes land on `develop` first, and an
install that follows `develop` (the default, see README "What an install tracks") gets them
as soon as they merge.

| Version | Security fixes |
| --- | --- |
| Latest release (the newest [`v*` tag](https://github.com/Kromatic-Innovation/athenaeum-mod/tags)) and `develop` | Yes |
| Any older release | No |

## Reporting a vulnerability

Report it privately. Do **not** open a public GitHub issue for a security problem.

- Use GitHub's private vulnerability reporting: the **Report a vulnerability** button on
  this repository's [Security tab](https://github.com/Kromatic-Innovation/athenaeum-mod/security).
- Or email **open-source@kromatic.com** with the subject prefix `[athenaeum-mod security]`.

Include what the problem is and its impact, how to reproduce it, and the version or commit
you found it in. Reports are acknowledged as soon as practical. The panel is maintained on a
best-effort basis, so there is no guaranteed response or fix time.

A vulnerability in athenaeum itself belongs to
[athenaeum's security policy](https://github.com/Kromatic-Innovation/athenaeum/blob/develop/SECURITY.md).

## Scope

The panel runs inside Claude Code and reads only. Security-relevant areas:

- **Processes it starts.** It runs the `athenaeum` executable (or `ATHENAEUM_BIN`) and, when
  you click a page, the opener (`open`, or `ATHENAEUM_OPEN_CMD`). Each runs as an argument
  list with no shell. Command or argument injection through these is in scope.
- **Paths from athenaeum's payload.** The file path passed to the opener comes from
  athenaeum's output; a path that starts with `-` is passed as `./<path>` so the opener
  cannot read it as an option. A path that escapes this is in scope.
- **Rendering athenaeum's output** in the panel.

The repository's own workflows (`.github/workflows/`) use CI secrets to promote and release
the repository. The installed panel never reads them.
