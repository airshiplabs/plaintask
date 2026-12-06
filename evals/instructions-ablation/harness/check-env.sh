#!/bin/bash
# check-env.sh <cond>: the condition's orphan checkout runs the same suite with the same result as the others.
c=$1; d=/home/user/.eval/envcheck-$c; rm -rf $d
git clone -q --single-branch --branch cond$c /home/user/.eval/build $d && cd $d && git remote remove origin && git checkout -q --orphan work && git -c user.name=E -c user.email=e@x commit -q --no-verify -m "chore: snapshot"
pnpm install --frozen-lockfile --offline >/dev/null 2>&1
CHROME=/home/user/.eval-harness/bin/chrome timeout 1200 pnpm test > /home/user/.eval/envcheck-$c.log 2>&1
echo "$c $(grep -E '^# (pass|fail|skipped)' /home/user/.eval/envcheck-$c.log | tr '\n' ' ') $(grep '^not ok' /home/user/.eval/envcheck-$c.log | tr '\n' ' ')"
