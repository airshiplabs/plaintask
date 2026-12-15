// inbox.test.ts - the task file rules (packages/core/src/inbox.ts): what counts as a task, what its fields and tags are,
// and that the app's edits (complete, reopen, rename, plan, add) change nothing else in a file a person also edits by hand.
//   node --experimental-strip-types --test "tests/*.test.ts"      (pnpm test:perf runs the speed budget)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimLive, parseClaim } from '../packages/core/src/claim.ts';
import { append, complete, metadataEditOverwrites, metadataOverwrites, parse, put, rename, reopen, resolveTypedWhen, serialize, setRef, setRepeat, setWhen, take, tasks, titleOf } from '../packages/core/src/inbox.ts';

const titles = (text: string) => tasks(parse(text)).map(t => (t.done ? 'x ' : '. ') + t.title);
/** the positions at which two strings of the same length differ */
const TODAY = '2026-11-30';
const first = (text: string) => { const doc = parse(text); return { doc, task: tasks(doc)[0]! }; };

const PROJECT_FILE = [
  '---', 'area: Home', 'tags:', '- [ ] not a task, a YAML list item', '---', '',
  '# Kitchen renovation', '', 'Notes about the tiler.', '',
  '- [ ] Order floor tiles due:2026-11-28 #call', '  - [ ] Measure the hallway', '- [x] Call the tiler', '* [ ] Star bullet', '',
  '## Later', '- [ ] Paint the ceiling', '',
].join('\n');
const BOM_FRONT_MATTER = '﻿---\narea: Home\n- [ ] in the front matter\n---\n- [ ] Shown\n';

test('a file comes back byte for byte after parse and serialize, whatever is in it', () => {
  const files = {
    'an empty file': '',
    'one line with no newline at the end': '- [ ] Buy milk',
    'a project file with front matter, headings, prose and checklist items': PROJECT_FILE,
    'Windows line endings': '# Inbox\r\n\r\n- [ ] One\r\n- [x] Two\r\n',
    'mixed line endings': '- [ ] One\r\n- [ ] Two\n- [ ] Three\r\n',
    'a byte order mark': '﻿- [ ] One\n',
    'blank lines only': '\n\n\n',
    'accents written as two code points': '- [ ] Café run\n',
  };
  for (const [what, text] of Object.entries(files)) assert.equal(serialize(parse(text)), text, what + ' changed');
});

test('a task is a "- [ ]" or "- [x]" line that starts at the left margin and has a title', () => {
  assert.deepEqual(titles('- [ ] Open\n- [x] Done\n- [X] Done too\n'), ['. Open', 'x Done', 'x Done too']);
  assert.deepEqual(titles('-[ ] no space\n- [] no gap\n- [ ]\n- [ ]   \n  - [ ] indented\n* [ ] star\n+ [ ] plus\n1. [ ] numbered\n'), [],
    'none of these lines is a task, so the app shows none of them');
  assert.deepEqual(titles('- [ ] Order floor tiles due:2026-11-28 #call\n'), ['. Order floor tiles'], 'the title is the words, without fields and tags');
  assert.deepEqual(titles('- [ ] when:2026-11-30 #call\n- [ ] ^abc123\n'), [], 'a line with no words has no title, so it is not a task');
  assert.deepEqual(titles('﻿- [ ] First line after a byte order mark\n'), ['. First line after a byte order mark']);
});

test('lines inside the front matter at the top of a file are never tasks', () => {
  assert.deepEqual(titles(PROJECT_FILE), ['. Order floor tiles', 'x Call the tiler', '. Paint the ceiling']);
  assert.deepEqual(titles('---\n- [ ] Buy milk\n- [ ] Call the tiler\n'), ['. Buy milk', '. Call the tiler'], 'a first line of --- with no closing --- is a rule, not front matter');
  assert.deepEqual(titles('# Inbox\n---\n- [ ] after a rule, not front matter\n'), ['. after a rule, not front matter']);
  assert.deepEqual(titles(BOM_FRONT_MATTER), ['. Shown'], 'a byte order mark before the first --- still opens front matter');
});

test('lines inside a fenced code block or an HTML comment are never tasks, and cannot be ticked', () => {
  const inbox = '# Inbox\n\n- [ ] Real task\n\nHow to write a task:\n\n```md\n- [ ] example syntax\n```\n\n<!--\n- [ ] commented out\n-->\n';
  assert.deepEqual(titles(inbox), ['. Real task']);
  assert.throws(() => complete(parse(inbox), { title: 'example syntax', occurrence: 0 }, TODAY), /example syntax/, 'a line in a code block is not a task the app can tick');
  assert.deepEqual(titles('~~~\n- [ ] in a tilde fence\n~~~\n- [ ] after it\n'), ['. after it']);
  assert.deepEqual(titles('````\n```\n- [ ] a shorter fence does not close a longer one\n~~~~\n````\n- [ ] after it\n'), ['. after it']);
  assert.deepEqual(titles('  ```js\n- [ ] in a fence indented up to three spaces\n  ```  \n- [ ] after a closing fence with trailing space\n'), ['. after a closing fence with trailing space']);
  assert.deepEqual(titles('    ```\n- [ ] four spaces in is not a fence\n'), ['. four spaces in is not a fence']);
  assert.deepEqual(titles('``` a`b\n- [ ] a backtick fence\'s info string has no backtick, so that line is not a fence\n'), ['. a backtick fence\'s info string has no backtick, so that line is not a fence']);
  assert.deepEqual(titles('   ```\n- [ ] in a fence indented three spaces\n```\n- [ ] after it\n'), ['. after it']);
  assert.deepEqual(titles('```\n- [ ] in\n`````\n- [ ] after a longer closing fence\n'), ['. after a longer closing fence']);
  assert.deepEqual(titles('```\n~~~\n- [ ] a tilde fence does not close a backtick one\n```\n'), []);
  assert.deepEqual(titles('~~~\n```\n- [ ] a backtick fence does not close a tilde one\n~~~\n'), []);
  assert.deepEqual(titles('```\n- [ ] in\n``` js\n- [ ] still in: a closing fence has no info string\n```\n'), []);
  assert.deepEqual(titles('<!-- one line -->\n- [ ] after a one-line comment\n'), ['. after a one-line comment']);
  assert.deepEqual(titles('<!-- starts\n- [ ] inside\nends -->\n- [ ] after it\n'), ['. after it']);
  assert.deepEqual(titles('   <!-- indented three spaces\n- [ ] inside\n-->\n- [ ] after it\n'), ['. after it']);
  assert.deepEqual(titles('    <!-- four spaces in is not a comment\n- [ ] not hidden\n-->\n'), ['. not hidden']);
  assert.deepEqual(titles('Text <!--\n- [ ] after a comment that does not start the line\n-->\n'), ['. after a comment that does not start the line']);
  assert.deepEqual(titles('```\n<!--\n```\n- [ ] a comment inside a code block is code\n'), ['. a comment inside a code block is code']);
  assert.deepEqual(titles('<!--\n```\n-->\n- [ ] a fence inside a comment is comment\n'), ['. a fence inside a comment is comment']);
});

test('a code block or comment that never closes hides nothing, so a stray fence cannot hide tasks or a task the app adds', () => {
  assert.deepEqual(titles('```\n- [ ] below a fence that never closes\n'), ['. below a fence that never closes']);
  assert.deepEqual(titles('````\n- [ ] one\n```\n- [ ] a shorter fence does not close it, so it never closes\n'), ['. one', '. a shorter fence does not close it, so it never closes']);
  assert.deepEqual(titles('<!--\n- [ ] below a comment that never closes\n'), ['. below a comment that never closes']);
  for (const text of ['```\n- [ ] One\n', '<!--\n- [ ] One\n']) {
    assert.deepEqual(titles(serialize(append(parse(text), 'New one'))), ['. One', '. New one'], 'the added task should be listed');
  }
});

test('ticking, renaming or adding a task never changes which lines are tasks, so a held id stays on its line', () => {
  // Undo holds a ticked task's id for 5 s, across rereads; a later edit must not move that id to another line.
  const doc = parse('<!--\n- [x] Buy milk done:2026-11-30\n- [ ] Rename me\n- [ ] Buy milk\n');
  const [held, renameMe] = tasks(doc);
  const renamed = rename(doc, renameMe!.id, 'a --> b');
  assert.deepEqual(titles(serialize(renamed)), ['x Buy milk', '. a --> b', '. Buy milk'], 'a task line holding "-->" does not close the comment above it');
  assert.equal(serialize(reopen(renamed, held!.id)), '<!--\n- [ ] Buy milk\n- [ ] a --> b\n- [ ] Buy milk\n', 'undo should untick the line it ticked');
  assert.deepEqual(titles(serialize(append(parse('<!--\n- [ ] One\n'), 'x --> y'))), ['. One', '. x --> y'], 'an added task holding "-->" does not close a comment either');
});

test('a task line reads as fields, tags, an id and words, and the title is the words', () => {
  const read = (content: string) => { const { id, done, ...rest } = first('- [ ] ' + content + '\n').task; return rest; };
  const cases: [string, string, object][] = [
    ['a date', 'Call when:2026-12-01', { title: 'Call', when: '2026-12-01', tags: [] }],
    ['a date-time', 'Call when:2026-11-24T18:00', { title: 'Call', when: '2026-11-24T18:00', tags: [] }],
    ['someday', 'Call when:someday', { title: 'Call', when: 'someday', tags: [] }],
    ['a due date', 'Pay due:2026-11-28', { title: 'Pay', due: '2026-11-28', tags: [] }],
    ['fields anywhere in the line', 'when:2026-12-01 Call due:2026-12-02 the tiler', { title: 'Call the tiler', when: '2026-12-01', due: '2026-12-02', tags: [] }],
    ['a quoted value', 'Call when:"2026-12-01"', { title: 'Call', when: '2026-12-01', tags: [] }],
    ['done and cancelled are fields, not words', 'Water done:2026-11-30 cancelled:2026-11-30', { title: 'Water', tags: [] }],
    ['a repeat every n units', 'Water repeat:2w', { title: 'Water', repeat: '2w', tags: [] }],
    ['a named repeat', 'Water repeat:monthly', { title: 'Water', repeat: 'monthly', tags: [] }],
    ['a repeat after completion', 'Water repeat:after-10d', { title: 'Water', repeat: 'after-10d', tags: [] }],
    ['a repeat rule the format does not have is a word', 'Water repeat:hourly repeat:0d repeat:after-w', { title: 'Water repeat:hourly repeat:0d repeat:after-w', tags: [] }],
    ['a key the format does not have is a word', 'See http://example.com ratio:3 at 10:30', { title: 'See http://example.com ratio:3 at 10:30', tags: [] }],
    ['a value that is not a date is a word', 'Call when:tomorrow due:2026-13-01 due:2026-02-30', { title: 'Call when:tomorrow due:2026-13-01 due:2026-02-30', tags: [] }],
    ['a time that does not exist is a word', 'Call when:2026-12-01T24:00', { title: 'Call when:2026-12-01T24:00', tags: [] }],
    ['a due with a time is a word', 'Pay due:2026-11-28T09:00', { title: 'Pay due:2026-11-28T09:00', tags: [] }],
    ['the second of a repeated key is a word', 'Call when:2026-12-01 when:2026-12-05', { title: 'Call when:2026-12-05', when: '2026-12-01', tags: [] }],
    ['an unclosed quote is a word', 'Call when:"2026-12-01', { title: 'Call when:"2026-12-01', tags: [] }],
    ['tags', 'Ring #call #Work/calls #büro_2', { title: 'Ring', tags: ['call', 'Work/calls', 'büro_2'] }],
    ['a tag needs a letter', 'Issue #1 # #', { title: 'Issue #1 # #', tags: [] }],
    ['an id is the last token', 'Buy milk ^abc123', { title: 'Buy milk', tags: [], ref: 'abc123' }],
    ['an id elsewhere is a word', 'Buy ^abc123 milk', { title: 'Buy ^abc123 milk', tags: [] }],
    ['an id with a capital is a word', 'Buy milk ^ABC', { title: 'Buy milk ^ABC', tags: [] }],
    ['runs of spaces and tabs join as one space', '  Buy \t oat   milk  ', { title: 'Buy oat milk', tags: [] }],
  ];
  for (const [what, content, expected] of cases) assert.deepEqual(read(content), expected, what);
});

test('a task keeps its id when its fields change, because its title does not', () => {
  const { doc, task } = first('- [ ] Buy milk\n');
  const planned = setWhen(doc, task.id, TODAY);
  assert.deepEqual(tasks(planned)[0]!.id, task.id);
  assert.deepEqual(tasks(complete(planned, task.id, TODAY))[0]!.id, task.id);
});

test('completing a task writes x and done:<today> after its last token that is not an id, and nothing else', () => {
  const done = (text: string) => { const { doc, task } = first(text); return serialize(complete(doc, task.id, TODAY)); };
  assert.equal(done('- [ ] Buy milk\n'), '- [x] Buy milk done:2026-11-30\n');
  assert.equal(done('- [ ] Buy milk #shop ^abc123\n'), '- [x] Buy milk #shop done:2026-11-30 ^abc123\n', 'the id stays last');
  assert.equal(done('- [ ] Buy milk  \n'), '- [x] Buy milk done:2026-11-30  \n', 'space at the end of the line stays');
  assert.equal(done('- [ ] Buy milk done:2026-01-01\n'), '- [x] Buy milk done:2026-11-30\n', 'a done date left on an open task is changed in place');
  assert.equal(done(PROJECT_FILE), PROJECT_FILE.replace('- [ ] Order floor tiles due:2026-11-28 #call', '- [x] Order floor tiles due:2026-11-28 #call done:2026-11-30'));
  assert.equal(done(PROJECT_FILE.replaceAll('\n', '\r\n')), PROJECT_FILE.replace('- [ ] Order floor tiles due:2026-11-28 #call', '- [x] Order floor tiles due:2026-11-28 #call done:2026-11-30').replaceAll('\n', '\r\n'));
  assert.equal(done(BOM_FRONT_MATTER), BOM_FRONT_MATTER.replace('- [ ] Shown', '- [x] Shown done:2026-11-30'));
  assert.equal(done('﻿- [ ] One'), '﻿- [x] One done:2026-11-30', 'a byte order mark and a missing final newline stay');
  const { doc, task } = first('- [x] Buy milk done:2026-11-01\n');
  assert.equal(complete(doc, task.id, TODAY), doc, 'a task that is already done is left as it is');
});

test('setting a repeat writes the field in place, or after the last token that is not an id, and removing it drops only it', () => {
  const set = (text: string, rule: string | null) => { const { doc, task } = first(text); return serialize(setRepeat(doc, task.id, rule)); };
  assert.equal(set('- [ ] Water ^abc123\n', 'weekly'), '- [ ] Water repeat:weekly ^abc123\n');
  assert.equal(set('- [ ] Water repeat:weekly #home\n', 'after-2w'), '- [ ] Water repeat:after-2w #home\n');
  assert.equal(set('- [ ] Water repeat:weekly #home\r\n', null), '- [ ] Water #home\r\n');
  assert.equal(set('- [ ] Water\n', null), '- [ ] Water\n');  assert.equal(set('- [ ] Gym when:2026-12-03 due:2026-12-04 #fit\n', 'weekly@mon'), '- [ ] Gym when:2026-12-07 due:2026-12-08 #fit repeat:weekly@mon\n', 'a rule with named days moves when to its first named day');
  assert.equal(set('- [ ] Gym when:2026-12-07\n', 'weekly@mon,thu'), '- [ ] Gym when:2026-12-07 repeat:weekly@mon,thu\n', 'a when on a named day stays');
  assert.equal(set('- [ ] Gym\n', 'weekly@mon'), '- [ ] Gym repeat:weekly@mon\n', 'a task with no when gets none');
  assert.equal(titleOf('Gym repeat:weekly@mon,thu repeat:daily@mon'), 'Gym repeat:daily@mon', 'a rule outside the grammar is a word');
});

test('completing a repeating task closes it without its repeat and writes the next open copy under its lines', () => {
  const done = (text: string) => { const { doc, task } = first(text); return serialize(complete(doc, task.id, TODAY, 'next01')); };
  assert.equal(done('- [ ] Water when:2026-11-30 repeat:weekly #home\n- [ ] Other\n'),
    '- [x] Water when:2026-11-30 #home done:2026-11-30\n- [ ] Water when:2026-12-07 repeat:weekly #home ^next01\n- [ ] Other\n');
  assert.equal(done('- [ ] Pay due:2026-11-28 when:2026-11-27 repeat:after-1m ^old123\n'),
    '- [x] Pay due:2026-11-28 when:2026-11-27 done:2026-11-30 ^old123\n- [ ] Pay due:2026-12-31 when:2026-12-30 repeat:after-1m ^next01\n');
  assert.equal(done('- [ ] Stretch repeat:daily'), '- [x] Stretch done:2026-11-30\n- [ ] Stretch repeat:daily when:2026-12-01 ^next01\n', 'a task with no when gets one, and its line is ended first');
  assert.equal(done('- [ ] Clean when:2026-11-30 repeat:2w\n  - [x] Sink\n\n  Use the blue cloth.\n  - [ ] Floor\n# Later\n'),
    '- [x] Clean when:2026-11-30 done:2026-11-30\n  - [x] Sink\n\n  Use the blue cloth.\n  - [ ] Floor\n' +
    '- [ ] Clean when:2026-12-14 repeat:2w ^next01\n  - [ ] Sink\n\n  Use the blue cloth.\n  - [ ] Floor\n# Later\n', 'checklist items and notes come along, opened');
  assert.equal(done('\uFEFF- [ ] Water when:2026-11-30 repeat:weekly\r\n'), '\uFEFF- [x] Water when:2026-11-30 done:2026-11-30\r\n- [ ] Water when:2026-12-07 repeat:weekly ^next01\r\n');
  const { doc, task } = first('- [ ] Water repeat:weekly\n');
  assert.throws(() => complete(doc, task.id, TODAY), /id/, 'a repeating task needs an id for its next copy');
});

test('a repeating task writes its next copy without the completed task\'s claim', () => {
  const claim = 'ada@1700000000000.0/1700000900000';
  for (const field of ['claimed:' + claim, 'claimed:"' + claim + '"']) {
    const { doc, task } = first('- [ ] Water repeat:daily ' + field + ' ^old123\n');
    const [closed, next] = tasks(complete(doc, task.id, TODAY, 'next01'));
    assert.equal(closed?.claimed, claim);
    assert.equal(next?.ref, 'next01');
    assert.equal(next?.claimed, undefined);
    assert.equal(next?.repeat, 'daily');
  }
});

test('a repeating task keeps literal claim and id tokens in its title without giving them a hold', () => {
  const firstClaim = 'ada@1700000000000.0/1700000900000';
  const titleClaim = 'bee@1700000000001.0/1700000900000';
  for (const line of [
    '- [ ] Water repeat:daily claimed:' + firstClaim + ' claimed:' + titleClaim + ' ^old123\n',
    '- [ ] Water repeat:daily ^bed-2 claimed:' + firstClaim + '\n',
  ]) {
    const { doc, task } = first(line);
    const next = tasks(complete(doc, task.id, TODAY, 'next01'))[1];
    assert.equal(next?.title, task.title);
    const claim = parseClaim(next?.claimed);
    assert.ok(claim === null || !claimLive(claim, 1700000000002));
    assert.equal(next?.ref, 'next01');
  }
});

test('completing a repeating task with an end counts its times down, and the last one closes with no copy', () => {
  const done = (text: string) => { const { doc, task } = first(text); return serialize(complete(doc, task.id, TODAY, 'next01')); };
  assert.equal(done('- [ ] Pill when:2026-11-30 repeat:daily/3x #med\n'), '- [x] Pill when:2026-11-30 #med done:2026-11-30\n- [ ] Pill when:2026-12-01 repeat:daily/2x #med ^next01\n');
  assert.equal(done('- [ ] Pill when:2026-11-30 repeat:daily/1x #med\n- [ ] Other\n'), '- [x] Pill when:2026-11-30 #med done:2026-11-30\n- [ ] Other\n', 'the last time');
  assert.equal(done('- [ ] Physio when:2026-11-30 repeat:weekly/until-2026-12-07\n'),
    '- [x] Physio when:2026-11-30 done:2026-11-30\n- [ ] Physio when:2026-12-07 repeat:weekly/until-2026-12-07 ^next01\n', 'a copy on the end date is written');
  assert.equal(done('- [ ] Physio when:2026-11-30 repeat:weekly/until-2026-12-06\n  - [x] Stretch\n'), '- [x] Physio when:2026-11-30 done:2026-11-30\n  - [x] Stretch\n', 'a copy past the end date is not');
  assert.equal(done('- [ ] Cast repeat:after-10d/until-2026-12-09'), '- [x] Cast done:2026-11-30', 'an end with no newline after the line');
  const { doc, task } = first('- [ ] Pill repeat:daily/1x\n');
  assert.equal(serialize(complete(doc, task.id, TODAY)), '- [x] Pill done:2026-11-30\n', 'the last time needs no id');
  assert.deepEqual(tasks(parse('- [ ] Pill repeat:daily/5x\n'))[0]!.repeat, 'daily/5x');
  assert.equal(titleOf('Pill repeat:daily/0x'), 'Pill repeat:daily/0x', 'an end outside the grammar makes the rule a word');
});

test('reopening a task writes a space and removes done and cancelled, so completing then reopening restores the file', () => {
  for (const text of [PROJECT_FILE, PROJECT_FILE.replaceAll('\n', '\r\n'), '﻿- [ ] Order floor tiles due:2026-11-28 #call ^abc123', BOM_FRONT_MATTER, '- [ ] Buy milk  \n']) {
    const { doc, task } = first(text);
    assert.equal(serialize(reopen(complete(doc, task.id, TODAY), task.id)), text);
  }
  const back = (text: string) => { const { doc, task } = first(text); return serialize(reopen(doc, task.id)); };
  assert.equal(back('- [X] Done\n'), '- [ ] Done\n', 'a capital X becomes a space');
  assert.equal(back('- [x] Call cancelled:2026-11-29 #call\n'), '- [ ] Call #call\n');
  assert.equal(back('- [x] done:2026-11-29 Call\n'), '- [ ] Call\n', 'a field written first goes with the space after it');
  const { doc, task } = first('- [ ] Buy milk done:2026-11-01\n');
  assert.equal(reopen(doc, task.id), doc, 'an open task is left as it is, with a done date a person left on it');
});

test('planning a task writes its when field in place, or after its last token that is not an id, and unplanning removes it', () => {
  const plan = (text: string, when: string | null) => { const { doc, task } = first(text); return serialize(setWhen(doc, task.id, when)); };
  assert.equal(plan('- [ ] Buy milk\n', TODAY), '- [ ] Buy milk when:2026-11-30\n');
  assert.equal(plan('- [ ] Buy milk #shop ^abc123\n', TODAY), '- [ ] Buy milk #shop when:2026-11-30 ^abc123\n');
  assert.equal(plan('- [ ] Buy when:2026-12-12 milk\n', TODAY), '- [ ] Buy when:2026-11-30 milk\n', 'an existing when is changed where it is');
  assert.equal(plan('- [ ] Buy when:someday milk\n', TODAY), '- [ ] Buy when:2026-11-30 milk\n');
  assert.equal(plan('- [ ] Buy milk when:2026-11-30 due:2026-12-01\n', null), '- [ ] Buy milk due:2026-12-01\n');
  assert.equal(plan('- [ ] Buy milk\n', null), '- [ ] Buy milk\n', 'a task with no when is left as it is');
  assert.equal(plan(plan('- [ ] Buy milk\r\n', TODAY), null), '- [ ] Buy milk\r\n', 'planning then unplanning restores the file');
  assert.equal(plan('- [x] Buy milk done:2026-11-29\n', TODAY), '- [x] Buy milk done:2026-11-29 when:2026-11-30\n', 'a done task keeps its tick');
});

test('a task gets an id as its last token once, and keeps the one it has', () => {
  const ref = (text: string) => { const { doc, task } = first(text); return serialize(setRef(doc, task.id, 'k3x9ab')); };
  assert.equal(ref('- [ ] Buy milk when:2026-11-30 #shop\n'), '- [ ] Buy milk when:2026-11-30 #shop ^k3x9ab\n');
  assert.equal(ref('- [ ] Buy milk  \n'), '- [ ] Buy milk ^k3x9ab  \n', 'space at the end of the line stays');
  assert.equal(ref('- [ ] Buy milk ^abc123\n'), '- [ ] Buy milk ^abc123\n');
  assert.equal(first(ref('- [ ] Buy milk\n')).task.ref, 'k3x9ab');
});

test('taking a task out of a file takes the lines that belong to it and leaves every other line', () => {
  const file = '# Inbox\n\n- [ ] Buy milk\n  - [ ] oat\n\n  a note\n\n- [ ] Call mum\nProse.\n- [ ] Buy milk\n';
  const doc = parse(file), [milk, mum, again] = tasks(doc);
  const taken = take(doc, milk!.id);
  assert.equal(serialize(taken.lines), '- [ ] Buy milk\n  - [ ] oat\n\n  a note\n', 'indented lines and the blank line between them belong to the task');
  assert.equal(serialize(taken.doc), '# Inbox\n\n\n- [ ] Call mum\nProse.\n- [ ] Buy milk\n', 'the blank line before the next task stays');
  assert.deepEqual(taken.place, { before: { title: 'Call mum', occurrence: 0 }, gap: 1 });
  assert.equal(serialize(put(taken.doc, taken.lines, taken.place)), file, 'put back where it was, above the blank line and the task that followed it');

  const second = take(doc, again!.id);
  assert.equal(serialize(second.lines), '- [ ] Buy milk\n');
  assert.equal(second.place, null, 'the last task has none after it');
  assert.equal(serialize(put(second.doc, second.lines, second.place)), file, 'the last task goes back to the end');

  const middle = take(doc, mum!.id);
  assert.equal(serialize(middle.lines), '- [ ] Call mum\n', 'a line at the left margin does not belong to the task above it');
  assert.deepEqual(middle.place, { before: { title: 'Buy milk', occurrence: 1 }, gap: 1 }, 'the task that followed is named as the file without the taken one names it');
  assert.equal(serialize(put(middle.doc, middle.lines, middle.place)), file, 'put back above the prose that followed it');
  assert.throws(() => take(parse('- [ ] Something else\n'), milk!.id), /Buy milk/);
});

test('putting a task into a file uses that file\'s line endings and never joins two lines', () => {
  const lines = parse('- [ ] Buy milk\n  a note\n');
  assert.equal(serialize(put(parse(''), lines, null)), '- [ ] Buy milk\n  a note\n', 'into an empty file');
  assert.equal(serialize(put(parse('# Tasks\r\n- [ ] One\r\n'), lines, null)), '# Tasks\r\n- [ ] One\r\n- [ ] Buy milk\r\n  a note\r\n');
  assert.equal(serialize(put(parse('- [ ] One'), lines, null)), '- [ ] One\n- [ ] Buy milk\n  a note\n', 'after a last line that had no newline');
  assert.equal(serialize(put(parse('- [ ] One\n'), parse('- [ ] Two'), null)), '- [ ] One\n- [ ] Two\n', 'a taken last line with no newline gets one');
  assert.equal(serialize(put(parse('- [ ] One\n'), lines, { before: { title: 'Gone', occurrence: 0 }, gap: 0 })), '- [ ] One\n- [ ] Buy milk\n  a note\n', 'at the end when the task to go above is gone');
});

test('a byte order mark stays at the start of the file when its first task is taken or a task is put above it', () => {
  const doc = parse('\uFEFF- [ ] One\n- [ ] Two\n');
  const taken = take(doc, tasks(doc)[0]!.id);
  assert.equal(serialize(taken.lines), '- [ ] One\n');
  assert.equal(serialize(taken.doc), '\uFEFF- [ ] Two\n');
  assert.equal(serialize(put(taken.doc, taken.lines, taken.place)), '\uFEFF- [ ] One\n- [ ] Two\n');
  const only = take(parse('\uFEFF- [ ] One'), { title: 'One', occurrence: 0 });
  assert.equal(serialize(only.doc), '\uFEFF');
});

test('two tasks with the same title are told apart by their order in the file', () => {
  const text = '- [ ] Water plants\n- [ ] Call mum\n- [ ] Water plants\n';
  const doc = parse(text);
  const [, , second] = tasks(doc);
  assert.equal(serialize(complete(doc, second!.id, TODAY)), '- [ ] Water plants\n- [ ] Call mum\n- [x] Water plants done:2026-11-30\n', 'ticking the second of two same-named tasks should tick the second line');
  const [firstAgain, , secondAgain] = tasks(complete(doc, second!.id, TODAY));
  assert.deepEqual([firstAgain!.id, secondAgain!.id], [tasks(doc)[0]!.id, second!.id], 'a task keeps its id when it is ticked');
});

test('a task keeps its id when someone adds lines above it in another editor', () => {
  const before = parse('- [ ] Buy milk\n');
  const id = tasks(before)[0]!.id;
  const after = parse('# Inbox\n\n- [ ] Something new\n- [ ] Buy milk\n');
  assert.equal(serialize(complete(after, id, TODAY)), '# Inbox\n\n- [ ] Something new\n- [x] Buy milk done:2026-11-30\n');
});

test('ticking a task that is no longer in the file fails and names the task', () => {
  const id = tasks(parse('- [ ] Buy milk\n'))[0]!.id;
  assert.throws(() => complete(parse('- [ ] Something else\n'), id, TODAY), /Buy milk/);
  assert.throws(() => reopen(parse('- [ ] Something else\n'), id), /Buy milk/);
  assert.throws(() => setWhen(parse('- [ ] Something else\n'), id, TODAY), /Buy milk/);
});

test('a new task goes on its own line at the end of the file, in the file\'s own line endings', () => {
  const add = (text: string, title: string) => serialize(append(parse(text), title));
  assert.equal(add('', 'Buy milk'), '- [ ] Buy milk\n', 'into an empty file');
  assert.equal(add('- [ ] One\n', 'Two'), '- [ ] One\n- [ ] Two\n');
  assert.equal(add('- [ ] One', 'Two'), '- [ ] One\n- [ ] Two\n', 'after a last line that had no newline');
  assert.equal(add('# Inbox\r\n- [ ] One\r\n', 'Two'), '# Inbox\r\n- [ ] One\r\n- [ ] Two\r\n', 'into a file with Windows line endings');
  assert.equal(add('- [ ] One\r\n- [ ] Two', 'Three'), '- [ ] One\r\n- [ ] Two\r\n- [ ] Three\r\n');
  assert.equal(add(PROJECT_FILE, 'Buy grout'), PROJECT_FILE + '- [ ] Buy grout\n', 'everything already in the file stays as it was');
});

test('a new task\'s title is one line with no space around it, and a blank title is refused', () => {
  const add = (title: string) => serialize(append(parse(''), title));
  assert.equal(add('  Buy milk  '), '- [ ] Buy milk\n');
  assert.equal(add('Buy milk\nand eggs\r\n'), '- [ ] Buy milk and eggs\n', 'a pasted line break becomes a space, so one task stays one line');
  assert.throws(() => add(''), /name/);
  assert.throws(() => add('  \n '), /name/);
  assert.throws(() => add('when:2026-12-01 #call'), /name/, 'fields and tags with no words would not be a task');
});

test('a title made only of when: tokens has no words', () => {
  const today = '2026-12-01'; // a Tuesday
  const name = (title: string) => titleOf(resolveTypedWhen(title, today));
  const line = (title: string) => resolveTypedWhen(title, today);
  assert.equal(name('when:tomorrow'), '', 'one day word is a when, not a name');
  assert.equal(line('when:tomorrow'), 'when:2026-12-02');
  assert.equal(name('when:tomorrow when:today'), '');
  assert.equal(line('when:tomorrow   when:today'), 'when:2026-12-02', 'the gap between two when: tokens goes with the second');
  assert.equal(name('when:today\twhen:tomorrow'), '');
  assert.equal(name('when:today when:tomorrow when:monday'), '');
  assert.equal(line('when:today  when:tomorrow  when:monday'), 'when:' + today, 'three when: tokens, the first day kept');
  assert.equal(name('when:2026-12-20 when:2026-12-21'), '', 'two dates are both when: tokens');
  assert.equal(line('when:2026-12-20 when:someday'), 'when:2026-12-20');
  assert.equal(name('Call the tiler when:tomorrow when:today'), 'Call the tiler');
  assert.equal(line('Call the tiler when:tomorrow when:today'), 'Call the tiler when:2026-12-02', 'the first when is the day; the later one leaves');
  assert.equal(name('Call the tiler when:today when:tomorrow when:friday'), 'Call the tiler');
  assert.equal(line('Call the tiler when:today when:tomorrow when:friday'), 'Call the tiler when:' + today);
  assert.equal(line('Call when:tomorrow the tiler when:today'), 'Call when:2026-12-02 the tiler', 'a when between words is removed and the words stay');
  assert.equal(name('Call when:tomorrow the tiler when:today'), 'Call the tiler');
  assert.equal(line('Buy milk when:tomorrow when:nextweek'), 'Buy milk when:2026-12-02 when:nextweek', 'a when this writer does not know stays a word');
  assert.equal(name('Buy milk when:tomorrow when:nextweek'), 'Buy milk when:nextweek');
  assert.equal(line('Call mom when:tomorrow'), 'Call mom when:2026-12-02', 'one when: beside real words is unchanged');
  assert.equal(line('Water plants when:nextweek'), 'Water plants when:nextweek');
});

test('a due day word in a new task is that date, and only the first due stays', () => {
  const today = '2026-12-01';
  const line = (title: string) => resolveTypedWhen(title, today);
  assert.equal(line('CAB $150 check due:today'), 'CAB $150 check due:' + today);
  assert.equal(line('Pay rent due:TOMORROW'), 'Pay rent due:2026-12-02');
  assert.equal(line('Pay rent due:fri'), 'Pay rent due:2026-12-04');
  assert.equal(line('Pay rent due:2026-12-20'), 'Pay rent due:2026-12-20');
  assert.equal(line('Pay rent due:tomorrow due:today'), 'Pay rent due:2026-12-02');
  assert.equal(line('Pay rent due:someday'), 'Pay rent due:someday', 'a due is never someday');
  assert.equal(line('Pay rent due:nextweek'), 'Pay rent due:nextweek');
  assert.equal(line('Pay rent when:today due:fri'), 'Pay rent when:' + today + ' due:2026-12-04');
  assert.equal(titleOf(line('Pay rent when:today due:fri')), 'Pay rent');
});

test('a task added with a when gets the field, unless its title already holds one', () => {
  const add = (title: string) => serialize(append(parse(''), title, TODAY));
  assert.equal(add('Buy milk'), '- [ ] Buy milk when:2026-11-30\n');
  assert.equal(add('Buy milk ^abc123'), '- [ ] Buy milk when:2026-11-30 ^abc123\n', 'a typed id stays last');
  assert.equal(add('Buy milk when:2026-12-25'), '- [ ] Buy milk when:2026-12-25\n', 'a when typed into the title is the one kept');
  assert.equal(titleOf('  Buy milk when:2026-12-25 #shop '), 'Buy milk');
});

test('the new task is the last task the app lists', () => {
  const doc = append(parse(PROJECT_FILE), 'Buy grout');
  assert.deepEqual(tasks(doc).at(-1), { id: { title: 'Buy grout', occurrence: 0 }, title: 'Buy grout', done: false, tags: [] });
});

test('renaming a task changes its words and tags, and nothing else in the file', () => {
  const change = (text: string, n: number, title: string) => { const doc = parse(text); return serialize(rename(doc, tasks(doc)[n]!.id, title)); };
  assert.equal(change(PROJECT_FILE, 0, 'Order wall tiles'), PROJECT_FILE.replace('- [ ] Order floor tiles due:2026-11-28 #call', '- [ ] Order wall tiles due:2026-11-28'),
    'fields stay on the line, and a tag left out of the new text goes');
  assert.equal(change('- [ ] when:2026-12-01 Call #call the due:2026-12-02 tiler ^abc123\n', 0, 'Ring'), '- [ ] when:2026-12-01 Ring due:2026-12-02 ^abc123\n',
    'the new title goes where the first word was, and the other words and the tag go');
  assert.equal(change(PROJECT_FILE, 1, 'Call the plumber'), PROJECT_FILE.replace('- [x] Call the tiler', '- [x] Call the plumber'), 'a done task keeps its tick');
  assert.equal(change('# Inbox\r\n- [ ] One\r\n- [ ] Two\r\n', 1, 'Second'), '# Inbox\r\n- [ ] One\r\n- [ ] Second\r\n', 'Windows line endings stay');
  assert.equal(change('﻿- [ ] One', 0, 'First'), '﻿- [ ] First', 'a byte order mark and a missing final newline stay');
  assert.equal(change('- [ ]   Spaced out  \n', 0, 'Tidy'), '- [ ]   Tidy  \n', 'space around the old title is left as it was');
  assert.equal(change('- [ ] Water plants\n- [ ] Call mum\n- [ ] Water plants\n', 2, 'Water the garden'), '- [ ] Water plants\n- [ ] Call mum\n- [ ] Water the garden\n',
    'the second of two same-named tasks is the one renamed');
});

test('a tag deleted from a task\'s text is removed from its line, and its fields stay', () => {
  const change = (text: string, typed: string) => { const doc = parse(text); return serialize(rename(doc, tasks(doc)[0]!.id, typed)); };
  assert.equal(change('- [ ] Order floor tiles #call\n', 'Order floor tiles'), '- [ ] Order floor tiles\n');
  assert.equal(change('- [ ] Order floor tiles due:2030-11-28 #call\n', 'Order floor tiles'), '- [ ] Order floor tiles due:2030-11-28\n', 'the due date should stay');
});

test('a tag left in a task\'s text stays on its line once', () => {
  const doc = parse('- [ ] Buy milk #errand\n');
  assert.equal(serialize(rename(doc, tasks(doc)[0]!.id, 'Buy milk #errand')), '- [ ] Buy milk #errand\n');
});

test('a rename that would give a task an id it does not have is refused', () => {
  const tagged = parse('- [ ] Buy ^abc #call\n');
  assert.throws(() => rename(tagged, tasks(tagged)[0]!.id, 'Buy ^abc'), /\^abc/, 'with the tag gone, ^abc would be the last token');
  const plain = parse('- [ ] Buy milk #errand\n');
  assert.throws(() => rename(plain, tasks(plain)[0]!.id, 'Buy milk ^zzz'), /\^zzz/, 'a typed last ^zzz would be an id');
  const kept = parse('- [ ] Buy ^abc #call ^k3x9ab\n');
  assert.equal(serialize(rename(kept, tasks(kept)[0]!.id, 'Buy ^abc')), '- [ ] Buy ^abc ^k3x9ab\n', 'the line\'s own id stays last');
});

test('a when, due or repeat typed into a title replaces that field, so the line keeps one of each', () => {
  const change = (text: string, typed: string) => { const doc = parse(text); return serialize(rename(doc, tasks(doc)[0]!.id, typed)); };
  const line = (when: string) => `- [ ] Renew passport when:${when}\n`;
  const once = (text: string, key: string) => assert.equal(text.split(key + ':').length - 1, 1, text);
  assert.equal(change(line('2026-12-08'), 'Renew passport when:2026-12-15'), line('2026-12-15'), 'a new when replaces the one the task has');
  once(change(line('2026-12-08'), 'Renew passport when:2026-12-15'), 'when');
  assert.equal(change('- [ ] Renew passport\n', 'Renew passport when:2026-12-15'), line('2026-12-15'), 'a when on a task with none is added');
  const same = parse(line('2026-12-08'));
  assert.equal(rename(same, tasks(same)[0]!.id, 'Renew passport when:2026-12-08'), same, 'typing the same day again changes nothing');
  assert.equal(change(line('2026-12-08'), 'Renew passport when:someday'), line('someday'), 'someday replaces the day');
  assert.equal(change(line('2026-12-15'), 'Renew passport when:2026-12-08'), line('2026-12-08'), 'today replaces a later day');
  assert.equal(change(line('2026-12-08'), 'Renew passport when:2026-12-15 when:2026-12-20'), line('2026-12-15'), 'a second when in the typed text is dropped');
  assert.equal(change('- [ ] Pay rent due:2026-01-01\n', 'Pay rent due:2026-12-20'), '- [ ] Pay rent due:2026-12-20\n', 'a new due replaces the one the task has');
  assert.equal(change('- [ ] Pay rent when:2026-12-08\n', 'Pay rent due:2026-12-20'), '- [ ] Pay rent when:2026-12-08 due:2026-12-20\n', 'a due on a task with none is added, and when stays');
  assert.equal(change('- [ ] Gym repeat:weekly\n', 'Gym repeat:daily'), '- [ ] Gym repeat:daily\n', 'a new repeat replaces the one the task has');
  assert.equal(change('- [ ] Gym when:2026-12-08 repeat:weekly\n', 'Gym when:2026-12-15'), '- [ ] Gym when:2026-12-15 repeat:weekly\n', 'a field the text leaves out stays');
  assert.equal(change('- [x] Gym done:2026-12-01\n', 'Gym done:2026-12-08'), '- [x] Gym done:2026-12-08\n', 'done is the same kind of field');
  const renamed = tasks(parse(change(line('2026-12-08'), 'Renew passport when:2026-12-15')))[0]!;
  assert.equal(renamed.title, 'Renew passport', 'the old when is not left in the title as a word');
  assert.equal(renamed.when, '2026-12-15');
});

test('a save asks only about a metadata field that already has a different value, and clearing one counts', () => {
  const doc = parse('- [ ] Renew passport when:2026-12-08 due:2026-12-09 repeat:weekly\n');
  const id = tasks(doc)[0]!.id;
  const overwrites = (edit: Parameters<typeof metadataEditOverwrites>[2]) => metadataEditOverwrites(doc, id, edit);
  assert.deepEqual(metadataOverwrites({ when: '2026-12-08' }, { when: '2026-12-15' }), [{ field: 'when', from: '2026-12-08', to: '2026-12-15' }]);
  assert.deepEqual(metadataOverwrites({ when: '2026-12-08' }, { when: '2026-12-08' }), [], 'the same value is not a change');
  assert.deepEqual(metadataOverwrites({ repeat: 'weekly' }, { repeat: '1w' }), [], 'weekly and 1w are the same rule');
  assert.deepEqual(metadataOverwrites({ repeat: '1w' }, { repeat: 'weekly' }), [], '1w and weekly are the same rule');
  assert.deepEqual(metadataOverwrites({ repeat: 'weekly' }, { repeat: '2w' }), [{ field: 'repeat', from: 'weekly', to: '2w' }], 'every two weeks is a different rule');
  assert.deepEqual(metadataOverwrites({ repeat: '1w@mon' }, { repeat: 'weekly@mon' }), [], 'a named day uses the same spelling');
  assert.deepEqual(metadataOverwrites({ repeat: 'weekly@mon' }, { repeat: '1w@thu' }), [{ field: 'repeat', from: 'weekly@mon', to: '1w@thu' }], 'a different day is a different rule');
  assert.deepEqual(metadataOverwrites({}, { when: '2026-12-08' }), [], 'an empty field is not a change');
  assert.deepEqual(metadataOverwrites({ when: '2026-12-08', due: '2026-12-09' }, {}), [
    { field: 'when', from: '2026-12-08', to: null }, { field: 'due', from: '2026-12-09', to: null },
  ], 'clearing a set field is a change');
  assert.deepEqual(overwrites({ title: 'Renew passport' }), [], 'words alone leave the fields');
  assert.deepEqual(overwrites({ title: 'Renew passport when:2026-12-08' }), [], 'typing the same day changes nothing');
  assert.deepEqual(overwrites({ title: 'Renew passport when:2026-12-08 due:2026-12-09 repeat:1w' }), [], 'typing 1w over weekly changes nothing');
  assert.deepEqual(overwrites({ title: 'Renew passport when:2026-12-15' }), [{ field: 'when', from: '2026-12-08', to: '2026-12-15' }]);
  assert.deepEqual(overwrites({ title: 'Renew the passport when:2026-12-20 due:2026-12-21 repeat:daily done:2026-12-01' }), [
    { field: 'when', from: '2026-12-08', to: '2026-12-20' },
    { field: 'due', from: '2026-12-09', to: '2026-12-21' },
    { field: 'repeat', from: 'weekly', to: 'daily' },
  ], 'done was empty, so it is not listed');
  assert.deepEqual(overwrites({ when: null }), [{ field: 'when', from: '2026-12-08', to: null }], 'a control that clears when');
  assert.deepEqual(overwrites({ due: '2026-12-09' }), [], 'setting due to the day it has');
  assert.deepEqual(overwrites({ title: 'Renew passport when:2026-12-20', when: '2026-12-15' }), [{ field: 'when', from: '2026-12-08', to: '2026-12-15' }], 'the control wins over the typed day');
  const open = parse('- [ ] Gym when:2026-12-08 done:2026-12-01 cancelled:2026-11-30\n');
  assert.deepEqual(metadataEditOverwrites(open, tasks(open)[0]!.id, { title: 'Gym done:2026-12-08 cancelled:2026-12-01' }), [
    { field: 'done', from: '2026-12-01', to: '2026-12-08' },
    { field: 'cancelled', from: '2026-11-30', to: '2026-12-01' },
  ], 'done and cancelled are fields too, and when stays');
  const moved = parse('- [ ] Gym when:2026-12-08 due:2026-12-09 repeat:weekly\n');
  assert.deepEqual(metadataEditOverwrites(moved, tasks(moved)[0]!.id, { repeat: 'weekly@thu' }), [
    { field: 'when', from: '2026-12-08', to: '2026-12-10' },
    { field: 'due', from: '2026-12-09', to: '2026-12-11' },
    { field: 'repeat', from: 'weekly', to: 'weekly@thu' },
  ], 'a named day moves when and due with the rule');
  assert.deepEqual(metadataEditOverwrites(parse('- [ ] Gym\n'), tasks(parse('- [ ] Gym\n'))[0]!.id, { repeat: 'weekly@thu' }), [], 'a new repeat on a task with no when asks about nothing');
  const second = parse('- [ ] Buy milk when:2026-12-01\n- [ ] Buy milk when:2026-12-08\n');
  assert.deepEqual(metadataEditOverwrites(second, tasks(second)[1]!.id, { title: 'Buy milk when:2026-12-15' }), [{ field: 'when', from: '2026-12-08', to: '2026-12-15' }], 'the second task of a title, not the first');
});

test('a renamed task\'s new title is one line with no space around it, and a blank title is refused', () => {
  const doc = parse('- [ ] Buy milk\n');
  const id = tasks(doc)[0]!.id;
  assert.equal(serialize(rename(doc, id, '  Buy oat milk \n')), '- [ ] Buy oat milk\n');
  assert.equal(serialize(rename(doc, id, 'Buy milk\nand eggs')), '- [ ] Buy milk and eggs\n');
  assert.throws(() => rename(doc, id, '   '), /name/);
  assert.equal(rename(doc, id, 'Buy milk'), doc, 'the same title changes nothing, so there is nothing to save');
});

test('a task renamed to a title another task has is told apart from it by order', () => {
  const doc = parse('- [ ] Buy milk\n- [ ] Call mum\n');
  const renamed = rename(doc, tasks(doc)[1]!.id, 'Buy milk');
  assert.deepEqual(tasks(renamed).map(t => t.id), [{ title: 'Buy milk', occurrence: 0 }, { title: 'Buy milk', occurrence: 1 }]);
});

test('renaming a task that is no longer in the file fails and names the task', () => {
  const id = tasks(parse('- [ ] Buy milk\n'))[0]!.id;
  assert.throws(() => rename(parse('- [ ] Something else\n'), id, 'Buy oat milk'), /Buy milk/);
});

test('ticking a task in a 10,000-line file takes under 5 ms from text to text', { skip: !process.env.PLAINTASK_PERF && 'run pnpm test:perf for the speed budget: it runs one test file at a time, so no other test shares the CPU' }, () => {
  const text = Array.from({ length: 10000 }, (_, i) => (i % 10 ? '- [ ] Task number ' + i : '## Section ' + i)).join('\n') + '\n';
  const id = { title: 'Task number 9999', occurrence: 0 };
  const run = () => { const t = performance.now(); const out = serialize(complete(parse(text), id, TODAY)); const ms = performance.now() - t; assert.equal(out.length, text.length + ' done:2026-11-30'.length); return ms; };
  for (let i = 0; i < 20; i++) run();   // let the engine compile the hot path before timing it
  const times = Array.from({ length: 200 }, run).sort((a, b) => a - b);
  const p95 = times[189]!;
  console.log('parse + tick + serialize, 10,000 lines: median ' + times[100]!.toFixed(2) + ' ms, p95 ' + p95.toFixed(2) + ' ms');
  assert.ok(p95 <= 5, 'p95 was ' + p95.toFixed(2) + ' ms; the budget is 5 ms');
});
