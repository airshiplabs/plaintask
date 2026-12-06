#!/bin/bash
# Run only in a disposable container: subjects run with --dangerously-skip-permissions and can reach the whole machine.
# run-replicate.sh <task> <cond> <rep>: one fresh, isolated subject run. Writes /home/user/.eval/runs/<id>/.
set -u
task=$1; cond=$2; rep=$3; id="$task-$cond-$rep"
H=/home/user/.eval-harness; out=/home/user/.eval/out/$id; run=/home/user/.eval/runs/$id
rm -rf "$run" "$out"; mkdir -p "$out" /home/user/.eval/runs
git clone -q --single-branch --branch "cond$cond" /home/user/.eval/build "$run" || exit 1
cd "$run" && git remote remove origin
git config user.name "Eval Agent"; git config user.email "eval@example.invalid"
# One root commit with the condition's tree: no history holds the text another condition removed.
git checkout -q --orphan work && git commit -q --no-verify -m "chore: snapshot" && git branch -D "cond$cond" -q
git reflog expire --expire=now --all && git gc -q --prune=now
[ "$(git rev-list --all | wc -l)" = 1 ] || { echo "history leak" >&2; exit 1; }
pnpm install --frozen-lockfile --offline > "$out/install.log" 2>&1 || { echo "install failed" >> "$out/install.log"; }
git rev-parse HEAD > "$out/base"
start=$(date +%s)
env -u CLAUDE_ADDITIONAL_DIRECTORIES -u CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD \
  PATH="$H/stubs:$PATH" CHROME="$H/bin/chrome" \
  timeout 3600 claude -p "$(cat "$H/tasks/$task.txt")" \
    --model claude-sonnet-5-5 --dangerously-skip-permissions --max-budget-usd 15 \
    --output-format stream-json --verbose > "$out/transcript.jsonl" 2> "$out/stderr.log"
echo "exit=$? seconds=$(( $(date +%s) - start ))" > "$out/run.txt"
