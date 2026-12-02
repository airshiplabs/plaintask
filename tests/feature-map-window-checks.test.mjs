// feature-map-window-checks.test.mjs - each feature file in docs/feature-map has one "Seen in the built app's window"
// row per sub-feature, in the order of its "Sub-features" list, with a Last seen of a YYYY-MM-DD date or never.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const featureMap = new URL('../docs/feature-map/', import.meta.url);
const HEADING = "Seen in the built app's window";
const HEADER = '| Sub-feature | Last seen | Build | Not seen |';

function section(markdown, title) {
  return markdown.split(/^## /m).find((s) => s.startsWith(`${title}\n`)) ?? null;
}

function isDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

function windowCheckProblems(markdown) {
  const ids = [...(section(markdown, 'Sub-features') ?? '').matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]);
  const seen = section(markdown, HEADING);
  if (seen === null) return [`no "## ${HEADING}" section`];
  const lines = seen.split('\n').filter((line) => line.startsWith('|'));
  if (lines[0] !== HEADER) return [`the table header is not "${HEADER}"`];
  const problems = [];
  const rows = lines.slice(2).map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
  const rowIds = [];
  for (const [subFeature, lastSeen] of rows) {
    const id = /^`([^`]+)`$/.exec(subFeature)?.[1] ?? subFeature;
    rowIds.push(id);
    if (!ids.includes(id)) problems.push(`row ${id} is not in the Sub-features list`);
    if (lastSeen !== 'never' && !isDate(lastSeen)) problems.push(`row ${id}: Last seen "${lastSeen}" is neither a YYYY-MM-DD date nor never`);
  }
  for (const id of ids) if (!rowIds.includes(id)) problems.push(`sub-feature ${id} has no row`);
  if (problems.length === 0 && rowIds.join() !== ids.join()) problems.push('the rows are not in the order of the Sub-features list');
  return problems;
}

const fixture = (rows) => [
  '# A', '', '## Sub-features', '', '- `a-one` does one.', '- `a-two` does two.', '',
  `## ${HEADING}`, '', HEADER, '| --- | --- | --- | --- |', ...rows, '',
].join('\n');

test('every feature file has a window-check row per sub-feature', () => {
  const files = readdirSync(featureMap).filter((f) => f.endsWith('.md') && f !== 'README.md');
  assert.equal(files.length, 15);
  for (const file of files) {
    assert.deepEqual(windowCheckProblems(readFileSync(new URL(file, featureMap), 'utf8')), [], file);
  }
});

test('a well-formed table has no problems', () => {
  assert.deepEqual(windowCheckProblems(fixture(['| `a-one` | 2026-12-01 | ad-hoc, `abc1234` | the window in front |', '| `a-two` | never | | |'])), []);
});

test('a sub-feature with no row fails', () => {
  assert.deepEqual(windowCheckProblems(fixture(['| `a-one` | never | | |'])), ['sub-feature a-two has no row']);
});

test('a row whose id is not a sub-feature fails', () => {
  assert.deepEqual(
    windowCheckProblems(fixture(['| `a-one` | never | | |', '| `a-two` | never | | |', '| `a-three` | never | | |'])),
    ['row a-three is not in the Sub-features list'],
  );
});

test('a Last seen that is neither a date nor never fails', () => {
  assert.deepEqual(
    windowCheckProblems(fixture(['| `a-one` | yesterday | | |', '| `a-two` | 2026-13-01 | | |'])),
    ['row a-one: Last seen "yesterday" is neither a YYYY-MM-DD date nor never', 'row a-two: Last seen "2026-13-01" is neither a YYYY-MM-DD date nor never'],
  );
});

test('rows out of order fail', () => {
  assert.deepEqual(windowCheckProblems(fixture(['| `a-two` | never | | |', '| `a-one` | never | | |'])), ['the rows are not in the order of the Sub-features list']);
});
