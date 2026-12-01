// qa-checklist.test.mjs - every sub-feature id the release QA checklist names exists in the feature file its row names.
//   node --test qa-checklist.test.mjs     (run from this directory)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const repo = new URL('../../../../', import.meta.url);
const checklistPath = '.claude/skills/release/assets/qa-checklist.md';
const featureMapDir = 'docs/feature-map/';

const codeSpans = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

function checklistRows(markdown) {
  return markdown.split('\n')
    .filter((line) => /^\|\s*\d+\s*\|/.test(line))
    .map((line) => {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      return { row: cells[0], files: codeSpans(cells[2]), ids: codeSpans(cells[3]) };
    });
}

function subFeatureIds(markdown) {
  const section = markdown.split(/^## /m).find((s) => s.startsWith('Sub-features\n')) ?? '';
  return new Set([...section.matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]));
}

function staleIds(checklist, readFeatureFile) {
  const problems = [];
  for (const { row, files, ids } of checklistRows(checklist)) {
    const known = new Set();
    for (const file of files) {
      const text = readFeatureFile(file);
      if (text === null) problems.push(`row ${row}: feature file ${file} does not exist`);
      else for (const id of subFeatureIds(text)) known.add(id);
    }
    for (const id of ids) {
      if (!known.has(id)) problems.push(`row ${row}: ${id} is not a sub-feature of ${files.join(', ')}`);
    }
  }
  return problems;
}

function readFeatureFile(file) {
  try {
    return readFileSync(new URL(featureMapDir + file, repo), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

test('every sub-feature id in the release QA checklist exists in its feature file', () => {
  const checklist = readFileSync(new URL(checklistPath, repo), 'utf8');
  assert.ok(checklistRows(checklist).length > 0, `${checklistPath} has no checklist rows`);
  assert.deepEqual(staleIds(checklist, readFeatureFile), []);
});

test('staleIds names a renamed id, its row and its feature file', () => {
  const checklist = [
    '| # | Flow | Feature file | Sub-features | Tier |',
    '| --- | --- | --- | --- | --- |',
    '| 1 | Add | `a.md` | `add-save`, `add-old-name` | page |',
    '| 2 | Both | `a.md`, `b.md` | `add-save`, `b-tick` | window |',
    '| 3 | Gone | `gone.md` | `x` | page |',
  ].join('\n');
  const files = {
    'a.md': '# A\n\n## Sub-features\n\n- `add-save` saves.\n\n## Driving it\n\n- **`add-old-name`.** not a sub-feature\n',
    'b.md': '# B\n\n## Sub-features\n\n- `b-tick` ticks.\n',
  };
  assert.deepEqual(staleIds(checklist, (f) => files[f] ?? null), [
    'row 1: add-old-name is not a sub-feature of a.md',
    'row 3: feature file gone.md does not exist',
    'row 3: x is not a sub-feature of gone.md',
  ]);
});
