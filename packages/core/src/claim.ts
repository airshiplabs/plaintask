// claim.ts - a task's claim: who holds it, the hybrid clock that orders two claims, and when the lease ends.
// Pure. The file format is docs/task-claims.md. Ordering never reads a clock: it compares the stamps already in the claims.

/** How long a new claim lasts. A crashed agent frees the task once this passes. A renewal sets the end this far from the renewal. */
export const LEASE_MS = 15 * 60 * 1000;
/** How far ahead of the reader a live claim's end may sit, past the lease. Covers one writer a little ahead of another. */
export const SKEW_MS = 2 * 60 * 1000;
/** A claim this agent already holds is renewed only inside this window, so running claim twice in a row writes nothing. */
export const RENEW_WITHIN_MS = 5 * 60 * 1000;

/** An agent id: a letter or digit, then letters, digits, `.`, `_` or `-`, at most 64 characters. */
export const AGENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const CLAIM = /^([A-Za-z0-9][A-Za-z0-9._-]{0,63})@([0-9]+)\.([0-9]+)\/([0-9]+)$/;
const PLAIN_INT = /^(?:0|[1-9][0-9]*)$/;
/** A counter above this is not a stamp. One process would have to tick a million times inside one millisecond. */
const MAX_COUNTER = 1_000_000;

/** A whole number that fits in a safe integer, or null. `9007199254740993` is not one: `Number` rounds it. */
function whole(raw: string): number | null {
  if (!PLAIN_INT.test(raw) || raw.length > 16) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && String(n) === raw ? n : null;
}

/** One claim, parsed. `ms` and `counter` are the hybrid logical clock. `expires` is unix milliseconds. */
export interface Claim {
  readonly agent: string;
  readonly ms: number;
  readonly counter: number;
  readonly expires: number;
}

/** True when `value` is a claim field value (docs/task-claims.md). The numbers are safe integers and the end is after
    the stamp. How far the end may sit ahead of the reader is `claimLive`'s question: a renewal keeps the original
    stamp, so the two numbers can span more than one lease. A number `Number` cannot hold is a word in the title. */
export function isClaim(value: string): boolean {
  const match = CLAIM.exec(value);
  if (!match) return false;
  const ms = whole(match[2]!), counter = whole(match[3]!), expires = whole(match[4]!);
  if (ms === null || counter === null || expires === null || counter > MAX_COUNTER) return false;
  return expires > ms;
}

/** The claim `value` names, or null when it is not a claim value. */
export function parseClaim(value: string | undefined): Claim | null {
  if (value === undefined || !isClaim(value)) return null;
  const match = CLAIM.exec(value)!;
  return { agent: match[1]!, ms: Number(match[2]), counter: Number(match[3]), expires: Number(match[4]) };
}

/** The field value for a claim, without the `claimed:` key. */
export function formatClaim(claim: Claim): string {
  return claim.agent + '@' + claim.ms + '.' + claim.counter + '/' + claim.expires;
}

/** True while `nowMs` is before the lease ends, and the end is at most one lease plus `SKEW_MS` ahead of `nowMs`.
    An equal instant has expired. The stamp is not read: it orders two live claims and nothing else, so a renewal
    that kept its original stamp stays live until the end it was given (docs/task-claims.md). */
export function claimLive(claim: Claim, nowMs: number): boolean {
  return claim.expires > nowMs && claim.expires <= nowMs + LEASE_MS + SKEW_MS;
}

/** The claim that wins: smaller hybrid clock, then agent id; the same stamp and agent keep the later lease end. */
export function earlierClaim(a: Claim, b: Claim): Claim {
  if (a.ms !== b.ms) return a.ms < b.ms ? a : b;
  if (a.counter !== b.counter) return a.counter < b.counter ? a : b;
  if (a.agent !== b.agent) return a.agent < b.agent ? a : b;
  return a.expires >= b.expires ? a : b;
}

/** The live claim that wins among `values`, or null when every claim is missing or expired. */
export function winningClaim(values: readonly (string | undefined)[], nowMs: number): Claim | null {
  let best: Claim | null = null;
  for (const value of values) {
    const claim = parseClaim(value);
    if (!claim || !claimLive(claim, nowMs)) continue;
    best = best === null ? claim : earlierClaim(best, claim);
  }
  return best;
}

/** A hybrid logical clock stamp: physical milliseconds plus a counter that moves forward when time does not. */
export interface HybridStamp { readonly ms: number; readonly counter: number }

/** A clock one process keeps. `tick` is how a new claim gets its stamp. `observe` is how a stamp read or merged
    moves this clock up to it, so a slow wall clock does not stay behind a stamp it has seen. */
export interface HybridClock {
  tick(nowMs: number): HybridStamp;
  observe(stamp: HybridStamp): void;
}

/** A clock that starts at zero. A later `nowMs` advances the physical part and resets the counter; any other `nowMs`
    keeps the physical part and adds one to the counter, so a stamp never moves backward inside one process.
    `observe` sets the clock to the later of itself and `stamp`, then adds one to the counter. */
export function hybridClock(): HybridClock {
  let ms = 0;
  let counter = 0;
  return {
    tick(nowMs: number) {
      if (nowMs > ms) { ms = nowMs; counter = 0; }
      else counter += 1;
      return { ms, counter };
    },
    observe(stamp: HybridStamp) {
      if (stamp.ms > ms) { ms = stamp.ms; counter = stamp.counter + 1; }
      else if (stamp.ms === ms) counter = Math.max(counter, stamp.counter) + 1;
      else counter += 1;
    },
  };
}

/** The agent id, or why `raw` cannot be one. */
export function agentId(raw: string): string {
  const agent = raw.trim();
  if (!AGENT.test(agent)) throw new Error('An agent name starts with a letter or a digit and then uses only letters, digits, ".", "_" and "-".');
  return agent;
}
