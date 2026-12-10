import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROUPS, matchShortcuts } from '../apps/desktop/src/shortcuts.ts';

const does = (query: string) => matchShortcuts(query).flatMap(group => group.shortcuts.map(shortcut => shortcut.does));
const titles = (query: string) => matchShortcuts(query).map(group => group.title);

test('an empty search shows every shortcut in its group', () => {
  assert.deepEqual(matchShortcuts(''), GROUPS);
  assert.deepEqual(matchShortcuts('   '), GROUPS);
});

test('"today" finds the shortcuts that name Today', () => {
  assert.deepEqual(does('today'), ['Plan for Today, or take that plan away', 'Show Today']);
});

test('a group with no match is left out', () => {
  assert.deepEqual(titles('today'), ['On the focused task', 'Lists']);
});

test('a search ignores case', () => {
  assert.deepEqual(does('TODAY'), does('today'));
});

test('a search finds a shortcut by its key', () => {
  assert.deepEqual(does('space'), ['Complete the task']);
  assert.deepEqual(does('?'), ['Show keyboard shortcuts']);
});

test('a search finds a group\'s shortcuts by the group\'s title', () => {
  assert.deepEqual(does('lists'), ['Show Inbox', 'Show Today', 'Show Upcoming', 'Show Anytime', 'Show Trash']);
});

test('every word of a search must be in the shortcut', () => {
  assert.deepEqual(does('rename return'), ['Open the task to rename, plan or repeat it']);
  assert.deepEqual(does('rename today'), []);
});

test('the keys of a form are not listed', () => {
  assert.deepEqual(does('escape'), []);
  assert.deepEqual(does('add'), []);
});

test('a shortcut\'s hint is a word of what it does that starts with its key', () => {
  const hinted = GROUPS.flatMap(group => group.shortcuts).filter(shortcut => shortcut.hint);
  assert.deepEqual(hinted.map(shortcut => shortcut.keys[0]), ['N', 'T', 'P', 'D', 'R']);
  for (const { keys, does, hint } of hinted) {
    assert.match(does, new RegExp('\\b' + hint + '\\b'), `"${hint}" should be a word of "${does}"`);
    assert.equal(hint!.charAt(0).toUpperCase(), keys[0], `"${hint}" should start with ${keys[0]}`);
  }
});
