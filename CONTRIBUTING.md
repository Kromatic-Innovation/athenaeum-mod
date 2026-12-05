# Contributing

Thanks for helping with the athenaeum panel. Report security problems privately, as
[SECURITY.md](SECURITY.md) says, not in an issue.

## Branches and pull requests

Open pull requests against `develop`. Every change reaches `develop` through a pull request
that has to pass CI before it merges. Add a line for your change under `## [Unreleased]` in
[CHANGELOG.md](CHANGELOG.md).

## Checks

CI (`.github/workflows/ci.yml`, the `CI Required` check) runs these on every pull request and
push to `develop` and `main`. Run them locally before you push:

```bash
# The manifests parse as JSON
for f in .claude-plugin/plugin.json .claude-plugin/marketplace.json hooks/hooks.json; do
  jq -e . "$f" > /dev/null && echo "OK: $f"
done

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
