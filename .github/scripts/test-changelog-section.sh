#!/usr/bin/env bash
# Checks that .github/scripts/changelog-section.sh extracts a whole release
# section when it carries a `### Repository and CI` subheading (#51): the
# extracted notes keep the user-facing subsections and the repository/CI
# subsection, and stop at the next `## ` release heading.
#
# Run by CI (the `CI Required` job). Prints one line per failed check and exits 1
# if any failed.
#
# Usage: test-changelog-section.sh
set -uo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
extract="${script_dir}/changelog-section.sh"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

fails=0
fail() {
  echo "FAIL: $*"
  fails=$((fails + 1))
}

cat > "${work}/CHANGELOG.md" <<'MD'
# Changelog

## [Unreleased]

## [9.9.9] - 2026-12-11

Summary line.

### Added

- A user-facing panel feature.

### Repository and CI

- A CI check.

## [9.9.8] - 2026-12-01

### Added

- An older feature.
MD

if ! out="$("$extract" 9.9.9 "${work}/CHANGELOG.md")"; then
  fail "changelog-section.sh exited non-zero on a section with a 'Repository and CI' subheading"
fi

for want in "Summary line." "### Added" "- A user-facing panel feature." \
  "### Repository and CI" "- A CI check."; do
  if ! grep -qxF -- "$want" <<<"$out"; then
    fail "extracted 9.9.9 notes are missing the line: $want"
  fi
done

if grep -qF -- "An older feature." <<<"$out"; then
  fail "extracted 9.9.9 notes run past the next '## ' heading"
fi

# The last line of the section is the repository/CI entry: the subsection is
# kept to the end of the section, not cut off.
if [[ "$(tail -n 1 <<<"$out")" != "- A CI check." ]]; then
  fail "extracted 9.9.9 notes do not end with the 'Repository and CI' entry"
fi

if [[ "$fails" -gt 0 ]]; then
  exit 1
fi
echo "OK: changelog-section.sh keeps the 'Repository and CI' subsection"
