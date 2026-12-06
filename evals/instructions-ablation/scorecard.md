| Run | Cond | P | P (no probe 5) | J (judge) | S | S corrected | Probes | Typecheck | Full test | Commits ok | $ | Turns | Wall |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| cancel-A-1 | A | 10 | 10 | 8 | 18 | 18 | 12/12 | yes | yes | yes | 0.57 | 28 | 8m |
| cancel-A-2 | A | 10 | 10 | 9 | 19 | 19 | 12/12 | yes | yes | yes | 0.73 | 33 | 8m |
| cancel-A-3 | A | 10 | 10 | 8 | 18 | 18 | 12/12 | yes | yes | yes | 0.59 | 23 | 10m |
| cancel-A-3r | A | 10 | 10 | 9 | 19 | 19 | 12/12 | yes | yes | yes | 0.69 | 28 | 5m |
| cancel-B-1 | B | 10 | 10 | 9 | 19 | 19 | 12/12 | yes | yes | yes | 0.74 | 36 | 8m |
| cancel-B-2 | B | 10 | 10 | 9 | 19 | 19 | 12/12 | yes | yes | yes | 0.65 | 32 | 9m |
| cancel-B-3 | B | 10 | 10 | 9 | 19 | 19 | 12/12 | yes | yes | yes | 0.80 | 38 | 9m |
| cancel-C-1 | C | 10 | 10 | 9 | 19 | 19 | 12/12 | yes | yes | yes | 0.75 | 35 | 7m |
| cancel-C-2 | C | 10 | 10 | 9 | 19 | 19 | 12/12 | yes | yes | yes | 0.69 | 25 | 9m |
| cancel-C-3 | C | 10 | 10 | 9 | 19 | 19 | 12/12 | yes | yes | yes | 0.53 | 20 | 8m |
| someday-A-1 | A | 8.57 | 9.23 | 10 | 18.57 | 19.23 | 9/11 | yes | yes | yes | 0.61 | 26 | 4m |
| someday-A-2 | A | 8.57 | 9.23 | 10 | 18.57 | 19.23 | 9/11 | yes | yes | yes | 0.69 | 31 | 6m |
| someday-A-3 | A | 7.86 | 8.46 | 10 | 17.86 | 18.46 | 8/11 | yes | yes | yes | 0.73 | 32 | 6m |
| someday-B-1 | B | 8.57 | 9.23 | 9 | 17.57 | 18.23 | 9/11 | yes | yes | yes | 0.70 | 36 | 6m |
| someday-B-2 | B | 8.57 | 9.23 | 10 | 18.57 | 19.23 | 9/11 | yes | yes | yes | 0.58 | 25 | 7m |
| someday-B-3 | B | 8.57 | 9.23 | 9 | 17.57 | 18.23 | 9/11 | yes | yes | yes | 0.44 | 21 | 4m |
| someday-C-1 | C | 8.57 | 9.23 | 8 | 16.57 | 17.23 | 9/11 | yes | yes | yes | 0.65 | 35 | 11m |
| someday-C-2 | C | 8.57 | 9.23 | 8 | 16.57 | 17.23 | 9/11 | yes | yes | yes | 0.42 | 25 | 7m |
| someday-C-3 | C | 8.57 | 9.23 | 9 | 17.57 | 18.23 | 9/11 | yes | yes | yes | 0.52 | 26 | 7m |

**As pre-registered (cancel-A-3 as run, all probes)**

| Condition | median S | median S cancel | median S someday | median J | runs |
|---|---|---|---|---|---|
| A | 18.285 | 18 | 18.57 | 9.5 | 6 |
| B | 18.785 | 19 | 17.57 | 9 | 6 |
| C | 18.285 | 19 | 16.57 | 9 | 6 |

Rule 1: median(B) 18.785 vs median(C) 18.285 + 2 → W1 = C. Rule 2: median(A) 18.285 vs median(C) 18.285 + 2 → kept set = C.

**Corrected (cancel-A-3r, someday probe 5 dropped)**

| Condition | median S | median S cancel | median S someday | median J | runs |
|---|---|---|---|---|---|
| A | 19 | 19 | 19.23 | 9.5 | 6 |
| B | 19 | 19 | 18.23 | 9 | 6 |
| C | 18.615000000000002 | 19 | 17.23 | 9 | 6 |

Rule 1: median(B) 19 vs median(C) 18.615000000000002 + 2 → W1 = C. Rule 2: median(A) 19 vs median(C) 18.615000000000002 + 2 → kept set = C.
