// clock-preload.mjs - freezes Date in a Node process started with --import, before that program loads.
// The test file imports this too. It must not freeze the test process: the guard is set only on the child,
// because the test process still needs the real clock to tell that a pinned run has passed midnight.
import { applyFrozenDate, pinnedInstant } from './clock.mjs';

if (process.env.PLAINTASK_CLOCK_PRELOAD === '1') {
  const at = pinnedInstant();
  if (at !== null) applyFrozenDate(globalThis, at);
}
