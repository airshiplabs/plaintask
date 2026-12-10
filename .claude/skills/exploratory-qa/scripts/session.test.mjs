// session.test.mjs - the demo pace in session.mjs. No browser: the times and the toast poll are pure functions of PACE.
//   node --test .claude/skills/exploratory-qa/scripts/session.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  PACE, TOAST_LIFE_MS, finalPadMs, holdToastTimer, idleMs, keyLabel, leadInMs, resultHoldMs, stepWaitMs, subtitleOverflow, subtitleTimeMs,
  typeDelayMs, typeMsPerChar, typingOverBudget, videoEncodeArgs, waitForToastText, wordCount,
} from './session.mjs';

const TOAST = 'Moved to Upcoming · Wed, Dec 16: Renew passport';

test('the passport toast message is 8 words and holds 3.8 s', () => {
  assert.equal(wordCount(TOAST), 8);
  assert.equal(resultHoldMs(wordCount(TOAST)), 3800);
  assert.equal(wordCount(TOAST + '\nShow'), 9);
});

test('a toast that appears after the step sets the hold', async () => {
  const subtitle = 'Press Return to save it.';
  let now = 0;
  let shown = '';
  const toast = await waitForToastText(async () => shown, {
    now: () => now,
    sleep: async (ms) => {
      now += ms;
      if (now >= 50) shown = TOAST;
    },
  });
  assert.equal(toast, TOAST);
  assert.equal(wordCount(toast), 8);
  assert.equal(stepWaitMs(subtitle, wordCount(toast)), 3800);
  assert.equal(stepWaitMs(subtitle), 2750);
  assert.ok(now >= 50 && now < PACE.TOAST_APPEAR, now);

  let absent = 0;
  const missed = await waitForToastText(async () => '', {
    now: () => absent,
    sleep: async (ms) => { absent += ms; },
  });
  assert.equal(missed, '');
  assert.equal(absent, PACE.TOAST_APPEAR);
  assert.equal(stepWaitMs(subtitle, wordCount(missed || subtitle)), 2750);

  const source = readFileSync(new URL('./session.mjs', import.meta.url), 'utf8');
  const finish = source.slice(source.indexOf('const readToastMessage'), source.indexOf('const beforeGesture'));
  assert.match(finish, /\[data-toasts\] \.pt-toast > span/);
  assert.ok(finish.indexOf('if (!recording || !acted)') < finish.indexOf('waitForToastText('));
  assert.ok(finish.includes('forcedWords == null'));
});

test('a recording pauses the toast life so Show outlasts the hold', () => {
  const calls = [];
  const real = (fn, ms, ...args) => { calls.push({ fn, ms, args }); return calls.length; };
  const close = () => {};
  const leave = () => {};
  const paused = holdToastTimer(real, () => true);
  assert.equal(paused(close, TOAST_LIFE_MS), 0);
  assert.equal(calls.length, 0);
  assert.equal(paused(leave, 220), 1);
  assert.equal(calls[0].ms, 220);
  assert.equal(resultHoldMs(8), 3800);
  const running = holdToastTimer(real, () => false);
  assert.equal(running(close, TOAST_LIFE_MS), 2);
  assert.equal(calls[1].ms, TOAST_LIFE_MS);

  const source = readFileSync(new URL('./session.mjs', import.meta.url), 'utf8');
  const open = source.slice(source.indexOf('await page.goto'), source.indexOf('const onDisk'));
  assert.ok(open.indexOf('if (recording)') < open.indexOf('TOAST_LIFE_MS'));
  const bundle = readFileSync(new URL('../../../../packages/design-system/components/bundle.js', import.meta.url), 'utf8');
  assert.match(bundle, /setTimeout\(close, 5000\)/);
  assert.equal(TOAST_LIFE_MS, 5000);
});

test('result hold and subtitle time clamp, and the step waits for the longer one', () => {
  assert.equal(resultHoldMs(0), 1500);
  assert.equal(resultHoldMs(100), 6000);
  assert.equal(subtitleTimeMs(''), 1500);
  assert.equal(subtitleTimeMs('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'), 7000);
  assert.equal(stepWaitMs(TOAST, wordCount(TOAST)), Math.max(resultHoldMs(8), subtitleTimeMs(TOAST)));
  assert.equal(stepWaitMs('Tick it', 8), Math.max(resultHoldMs(8), subtitleTimeMs('Tick it')));
});

test('a pace multiplier scales the holds and the dead-air cap', () => {
  assert.equal(resultHoldMs(8, 1.25), 3800 * 1.25);
  assert.equal(resultHoldMs(8, 0.8), 3800 * 0.8);
  assert.equal(idleMs(PACE.ORIENT_PAUSE, 1), 1000);
  assert.equal(idleMs(10_000, 1), PACE.MAX_DEAD_AIR);
  assert.equal(idleMs(10_000, 0.8), PACE.MAX_DEAD_AIR * 0.8);
});

test('the subtitle lead is inside the orient pause, not added to it', () => {
  assert.equal(leadInMs(), PACE.ORIENT_PAUSE);
  assert.ok(leadInMs() < PACE.ORIENT_PAUSE + PACE.SUBTITLE_LEAD);
  assert.equal(leadInMs(1.25), 1250);
});

test('the final hold does not stack on a longer result hold', () => {
  assert.equal(finalPadMs(3800), 0);
  assert.equal(finalPadMs(1500), 1500);
  assert.equal(finalPadMs(0), PACE.FINAL_HOLD);
});

test('typing stays between 80 and 180 ms per character', () => {
  assert.equal(typeMsPerChar('a'), 180);
  assert.equal(typeMsPerChar('a'.repeat(20)), 175);
  assert.equal(typeMsPerChar('a'.repeat(100)), PACE.TYPE_MS_MIN);
  for (const roll of [0, 0.5, 1]) {
    const delay = typeDelayMs('a'.repeat(100), () => roll);
    assert.ok(delay >= PACE.TYPE_MS_MIN && delay <= PACE.TYPE_MS_MAX, delay);
  }
  assert.equal(typeDelayMs('a'.repeat(100), () => 0, 0.8), PACE.TYPE_MS_MIN);
  assert.equal(typingOverBudget('a'.repeat(43)), false);
  assert.equal(typingOverBudget('a'.repeat(44)), true);
});

test('a subtitle is at most 2 lines of 42 characters', () => {
  assert.equal(subtitleOverflow('Buy milk'), false);
  assert.equal(subtitleOverflow('a'.repeat(43)), true);
  assert.equal(subtitleOverflow('one\ntwo\nthree'), true);
});

test('the mp4 encode does not speed the recording or trim it', () => {
  const args = videoEncodeArgs('in.webm', 'out.mp4');
  assert.equal(args.includes('setpts'), false);
  assert.equal(args.includes('-ss'), false);
  assert.equal(args.includes('-t'), false);
  assert.equal(args.some(arg => /atempo|setpts|fps=/.test(arg)), false);
  assert.ok(args.includes('libx264'));
});

test('PACE is the only place the numbers live', () => {
  const source = readFileSync(new URL('./session.mjs', import.meta.url), 'utf8');
  assert.match(source, /export const PACE = Object\.freeze/);
  assert.equal(PACE.MULTIPLIER, 1);
  assert.equal(PACE.READ_S_PER_WORD, 0.35);
  assert.equal(PACE.CURSOR_GLIDE, 600);
  assert.ok(PACE.CURSOR_GLIDE < 1100);
  assert.ok(PACE.CLICK_RING >= 100 && PACE.CLICK_RING <= 500);
});

test('a key press shows as the glyphs a screencast tool draws', () => {
  assert.equal(keyLabel('Meta+n'), '⌘N');
  assert.equal(keyLabel('Meta+Shift+z'), '⌘⇧Z');
  assert.equal(keyLabel('ControlOrMeta+a'), '⌘A');
  assert.equal(keyLabel('Enter'), '↩');
  assert.equal(keyLabel('Escape'), '⎋');
  assert.equal(keyLabel('Shift+ArrowDown'), '⇧↓');
  assert.equal(keyLabel('Meta++'), '⌘+');
  assert.equal(keyLabel('a'), 'a');
  assert.equal(keyLabel('F5'), 'F5');
});
