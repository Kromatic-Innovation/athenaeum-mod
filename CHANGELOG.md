# Changelog

All notable changes to the athenaeum panel (`athenaeum-panel`) are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the
version is the one in `.claude-plugin/plugin.json`.

Starting with the release after 0.3.0, each release lists changes to the panel you
install first, under `Added`, `Changed`, `Fixed` and `Removed`. Changes to this repository
that do not change the installed panel (CI checks and workflows, release tooling, and
repository documents such as SECURITY.md and CONTRIBUTING.md) come last, under
`Repository and CI`.

## [Unreleased]

### Repository and CI

- CHANGELOG: repository and CI entries now go under their own `Repository and CI`
  subheading, after the panel changes. CONTRIBUTING.md says which entries go there, and a
  new CI step, `.github/scripts/test-changelog-section.sh`, checks that the release-notes
  extractor keeps that subheading.
  ([#51](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/51))
- `promote-main.yml` now records, in its header comment, the organization template commit
  it was copied from, and CONTRIBUTING.md says how to check the copy against it.
  ([#52](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/52))

## [0.3.0] - 2026-12-11

The panel now explains its pushes: a **Why** section in the detail view, the last turn's
withheld near misses, and each ended session's precision with a trend over recent sessions.

- **Breaking and behaviour changes:** none breaking. athenaeum 0.32.0 is still the minimum
  for the panel to run. The new Why, Withheld and precision displays need athenaeum 0.34.0
  or later, the first release that ships
  [athenaeum#3731](https://github.com/Kromatic-Innovation/athenaeum/issues/3731) and
  [athenaeum#3733](https://github.com/Kromatic-Innovation/athenaeum/issues/3733); against an
  older athenaeum they are hidden. The detail view's "pushed on turns" line is replaced by
  Why.
- **Experimental surface:** none in the panel itself. It runs on Claude Code's plugin and
  mod engine, which CI pins at Claude Code 2.1.332; a later Claude Code may change it.
- **Security-relevant changes:** a withheld page that resolves to a file can now be clicked,
  which runs the same opener as any other page (`open`, or `ATHENAEUM_OPEN_CMD`, as an
  argument list with no shell). The installed panel uses no new command, environment variable
  or credential. The new `promote-main.yml` workflow uses CI secrets in this repository only;
  the installed panel never reads them.
- **Upgrade steps:** none required. To see the new displays, upgrade athenaeum to 0.34.0 or
  later. To pin this release, install from `Kromatic-Innovation/athenaeum-mod#v0.3.0`.

### Added

- The status area shows the session's precision once it has ended (`precision 3/7 (43%)`:
  how many pushed pages the session went on to use) and a trend over recently ended
  sessions: their count, median and a sparkline. Both read athenaeum#3733's additive
  `precision` and `recent_precision` viewer keys and are hidden against an athenaeum that
  does not send them.
  ([#5](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/5))
- The detail view gains a **Why** section: one line per turn that pushed the page, with
  the time, rank, score and matched topics. The last turn gains a collapsible **Withheld**
  list of near misses, with their reason, score and total count; one that resolves to a
  file opens like any other page. Both read athenaeum#3731's additive viewer keys and are
  hidden against an athenaeum that does not send them.
  ([#6](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/6))
- SECURITY.md (how to report a vulnerability privately, and which versions get fixes)
  and CONTRIBUTING.md (the CI checks to run locally, and the local type-check).
  ([#30](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/30))
- CONTRIBUTING.md, "Releasing": the release checklist. The local `tsc` type-check is a
  required step before every release tag, because CI cannot type-check.
  ([#31](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/31))
- CI runs the release-notes extractor (`.github/scripts/changelog-section.sh`) for the
  `.claude-plugin/plugin.json` version on every pull request and push, and fails when that
  CHANGELOG section is missing or empty.
  ([#32](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/32))
- CI also runs on merge-queue batches (`merge_group`), so `develop` can require a merge
  queue: the `CI Required` check now reports on each queued batch. A new CI step,
  `.github/scripts/test-ci-workflow.sh`, fails if `ci.yml` loses that trigger, gains a
  paths filter, or reads PR-only context without a `merge_group` guard.
  ([#43](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/43))
- `.github/workflows/promote-main.yml`, a manually dispatched workflow that fast-forwards
  `main` to `develop` once `CI Required` is green on the promoted commit. It is a copy of
  the organization template in athenaeum-witness. `ci.yml` gains a `workflow_dispatch`
  trigger, which the promotion uses to run CI on `develop` when the promoted commit has no
  `CI Required` result of its own.
  ([#45](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/45))

### Changed

- `push_turns` is read as athenaeum's documented object shape (`{ts, score, rank,
  matched_terms}`) instead of a list of turn numbers, which athenaeum never sent. The
  detail view's "pushed on turns" line is replaced by Why.
  ([#6](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/6))
- README, "What an install tracks": names pinning the then-latest release (`#v0.2.0`) as the
  form for a stable setup, and drops the sentence saying a pinned install fails until the
  tag exists, since `v0.2.0` is now published. The unpinned `develop` install stays the
  lead command. ([#28](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/28))
- CHANGELOG: the 0.1.0 entry is now headed `0.1.0 (never released)` and opens by
  saying no such release exists, so it cannot be read as a published version.
  ([#33](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/33))
- README: the recall-hook setup step now gives the `UserPromptSubmit` hook configuration
  inline, and links athenaeum's hook guide at athenaeum 0.32.0 instead of its `develop`
  branch. ([#27](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/27))
- The marketplace manifest has a description, which clears `claude plugin validate`'s
  missing-marketplace-description warning. README, "Development", lists the two validator
  notes that remain expected. ([#29](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/29))

## [0.2.0] - 2026-12-05

The first tagged release. The panel now reads athenaeum through its documented
`athenaeum viewer --json` command, and gains click-to-open, a per-page detail view and
health warnings.

- **Breaking and behaviour changes:** athenaeum 0.32.0 or later is required, and
  `ATHENAEUM_BIN` replaces `ATHENAEUM_PYTHON` (see "Changed (breaking)" below). Clicking a
  page now runs a command on your machine: `open <path>` by default.
- **Experimental surface:** none in the panel itself. It runs on Claude Code's plugin and
  mod engine, which CI pins at Claude Code 2.1.332; a later Claude Code may change it.
- **Security-relevant changes:** the panel no longer imports athenaeum's Python. It runs the
  `athenaeum` executable (or `ATHENAEUM_BIN`) and, on a click, the opener (`open`, or
  `ATHENAEUM_OPEN_CMD`), each as an argument list with no shell. The file path passed to
  the opener comes from athenaeum's payload; a path that starts with `-` is passed as
  `./<path>`, so the opener cannot read it as an option.
- **Upgrade steps:** upgrade athenaeum to 0.32.0 or later. If you set `ATHENAEUM_PYTHON`,
  set `ATHENAEUM_BIN` to the `athenaeum` executable's absolute path instead. To pin this
  release, install from `Kromatic-Innovation/athenaeum-mod#v0.2.0` (README, "What an
  install tracks").

### Changed (breaking)

- **athenaeum 0.32.0 or later is required.** The panel now reads athenaeum through
  `athenaeum viewer --json`, which first shipped in athenaeum 0.32.0
  ([athenaeum#3408](https://github.com/Kromatic-Innovation/athenaeum/issues/3408)). Against
  an older athenaeum the panel shows `athenaeum is too old for this panel` instead of data.
- **The panel no longer looks up a Python interpreter.** 0.1.0 found athenaeum's Python and
  imported athenaeum's internal viewer code from it. 0.2.0 runs the documented
  `athenaeum viewer --json --session <id>` command and reads its payload (`schema_version`
  1) instead, so the panel and `athenaeum demo` read the same output.
- **`ATHENAEUM_BIN` replaces `ATHENAEUM_PYTHON`.** To use an athenaeum that is not on your
  `PATH`, set `ATHENAEUM_BIN` to the `athenaeum` executable's absolute path.
  `ATHENAEUM_PYTHON` is no longer read.

### Added

- Each failure has its own message: athenaeum not on `PATH`, athenaeum too old for
  `--json`, a payload of another schema version, output that is not JSON, and otherwise the
  first line of athenaeum's stderr.
- Click a page to open its markdown file. The panel runs `open <path>` (on macOS, your
  default app for `.md` files); `ATHENAEUM_OPEN_CMD` sets another command, for example
  `subl`. Pages athenaeum could not resolve to a file are drawn dim and cannot be clicked.
  ([#2](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/2))
- A detail view for each page. It shows the description, what the page's tag means, tier and
  scope, token cost, path, whether it was referenced, and the turns that pushed it, with
  **Open** and **Back** buttons. ([#3](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/3))
- Health warnings under the status line: topics that did not come from the model, pages
  athenaeum could not resolve, and recall steps the hook skipped for running over budget.
  The minimised widget starts with `!` while any of these is active.
  ([#4](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/4))
- CI runs `claude plugin validate .` and `claude plugin test .` on every pull request and
  push to `develop`.
- Pushing a `v*` tag publishes a GitHub Release whose notes are that version's section of
  this file, after checking the tag matches `.claude-plugin/plugin.json`.
  ([#21](https://github.com/Kromatic-Innovation/athenaeum-mod/issues/21))

## 0.1.0 (never released)

**Not a release.** No `v0.1.0` tag or release exists, and you cannot install this version;
0.2.0 is the first release. This repository was recreated from a single commit when it was
made public, so the history before 0.2.0 is not in it. This entry describes that earlier code
as of 2026-11-28, reconstructed from it, so that 0.2.0's breaking changes have something to
be measured against.

What the earlier code did:

- A side panel for athenaeum's recall in the current session: server status, the last
  turn's push, and every page pushed or pulled, each with a coloured tag. `/athenaeum`
  opens or closes it. While it is open it refreshes after every turn and every 20 seconds.
- The panel read its data by running athenaeum's own Python: `ATHENAEUM_PYTHON`, or else
  the interpreter named on the first line of the `athenaeum` script on `PATH`.

[Unreleased]: https://github.com/Kromatic-Innovation/athenaeum-mod/compare/v0.3.0...develop
[0.3.0]: https://github.com/Kromatic-Innovation/athenaeum-mod/releases/tag/v0.3.0
[0.2.0]: https://github.com/Kromatic-Innovation/athenaeum-mod/releases/tag/v0.2.0
