#!/bin/bash
# orchestrate.sh: 6 batches of 3 parallel runs (one per condition), each batch graded before the next starts.
H=/home/user/.eval-harness; log=/home/user/.eval/orchestrate.log
for rep in 1 2 3; do for task in cancel someday; do
  echo "$(date -u +%T) start batch $task rep $rep" >> $log
  for cond in A B C; do "$H/run-replicate.sh" $task $cond $rep & done; wait
  for cond in A B C; do id=$task-$cond-$rep; echo "$(date -u +%T) ran $id $(cat /home/user/.eval/out/$id/run.txt)" >> $log; done
  for cond in A B C; do "$H/grade.sh" $task-$cond-$rep >> $log 2>&1; done
  node "$H/judge.mjs" $task-A-$rep $task-B-$rep $task-C-$rep >> $log 2>&1
done; done
echo "$(date -u +%T) ALL DONE" >> $log
