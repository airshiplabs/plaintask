// claims.test.ts - the claim field, the merge rule, and claim → sync → re-read.
//   node --experimental-strip-types --test tests/claims.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimLive, earlierClaim, formatClaim, hybridClock, isClaim, LEASE_MS, parseClaim, RENEW_WITHIN_MS, SKEW_MS, winningClaim, type HybridClock } from '../packages/core/src/claim.ts';
import { changeTask, type ClaimSync } from '../packages/core/src/commands.ts';
import { mergeTexts } from '../packages/core/src/merge.ts';
import { type FileId, type Storage, type Texts } from '../packages/core/src/folder.ts';
import { rename, tasks, parse } from '../packages/core/src/inbox.ts';

const TODAY = '2026-12-08';
const NOW = 1_700_000_000_000;
const LATER = NOW + 1_000;
const LIVE = NOW + LEASE_MS;

function texts(inbox: string, tasksFile = '', trash = ''): Texts {
  return { inbox, tasks: tasksFile, trash };
}

function fixed(ms: number, counter = 0): HybridClock {
  return { tick: () => ({ ms, counter }), observe: () => {} };
}

interface Files { inbox: string; tasks: string; trash: string }

function memory(inbox = ''): Storage & { files: Files; writes: number } {
  const files: Files = { inbox, tasks: '', trash: '' };
  let writes = 0;
  return {
    files,
    get writes() { return writes; },
    async read(file: FileId) { return files[file]; },
    async write(file: FileId, text: string) { files[file] = text; writes += 1; return false; },
    async remove(file: FileId) { files[file] = ''; },
  };
}

const claimOf = (inbox: string) => tasks(parse(inbox))[0]?.claimed;

test('a claim value is one field: agent, hybrid clock, lease end', () => {
  const claim = parseClaim('ada@1700000000000.0/' + String(LIVE));
  assert.deepEqual(claim, { agent: 'ada', ms: 1700000000000, counter: 0, expires: LIVE });
  assert.equal(formatClaim(claim!), 'ada@1700000000000.0/' + String(LIVE));
  assert.equal(parseClaim('ada@1700000000000.0/' + String(LIVE) + ' extra'), null);
  assert.equal(parseClaim('ada@01.0/2'), null, 'a leading zero is not a stamp');
  assert.equal(parseClaim('ada@1.0/2 claimed:bee@3.0/4'), null);
});

test('the earlier hybrid clock wins, and the agent id breaks a tie', () => {
  const end = 1000 + LEASE_MS;
  const ada = parseClaim('ada@1000.1/' + end)!, bee = parseClaim('bee@1000.0/' + end)!, adaLater = parseClaim('ada@1000.2/' + end)!;
  assert.equal(earlierClaim(ada, bee).agent, 'bee', 'the smaller counter wins');
  assert.equal(earlierClaim(ada, adaLater).agent, 'ada');
  assert.equal(earlierClaim(parseClaim('bee@1000.1/' + end)!, ada).agent, 'ada', 'the same stamp yields to the agent id that sorts first');
});

test('a clock inside one process never moves backward', () => {
  const clock = hybridClock();
  assert.deepEqual(clock.tick(1000), { ms: 1000, counter: 0 });
  assert.deepEqual(clock.tick(1000), { ms: 1000, counter: 1 });
  assert.deepEqual(clock.tick(500), { ms: 1000, counter: 2 }, 'a smaller millisecond does not become the stamp');
  assert.deepEqual(clock.tick(2000), { ms: 2000, counter: 0 });
});

test('merging a renewed claim keeps its later lease end in either order', () => {
  const renewedAt = NOW + LEASE_MS - RENEW_WITHIN_MS;
  const original = 'ada@' + NOW + '.0/' + LIVE;
  const renewed = 'ada@' + NOW + '.0/' + (renewedAt + LEASE_MS);
  const before = texts('- [ ] Call the tiler claimed:' + original + ' ^abc123\n');
  const after = texts('- [ ] Call the tiler claimed:' + renewed + ' ^abc123\n');
  for (const [local, remote] of [[before, after], [after, before]] as const) {
    assert.equal(mergeTexts(local, remote, renewedAt, before).inbox, after.inbox);
  }
  assert.equal(winningClaim([original, renewed], renewedAt)?.expires, renewedAt + LEASE_MS);
});

test('claims and task text merge independently, and the earliest live claim wins', () => {
  const base = texts('- [ ] Call the tiler\n');
  const renamed = texts('- [ ] Call the plumber\n');
  const claimed = texts('- [ ] Call the tiler claimed:bee@' + LATER + '.0/' + LIVE + '\n');
  const merged = mergeTexts(renamed, claimed, NOW, base);
  assert.equal(merged.inbox, '- [ ] Call the plumber claimed:bee@' + LATER + '.0/' + LIVE + '\n');
  const swapped = mergeTexts(claimed, renamed, NOW, base);
  assert.equal(swapped.inbox, merged.inbox, 'which copy is local does not change the result when the ancestor is known');

  const earlier = texts('- [ ] Call the tiler claimed:ada@' + NOW + '.0/' + LIVE + '\n');
  const later = texts('- [ ] Call the tiler claimed:bee@' + LATER + '.0/' + LIVE + '\n');
  assert.equal(mergeTexts(later, earlier, NOW).inbox, earlier.inbox);
  assert.equal(mergeTexts(earlier, later, NOW).inbox, earlier.inbox);

  const tied = texts('- [ ] Call the tiler claimed:bee@' + NOW + '.0/' + LIVE + '\n');
  const tiedAda = texts('- [ ] Call the tiler claimed:ada@' + NOW + '.0/' + LIVE + '\n');
  assert.match(mergeTexts(tied, tiedAda, NOW).inbox, /claimed:ada@/);
});

test('an expired claim is open: it loses to a live one and two expired claims leave none', () => {
  const expired = 'ada@' + (NOW - LEASE_MS) + '.0/' + NOW;
  const live = 'bee@' + LATER + '.0/' + LIVE;
  const gone = mergeTexts(texts('- [ ] Call claimed:' + expired + '\n'), texts('- [ ] Call claimed:' + expired + '\n'), LATER);
  assert.equal(gone.inbox, '- [ ] Call\n');
  const kept = mergeTexts(texts('- [ ] Call claimed:' + expired + '\n'), texts('- [ ] Call claimed:' + live + '\n'), LATER);
  assert.match(kept.inbox, /claimed:bee@/);
});

test('a rename keeps the claim', () => {
  const doc = parse('- [ ] Call the tiler claimed:ada@' + NOW + '.0/' + LIVE + ' ^abc123\n');
  const next = rename(doc, { title: 'Call the tiler', occurrence: 0 }, 'Call the plumber');
  assert.equal(tasks(next)[0]?.title, 'Call the plumber');
  assert.equal(tasks(next)[0]?.claimed, 'ada@' + NOW + '.0/' + LIVE);
});

test('claim, sync, re-read: the earlier agent owns the task and the other backs off', async () => {
  const ada = memory('- [ ] Call the tiler\n');
  const bee = memory('- [ ] Call the tiler\n');
  let published: Texts[] = [];
  let release: () => void = () => {};
  const both = new Promise<void>(resolve => { release = resolve; });
  const sync = (): ClaimSync => ({
    merge(local) {
      published.push(local);
      if (published.length === 2) release();
      return both.then(() => published.reduce((acc, next) => mergeTexts(acc, next, NOW)));
    },
  });
  const [first, second] = await Promise.all([
    changeTask(ada, 'claim', 'tiler', TODAY, null, { agent: 'ada', nowMs: NOW, clock: fixed(NOW), sync: sync() }),
    changeTask(bee, 'claim', 'tiler', TODAY, null, { agent: 'bee', nowMs: LATER, clock: fixed(LATER), sync: sync() }),
  ]);
  const owners = [first, second].filter(result => result.kind === 'done');
  const backed = [first, second].filter(result => result.kind === 'held');
  assert.equal(owners.length, 1);
  assert.equal(backed.length, 1);
  assert.equal(owners[0]?.kind === 'done' && owners[0].line, 'Claimed: Call the tiler');
  assert.equal(backed[0]?.kind === 'held' && backed[0].holder, 'ada');
  assert.match(ada.files.inbox, /claimed:ada@/);
  assert.doesNotMatch(ada.files.inbox, /claimed:bee@/);
  assert.match(bee.files.inbox, /claimed:ada@/);
  assert.doesNotMatch(bee.files.inbox, /claimed:bee@/);
});

test('a claim that cannot be a safe lease is not a live hold', () => {
  assert.equal(parseClaim('evil@0.0/9007199254740993'), null, 'a number Number cannot hold is not a stamp');
  assert.equal(isClaim('ada@' + NOW + '.1000001/' + (NOW + LEASE_MS)), false, 'the counter is bounded');
  assert.equal(isClaim('ada@' + NOW + '.0/' + NOW), false, 'an end that is not after the stamp is not a claim');
  const ahead = 'ada@' + (NOW + 300) + '.0/' + (NOW + 300 + LEASE_MS);
  assert.equal(claimLive(parseClaim(ahead)!, NOW), true, 'a stamp 300 ms ahead, with a full lease, is live');
  assert.equal(winningClaim(['ada@' + NOW + '.0/' + (NOW + LEASE_MS + SKEW_MS + 1)], NOW), null, 'an end more than the lease plus the skew ahead is not live');
  const ancient = 'ada@0.0/' + LEASE_MS;
  assert.equal(isClaim(ancient), true, 'a lease of exactly 15 minutes is a claim');
  assert.equal(winningClaim([ancient, 'bee@' + NOW + '.0/' + LIVE], NOW)?.agent, 'bee', 'a lease that ended in 1970 is not a hold');
});

test('a renewed claim stays live until its new end, however old the stamp is', async () => {
  for (const [ageMin, leftMin] of [[16, 14], [20, 10], [25, 5]] as const) {
    const stamp = NOW - ageMin * 60 * 1000;
    const expires = NOW + leftMin * 60 * 1000;
    const value = 'ada@' + stamp + '.0/' + expires;
    assert.equal(claimLive(parseClaim(value)!, NOW), true, ageMin + ' min old with ' + leftMin + ' min left');
    const store = memory('- [ ] Buy milk claimed:' + value + '\n');
    const taken = await changeTask(store, 'claim', 'milk', TODAY, null, { agent: 'bee', nowMs: NOW, clock: fixed(NOW) });
    assert.equal(taken.kind, 'held', ageMin + '/' + leftMin);
    assert.ok(store.files.inbox.includes('claimed:' + value), ageMin + '/' + leftMin);
  }
});

test('a received stamp moves a slow clock past it, so the next stamp does not win', () => {
  const slowMs = NOW - 10 * 60 * 1000;
  const clock = hybridClock();
  clock.tick(slowMs);
  const slow = texts('- [ ] Call claimed:ada@' + slowMs + '.0/' + (slowMs + LEASE_MS) + '\n');
  const fast = texts('- [ ] Call claimed:bee@' + NOW + '.0/' + LIVE + '\n');
  const merged = mergeTexts(slow, fast, NOW, undefined, clock);
  assert.match(merged.inbox, /claimed:ada@/, 'the earlier stamp still wins this merge');
  const next = clock.tick(slowMs);
  assert.equal(next.ms, NOW, 'the clock moved up to the later stamp it merged');
  assert.ok(next.counter > 0);
  const bee = parseClaim('bee@' + NOW + '.0/' + LIVE)!;
  assert.equal(earlierClaim({ agent: 'ada', ...next, expires: NOW + LEASE_MS }, bee).agent, 'bee');
});

test('claiming reads the stamps already in the folder and does not come out earlier', async () => {
  const slowMs = NOW - 10 * 60 * 1000;
  const clock = hybridClock();
  clock.tick(slowMs);
  const store = memory('- [ ] Call claimed:bee@' + NOW + '.0/' + LIVE + '\n- [ ] Write the note\n');
  const result = await changeTask(store, 'claim', 'note', TODAY, null, { agent: 'ada', nowMs: slowMs, clock });
  assert.equal(result.kind, 'done');
  const claim = parseClaim(tasks(parse(store.files.inbox)).find(task => task.title === 'Write the note')?.claimed);
  assert.ok(claim);
  assert.equal(claim.ms, NOW, 'the slow clock moved to the stamp it read');
  assert.ok(claim.counter > 0);
});

test('an expired claim can be taken, and a second claim before the renewal window writes nothing', async () => {
  const store = memory('- [ ] Call the tiler claimed:bee@' + (NOW - LEASE_MS) + '.0/' + NOW + '\n');
  const taken = await changeTask(store, 'claim', 'tiler', TODAY, null, { agent: 'ada', nowMs: LATER, clock: fixed(LATER) });
  assert.deepEqual(taken, { kind: 'done', line: 'Claimed: Call the tiler' });
  assert.match(store.files.inbox, /claimed:ada@/);
  const writes = store.writes;
  const again = await changeTask(store, 'claim', 'tiler', TODAY, null, { agent: 'ada', nowMs: LATER + 1, clock: fixed(LATER + 1) });
  assert.deepEqual(again, { kind: 'done', line: 'Claimed: Call the tiler' });
  assert.equal(store.writes, writes, 'outside the renewal window a second claim writes nothing');

  const renewAt = LATER + LEASE_MS - RENEW_WITHIN_MS;
  const renewed = await changeTask(store, 'claim', 'tiler', TODAY, null, { agent: 'ada', nowMs: renewAt, clock: fixed(renewAt) });
  assert.equal(renewed.kind, 'done');
  assert.match(store.files.inbox, new RegExp('claimed:ada@' + LATER + '\\.0/' + (renewAt + LEASE_MS)), 'a renewal keeps the original stamp');
});

test('release gives the task back, and does not take someone else\'s claim', async () => {
  const store = memory('- [ ] Call the tiler\n');
  await changeTask(store, 'claim', 'tiler', TODAY, null, { agent: 'ada', nowMs: NOW, clock: fixed(NOW) });
  const released = await changeTask(store, 'release', 'tiler', TODAY, null, { agent: 'ada', nowMs: NOW });
  assert.deepEqual(released, { kind: 'done', line: 'Released: Call the tiler' });
  assert.equal(claimOf(store.files.inbox), undefined);
  await changeTask(store, 'claim', 'tiler', TODAY, null, { agent: 'bee', nowMs: NOW, clock: fixed(NOW, 1) });
  const refused = await changeTask(store, 'release', 'tiler', TODAY, null, { agent: 'ada', nowMs: NOW });
  assert.equal(refused.kind, 'held');
  assert.match(store.files.inbox, /claimed:bee@/, 'ada\'s release wrote nothing');
});
