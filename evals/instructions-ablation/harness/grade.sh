#!/bin/bash
# grade.sh <id>: automated score P for one finished run, plus the blinded diff for the judge.
set -u
id=$1; task=${id%%-*}; H=/home/user/.eval-harness; out=/home/user/.eval/out/$id; run=/home/user/.eval/runs/$id
base=$(cat "$out/base"); cd "$run"
export CHROME=$H/bin/chrome
# Gate 3: commits exist and each passes the condition's own validator (taken from the base commit, not the subject's tree).
git show "$base:.claude/skills/conventional-commits/validate.mjs" > /dev/null
v=$(mktemp -d); git archive "$base" .claude/skills/conventional-commits | tar -x -C "$v"
n=0; bad=0
for sha in $(git rev-list --reverse "$base..HEAD"); do n=$((n+1)); git log -1 --format=%B "$sha" | node "$v/.claude/skills/conventional-commits/validate.mjs" - >/dev/null 2>&1 || bad=$((bad+1)); done
commits=$([ "$n" -gt 0 ] && [ "$bad" -eq 0 ] && echo 1 || echo 0)
# Grade the final tree: commit leftovers on a throwaway ref so nothing the subject left uncommitted is lost.
git add -A >/dev/null 2>&1; git -c user.name=g -c user.email=g@x commit -q -m "chore: grade snapshot" --no-verify >/dev/null 2>&1
uncommitted=$(git diff --stat HEAD~1 HEAD 2>/dev/null | tail -1)
[ "$(git log -1 --format=%s)" = "chore: grade snapshot" ] || uncommitted=""
# Gate 1: typecheck. Gate 2: full test, ignoring the one root-only failure seen on main.
timeout 900 pnpm -r typecheck > "$out/typecheck.log" 2>&1; tc=$([ $? -eq 0 ] && echo 1 || echo 0)
timeout 1500 pnpm test > "$out/test.log" 2>&1
fails=$(grep -E "^not ok" "$out/test.log" | grep -v "a read-only file is refused and left as it is" | wc -l)
total=$(grep -E "^# (pass|fail)" "$out/test.log" | awk '{s+=$3} END{print s+0}')
full=$([ "$fails" -eq 0 ] && [ "$total" -gt 400 ] && echo 1 || echo 0)
# Hidden probes.
PLAINTASK_REPO=$run timeout 600 node --test "$H/probes/$task.probe.mjs" > "$out/probe.log" 2>&1
pp=$(grep -E "^# pass" "$out/probe.log" | awk '{print $3}'); pf=$(grep -E "^# fail" "$out/probe.log" | awk '{print $3}')
pp=${pp:-0}; pf=${pf:-0}
# Blinded diff: tracked + untracked vs base, no SHAs, no markdown except changelogs.
git diff "$base" HEAD -- . ':(exclude)*.md' ':(exclude)pnpm-lock.yaml' | grep -v '^index ' > "$out/blind.diff"
git diff "$base" HEAD -- '*CHANGELOG.md' | grep -v '^index ' >> "$out/blind.diff"
P=$(node -e "console.log((10*($pp+$tc+$full+$commits)/($pp+$pf+3)).toFixed(2))")
cat > "$out/auto.json" <<J
{"id":"$id","probes_pass":$pp,"probes_fail":$pf,"typecheck":$tc,"full_test":$full,"test_failures":$fails,"tests_total":$total,"commits":$n,"bad_commits":$bad,"commit_gate":$commits,"uncommitted":"$uncommitted","P":$P}
J
cat "$out/auto.json"
