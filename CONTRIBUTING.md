# Contributing

Thanks for helping with the athenaeum panel. Report security problems privately, as
[SECURITY.md](SECURITY.md) says, not in an issue.

## Branches and pull requests

Open pull requests against `develop`. Every change reaches `develop` through a pull request
that has to pass CI before it merges. Add a line for your change under `## [Unreleased]` in
[CHANGELOG.md](CHANGELOG.md):

- A change to the panel people install (`hooks/`, `types/`, the plugin manifests, or the
  README's user instructions) goes under `### Added`, `### Changed`, `### Fixed` or
  `### Removed`.
- A change to this repository only (CI checks and workflows under `.github/`, release
  tooling, and repository documents such as SECURITY.md and CONTRIBUTING.md) goes under
  `### Repository and CI`, which comes last in the section.

## Checks

CI (`.github/workflows/ci.yml`, the `CI Required` check) runs these on every pull request,
push to `develop` and `main`, and merge-queue batch (`merge_group`). Run them locally before
you push:

```bash
# ci.yml still runs on merge_group, and no step reads PR-only context unguarded
.github/scripts/test-ci-workflow.sh

# The manifests parse as JSON
for f in .claude-plugin/plugin.json .claude-plugin/marketplace.json hooks/hooks.json; do
  jq -e . "$f" > /dev/null && echo "OK: $f"
done

# The CHANGELOG extractor keeps a section's `### Repository and CI` subheading
.github/scripts/test-changelog-section.sh

# CHANGELOG has a section for the plugin.json version (what release.yml extracts)
.github/scripts/changelog-section.sh "$(jq -er .version .claude-plugin/plugin.json)" CHANGELOG.md > /dev/null

# Validate the plugin, and run its tests (offline; mocked process output)
claude plugin validate .
claude plugin test .
```

CI pins Claude Code 2.1.332 (`npx --yes @anthropic-ai/claude-code@2.1.332 plugin validate .`),
so use that version to reproduce a CI result exactly. README "Development" lists the
validator notes that are expected.

## Type-check locally

CI does not type-check: Claude Code's type declarations are not redistributable, so they are
not committed. Loading the mod in Claude Code makes the engine write `.claude-plugin/types/`
(gitignored). Then run:

```bash
npx -p typescript@5.6.3 tsc -p .
```

It must finish with no errors. Run it before you open a pull request that changes
`hooks/`, `tests/` or `types/`.

## Promoting to main

`main` only moves by fast-forward to a `develop` commit. Run the **Promote Main** workflow
(`.github/workflows/promote-main.yml`) from the Actions tab: it checks that `CI Required`
is green on the commit, dispatching CI on `develop` if that commit has no result of its
own, and then fast-forwards `main`. Do not hand-edit that file: it is generated from an
organization template.

The workflow's header comment records the template it was copied from: the repository,
the file path and the commit. Only that leading header comment block may differ from the
template; everything after it must match the template at the recorded commit exactly. To
check, with read access to the template repository (it is private to the organization),
run this from the repository root, with `SHA` set to the commit in the header:

```bash
SHA=<commit from the header>
gh api "repos/Kromatic-Innovation/code-workspace-config/contents/templates/promote-main.standalone.yml?ref=$SHA" \
  -H 'Accept: application/vnd.github.raw' > /tmp/promote-main.template.yml
diff <(grep -v '^#' /tmp/promote-main.template.yml) <(grep -v '^#' .github/workflows/promote-main.yml)
```

No output means the copy matches. The `grep` drops only comments that start in the first
column, which in this workflow is the header block alone. When the workflow is re-synced
from a newer template commit, update the commit recorded in its header in the same change.

## Releasing

A release is a `v*` tag. Pushing it runs `.github/workflows/release.yml`, which checks the tag
matches `.claude-plugin/plugin.json`'s version and publishes a GitHub Release whose notes are
that version's CHANGELOG section. Before you push the tag, on the commit you will tag:

1. `.claude-plugin/plugin.json` has the new version, and CHANGELOG.md has a non-empty
   `## [X.Y.Z] - YYYY-MM-DD` section for it.
2. CI is green on that commit.
3. **The local type-check passes:** `npx -p typescript@5.6.3 tsc -p .` (see "Type-check
   locally") finishes with no errors. This is required, not optional: CI cannot type-check,
   so type drift against Claude Code's engine would otherwise ship green. Record that you
   ran it, and the Claude Code version whose types you checked against (`claude
   --version`), in the release issue or pull request.

Then tag the commit (`git tag -a vX.Y.Z <sha>`) and push the tag.
