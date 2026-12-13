// suggest.test.ts - what a person typing a new task or a find is offered, and how typed text reads as tokens
// (packages/core/src/suggest.ts, typedTokens in packages/core/src/inbox.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typedTokens } from '../packages/core/src/inbox.ts';
import { accept, suggestions } from '../packages/core/src/suggest.ts';

const TODAY = '2026-12-09';
const TAGS = ['errand', 'Home', 'work'];
const kinds = (text: string) => typedTokens(text, TODAY).map(token => [text.slice(token.start, token.end), token.kind, token.value]);
const offered = (text: string, caret = text.length) => suggestions(text, caret, TODAY, TAGS).items.map(item => item.insert);

test('typed text reads as fields, tags and words, with a day word as its date and a bad value marked', () => {
  assert.deepEqual(kinds('Call Sam due:tomorrow #work'), [
    ['Call', 'word', undefined], ['Sam', 'word', undefined], ['due:tomorrow', 'field', '2026-12-10'], ['#work', 'tag', undefined],
  ]);
  assert.deepEqual(kinds('when:2026-12-20 repeat:weekly'), [['when:2026-12-20', 'field', '2026-12-20'], ['repeat:weekly', 'field', 'weekly']]);
  assert.deepEqual(kinds('due:soon repeat:often'), [['due:soon', 'invalid', undefined], ['repeat:often', 'invalid', undefined]]);
  assert.deepEqual(kinds('due: 12:30'), [['due:', 'word', undefined], ['12:30', 'word', undefined]]);
});

test('a # offers the folder tags that start with what is typed, case ignored', () => {
  assert.deepEqual(offered('Buy #'), ['#errand', '#Home', '#work']);
  assert.deepEqual(offered('Buy #h'), ['#Home']);
  assert.deepEqual(offered('Buy #work'), []);
});

test('when: and due: offer day words with their dates, when: also someday, and repeat: offers rules', () => {
  const due = suggestions('Pay due:to', 10, TODAY, TAGS).items;
  assert.deepEqual(due.map(item => [item.insert, item.note]), [['due:today', 'Wed 9 Dec'], ['due:tomorrow', 'Thu 10 Dec']]);
  assert.deepEqual(offered('when:so'), ['when:someday']);
  assert.deepEqual(offered('due:so'), []);
  assert.deepEqual(offered('repeat:w'), ['repeat:weekly']);
});

test('two letters of a field name offer it; one letter or a plain word offers nothing', () => {
  assert.deepEqual(offered('Call du'), ['due:']);
  assert.deepEqual(offered('Call d'), []);
  assert.deepEqual(offered('Call Sam'), []);
  assert.deepEqual(offered('Call due:'), ['due:today', 'due:tomorrow', 'due:monday', 'due:tuesday', 'due:wednesday', 'due:thursday', 'due:friday', 'due:saturday']);
});

test('the word at the caret is the one offered for, even mid-text', () => {
  assert.deepEqual(offered('Call #w Sam', 7), ['#work']);
});

test('accepting a value adds a space after it; accepting a field name leaves the caret after its colon', () => {
  const at = suggestions('Pay due:tom rent', 11, TODAY, TAGS);
  assert.deepEqual(accept('Pay due:tom rent', at, at.items[0]!), { text: 'Pay due:tomorrow rent', caret: 17 });
  const end = suggestions('Pay #wo', 7, TODAY, TAGS);
  assert.deepEqual(accept('Pay #wo', end, end.items[0]!), { text: 'Pay #work ', caret: 10 });
  const key = suggestions('Pay du', 6, TODAY, TAGS);
  assert.deepEqual(accept('Pay du', key, key.items[0]!), { text: 'Pay due:', caret: 8 });
});
