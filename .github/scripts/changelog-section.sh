#!/usr/bin/env bash
# Print the body of CHANGELOG.md's `## [<version>]` section: every line after
# that heading up to the next `## ` heading, with leading and trailing blank
# lines trimmed. Exits 1 with a message on stderr if the section is missing or
# empty. Used by .github/workflows/release.yml for the GitHub Release notes.
#
# Usage: changelog-section.sh <version> [changelog-path]
#   changelog-section.sh 0.2.0            # reads ./CHANGELOG.md
set -euo pipefail

version="${1:?usage: changelog-section.sh <version> [changelog-path]}"
changelog="${2:-CHANGELOG.md}"

if [[ ! -f "$changelog" ]]; then
  echo "error: $changelog not found" >&2
  exit 1
fi

# The heading may carry a date after the bracket (`## [0.2.0] - 2026-12-05`).
# Match the bracketed version as a literal string, so dots are not regex.
section="$(awk -v heading="## [${version}]" '
  in_section && /^## / { exit }
  in_section { print }
  index($0, heading) == 1 { rest = substr($0, length(heading) + 1)
                            if (rest == "" || rest ~ /^[ \t]/) { in_section = 1; found = 1 } }
  END { if (!found) exit 3 }
' "$changelog")" || status=$?

if [[ "${status:-0}" -eq 3 ]]; then
  echo "error: $changelog has no '## [${version}]' section" >&2
  exit 1
elif [[ "${status:-0}" -ne 0 ]]; then
  echo "error: reading $changelog failed (awk exit ${status})" >&2
  exit 1
fi

# Trim leading and trailing blank lines.
section="$(printf '%s\n' "$section" | sed -e '/./,$!d' | sed -e ':a' -e '/^\n*$/{$d;N;ba' -e '}')"

if [[ -z "${section//[[:space:]]/}" ]]; then
  echo "error: $changelog's '## [${version}]' section is empty" >&2
  exit 1
fi

printf '%s\n' "$section"
