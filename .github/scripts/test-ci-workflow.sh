#!/usr/bin/env bash
# Checks that .github/workflows/ci.yml, which produces the required `CI Required`
# check, still works under a merge queue on develop (#43) and can be dispatched
# by promote-main.yml (#45):
#
#   1. its `on:` block triggers on `merge_group` with `types: [checks_requested]`;
#   2. its `on:` block has no `paths:` / `paths-ignore:` filter, so the check
#      always reports;
#   3. every step that reads PR-only context (github.head_ref, github.base_ref,
#      github.event.pull_request.*, github.event.number) is guarded with
#      `github.event_name != 'merge_group'`, since that context is empty on a
#      merge_group event;
#   4. no `concurrency:` group is keyed on PR-only context, so queue batches
#      do not cancel each other;
#   5. the `CI Required` job has no `needs:`, so a skipped dependency cannot
#      turn it green or leave it unreported;
#   6. its `on:` block keeps a `workflow_dispatch` trigger: promote-main.yml
#      dispatches CI on develop when the promoted commit has no `CI Required`
#      result of its own (#45).
#
# Run by CI (the `CI Required` job). Prints one line per failed check and exits 1
# if any failed.
#
# Usage: test-ci-workflow.sh [workflow-path]
#   test-ci-workflow.sh                       # checks .github/workflows/ci.yml
set -uo pipefail

ci_yml="${1:-.github/workflows/ci.yml}"
if [[ ! -f "$ci_yml" ]]; then
  echo "error: $ci_yml not found" >&2
  exit 1
fi

fails=0
fail() {
  echo "FAIL: $*"
  fails=$((fails + 1))
}

# PR-only expressions: empty or wrong on a merge_group event.
pr_only='github\.head_ref|github\.base_ref|github\.event\.pull_request|github\.event\.number'
guard="github.event_name != 'merge_group'"

# The top-level `on:` block, comments dropped.
on_block="$(awk '/^on:/{f=1;next} f&&/^[^ #]/{exit} f' "$ci_yml" | sed 's/#.*//')"

# 1. merge_group trigger with types: [checks_requested]
if ! grep -qE '^  merge_group:' <<<"$on_block"; then
  fail "the on: block has no merge_group trigger"
elif ! awk '/^  merge_group:/{f=1;next} f&&/^  [a-z_]+:/{exit} f' <<<"$on_block" \
  | grep -qE 'types:[[:space:]]*\[[[:space:]]*checks_requested[[:space:]]*\]'; then
  fail "the merge_group trigger must declare types: [checks_requested]"
fi

# 2. no trigger-level paths filter
if grep -qE '^[[:space:]]+paths(-ignore)?:' <<<"$on_block"; then
  fail "the on: block must not use a paths filter (CI Required must always report)"
fi

# 3. steps reading PR-only context are guarded. A step runs from its `- ` line
# at step indentation to the next one, or the end of the job.
while IFS= read -r step; do
  [[ -n "$step" ]] || continue
  fail "step '$step' reads PR-only context without the guard: if: $guard"
done < <(awk -v pr="$pr_only" -v guard="$guard" '
  function flush() {
    if (inStep && body ~ pr && index(body, guard) == 0) print name
    inStep = 0; body = ""; name = ""
  }
  /^      - / { flush(); inStep = 1; name = $0; sub(/^      - (name:[[:space:]]*)?/, "", name) }
  /^  [^ ]/ || /^    [^ ]/ { flush(); next }
  inStep { line = $0; sub(/#.*/, "", line); body = body "\n" line }
  END { flush() }
' "$ci_yml")

# 4. no concurrency group keyed on PR-only context
if awk '/^[[:space:]]*concurrency:/{f=1; ind=match($0,/[^ ]/); print; next}
        f { if (match($0,/[^ ]/) <= ind && $0 !~ /^[[:space:]]*$/) f=0; else print }' "$ci_yml" \
  | sed 's/#.*//' | grep -qE "$pr_only"; then
  fail "a concurrency group is keyed on PR-only context; key it on github.ref instead"
fi

# 5. the CI Required job has no needs:
job="$(awk '/^  [A-Za-z0-9_-]+:[[:space:]]*$/{if (f) exit; buf=""; injob=1}
            injob{buf=buf $0 "\n"}
            injob && /^    name:[[:space:]]*CI Required[[:space:]]*$/{f=1}
            END{if (f) printf "%s", buf}' "$ci_yml")"
if [[ -z "$job" ]]; then
  fail "no job named 'CI Required' found"
elif grep -qE '^    needs:' <<<"$job"; then
  fail "the CI Required job must not use needs: (a skipped dependency would decide its result)"
fi

# 6. workflow_dispatch trigger, used by promote-main.yml
if ! grep -qE '^  workflow_dispatch:' <<<"$on_block"; then
  fail "the on: block has no workflow_dispatch trigger (promote-main.yml dispatches CI with it)"
fi

if ((fails > 0)); then
  echo "$fails check(s) failed for $ci_yml"
  exit 1
fi
echo "OK: $ci_yml runs on merge_group, is queue-safe and can be dispatched"
