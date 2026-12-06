# Deviations from PREREGISTRATION.md

1. Someday probe 5 ("not in today, upcoming or anytime") contradicts main, where a someday task is in Anytime. It is a
   probe bug. The scorecard reports the pre-registered score and a corrected score without probe 5.
2. 04:28 UTC: while running the repo's own test suite outside the eval, `pkill -f "node --test"` killed a test run inside
   cancel-A-3 (its tool result reads "Exit code 144"). B-3 and C-3 transcripts show no kill. Decided before seeing any
   cancel-A-3 grade: cancel-A-3 is re-run fresh after the orchestrator ends (as cancel-A-3r) and that run is the scored
   one; the interrupted run is reported beside it.
