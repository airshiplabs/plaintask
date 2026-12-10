// folder.test.ts - the task folder's rules (packages/core/src/folder.ts): which list a task is in, what each change
// writes to which file, and how a change is saved.
//   node --experimental-strip-types --test tests/folder.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayFromToday } from './clock.mjs';
import {
  add, added, complete, completion, doneOf, emptyTrash, FolderGone, listsOf, movedToast, parseAll, planForToday, readFiles, rename, reopen, repeatChange, restore, save, schedule, trash,
  Unreadable,
  type FileId, type ListId, type Storage, type Texts,
} from '../packages/core/src/folder.ts';
import { serialize } from '../packages/core/src/inbox.ts';

const TODAY = '2026-12-01';
const TOMORROW = '2026-12-02';

interface Memory extends Storage { files: Record<FileId, string> | null; absent: Set<FileId>; log: string[]; failWrite?: (file: FileId, nth: number) => string | null }
function memory(inbox = '', tasks = '', trashed = ''): Memory {
  const store: Memory = {
    files: { inbox, tasks, trash: trashed },
    absent: new Set(),
    log: [],
    async read(file) { store.log.push('read ' + file); return store.files ? store.files[file] : null; },
    async write(file, text) {
      store.log.push('write ' + file);
      const why = store.failWrite?.(file, store.log.filter(entry => entry.startsWith('write')).length);
      if (why) throw new Error(why);
      if (!store.files) throw new Error('gone');
      store.files[file] = text;
      return store.absent.delete(file);
    },
    async remove(file) {
      store.log.push('remove ' + file);
      if (!store.files) throw new Error('gone');
      store.files[file] = '';
      store.absent.add(file);
    },
  };
  return store;
}
const writes = (store: Memory) => store.log.filter(entry => entry.startsWith('write'));
const docsOf = (inbox: string, tasks: string, trashed = '') => parseAll({ inbox, tasks, trash: trashed });
const titles = (inbox: string, tasks: string, today = TODAY, trashed = '') => {
  const lists = listsOf(docsOf(inbox, tasks, trashed), today);
  return Object.fromEntries(Object.entries(lists).map(([list, found]) => [list, found.map(task => task.title)]));
};

test('an open task of Inbox.md is in the Inbox whatever its dates', () => {
  const found = titles('- [ ] Plain\n- [ ] Planned when:2026-12-01\n- [ ] Later when:2027-01-01\n- [ ] Due due:2026-11-01\n- [x] Done\n', '');
  assert.deepEqual(found, { inbox: ['Plain', 'Planned', 'Later', 'Due'], today: [], upcoming: [], anytime: [], trash: [] });
});

test('a Tasks.md task is in Today, Upcoming or Anytime by its when and due', () => {
  const tasks = [
    '- [ ] Planned today when:2026-12-01', '- [ ] Planned earlier when:2026-11-20', '- [ ] At a time when:2026-12-01T09:30',
    '- [ ] Due today due:2026-12-01', '- [ ] Overdue but planned later when:2026-12-09 due:2026-11-30',
    '- [ ] Later when:2026-12-02', '- [ ] No day', '- [ ] Someday when:someday', '- [ ] Due later due:2026-12-25', '- [x] Done when:2026-12-01',
  ].join('\n') + '\n';
  assert.deepEqual(titles('', tasks), {
    inbox: [],
    today: ['Planned today', 'Planned earlier', 'At a time', 'Due today', 'Overdue but planned later'],
    upcoming: ['Later'],
    anytime: ['No day', 'Someday', 'Due later'],
    trash: [],
  });
});

test('Upcoming is in order of day, the other lists in file order', () => {
  const found = titles('', '- [ ] Third when:2026-12-20\n- [ ] B\n- [ ] First when:2026-12-02\n- [ ] A\n- [ ] Second when:2026-12-02T08:00\n');
  assert.deepEqual(found.upcoming, ['First', 'Second', 'Third']);
  assert.deepEqual(found.anytime, ['B', 'A']);
});

test('a task added to a list goes to that list\'s file with that list\'s when', async () => {
  const wrote: Record<Exclude<ListId, 'trash'>, Texts> = {
    inbox: { inbox: '- [ ] Call the tiler\n', tasks: '', trash: '' },
    today: { inbox: '', tasks: '- [ ] Call the tiler when:2026-12-01\n', trash: '' },
    upcoming: { inbox: '', tasks: '- [ ] Call the tiler when:2026-12-02\n', trash: '' },
    anytime: { inbox: '', tasks: '- [ ] Call the tiler\n', trash: '' },
  };
  for (const list of ['inbox', 'today', 'upcoming', 'anytime'] as const) {
    const store = memory();
    const out = await save(store, add(list, '  Call the tiler ', TODAY));
    assert.deepEqual(out, wrote[list], list);
    assert.deepEqual(added(parseAll(out), list, 'Call the tiler', TODAY)?.list, list);
  }
});

test('a when typed in the title wins, and added() names the list the task landed in', async () => {
  const store = memory();
  const out = await save(store, add('today', 'Renew passport when:2026-12-20', TODAY));
  assert.equal(out.tasks, '- [ ] Renew passport when:2026-12-20\n');
  const landed = added(parseAll(out), 'today', 'Renew passport when:2026-12-20', TODAY);
  assert.equal(landed?.list, 'upcoming');
  assert.equal(landed?.task.title, 'Renew passport');
});

test('a new Inbox task with a when leaves the Inbox for the list that day belongs to', async () => {
  const today = dayFromToday(0), later = dayFromToday(7), past = dayFromToday(-2), soon = dayFromToday(3), after = dayFromToday(9);
  const inbox = '- [ ] Buy milk';
  const store = memory(inbox, '- [ ] Already when:' + later + '\n');
  const titled = (name: string, when: string) => name + ' when:' + when;
  const out = await save(store, add('inbox', titled('Renew passport', later) + ' #trip', today));
  assert.equal(out.inbox, inbox, 'the Inbox file is not written: the task was never saved there');
  assert.match(out.tasks, new RegExp('^- \\[ \\] Already when:' + later + '\\n- \\[ \\] Renew passport when:' + later + ' #trip \\^[a-z0-9]{6}\\n$'));
  const landed = added(parseAll(out), 'inbox', titled('Renew passport', later) + ' #trip', today);
  assert.equal(landed?.list, 'upcoming');
  assert.equal(landed?.task.title, 'Renew passport');
  assert.equal(movedToast('inbox', 'tasks', landed!.task, today), movedToast('inbox', 'tasks', { when: later }, today));
  assert.deepEqual(writes(store), ['write tasks']);

  const todayTask = await save(store, add('inbox', titled('Call the tiler', today), today));
  assert.equal(added(parseAll(todayTask), 'inbox', titled('Call the tiler', today), today)?.list, 'today');
  assert.equal(movedToast('inbox', 'tasks', { when: today }, today), 'Moved to Today');
  const pastTask = await save(store, add('inbox', titled('File the papers', past), today));
  assert.equal(added(parseAll(pastTask), 'inbox', titled('File the papers', past), today)?.list, 'today', 'a past when is Today');
  const timed = await save(store, add('inbox', titled('Meet the tiler', later + 'T09:30'), today));
  assert.equal(added(parseAll(timed), 'inbox', titled('Meet the tiler', later + 'T09:30'), today)?.list, 'upcoming', 'a time is not part of the day');
  const someday = await save(store, add('inbox', 'Learn to sail when:someday', today));
  assert.equal(added(parseAll(someday), 'inbox', 'Learn to sail when:someday', today)?.list, 'anytime');
  const dueWins = await save(store, add('inbox', 'Return the book when:' + later + ' due:' + today, today));
  assert.equal(added(parseAll(dueWins), 'inbox', 'Return the book when:' + later + ' due:' + today, today)?.list, 'today', 'a due day of today wins over a later when');
  assert.equal(movedToast('inbox', 'tasks', { when: later, due: today }, today), 'Moved to Today');

  const dueOnly = await save(store, add('inbox', 'Pay rent due:' + today, today));
  assert.match(dueOnly.inbox, new RegExp('^- \\[ \\] Buy milk\\n- \\[ \\] Pay rent due:' + today + '\\n$'), 'a due alone stays in the Inbox');
  assert.equal(added(parseAll(dueOnly), 'inbox', 'Pay rent due:' + today, today)?.list, 'inbox');
  const words = await save(store, add('inbox', 'Water plants when:notaday', today));
  assert.match(words.inbox, /Water plants when:notaday\n$/, 'a when this writer does not know stays words in the Inbox');
  assert.equal(added(parseAll(words), 'inbox', 'Water plants when:notaday', today)?.list, 'inbox');

  await save(store, add('inbox', titled('Book flights', soon), today));
  const both = await save(store, add('inbox', titled('See the dentist', after), today));
  assert.match(both.tasks, new RegExp('Book flights when:' + soon + ' \\^[a-z0-9]{6}\\n- \\[ \\] See the dentist when:' + after + ' \\^[a-z0-9]{6}\\n$'));
  assert.equal(added(parseAll(both), 'inbox', titled('See the dentist', after), today)?.list, 'upcoming');
  assert.equal(both.inbox, words.inbox, 'the later adds still leave the Inbox file as it was');

  const fromToday = await save(store, add('today', titled('Order the cake', later), today));
  assert.equal(added(parseAll(fromToday), 'today', titled('Order the cake', later), today)?.list, 'upcoming');
  assert.equal(movedToast('today', 'tasks', { when: later }, today) !== null, true);
  assert.equal(movedToast('today', 'tasks', { when: today }, today), null, 'a when of today leaves a task added in Today where it is');
  const staying = await save(store, add('upcoming', titled('Paint the fence', after), today));
  assert.equal(added(parseAll(staying), 'upcoming', titled('Paint the fence', after), today)?.list, 'upcoming');
  assert.equal(movedToast('upcoming', 'tasks', { when: after }, today), null, 'another later day stays in Upcoming, so no toast');
  const toToday = await save(store, add('upcoming', titled('Mow the lawn', today), today));
  assert.equal(added(parseAll(toToday), 'upcoming', titled('Mow the lawn', today), today)?.list, 'today');
});

test('a when word in a new task is that day, and the token leaves the title', async () => {
  const today = '2026-12-01'; // a Tuesday
  const cases: ['inbox' | 'today' | 'upcoming' | 'anytime', string, string, string, string | undefined][] = [
    ['inbox', 'Water plants when:tomorrow', 'upcoming', 'Water plants', '2026-12-02'],
    ['today', 'Water plants when:tomorrow', 'upcoming', 'Water plants', '2026-12-02'],
    ['upcoming', 'Water plants when:tomorrow', 'upcoming', 'Water plants', '2026-12-02'],
    ['anytime', 'Water plants when:tomorrow', 'upcoming', 'Water plants', '2026-12-02'],
    ['inbox', 'Call mom when:today', 'today', 'Call mom', today],
    ['today', 'Call mom when:Today', 'today', 'Call mom', today],
    ['inbox', 'See the vet when:tue', 'today', 'See the vet', today],
    ['inbox', 'See the vet when:Tuesday', 'today', 'See the vet', today],
    ['inbox', 'See the vet when:fri', 'upcoming', 'See the vet', '2026-12-04'],
    ['inbox', 'See the vet when:Monday', 'upcoming', 'See the vet', '2026-12-07'],
    ['inbox', 'See the vet when:sunday', 'upcoming', 'See the vet', '2026-12-06'],
    ['inbox', 'Renew passport when:2026-12-20', 'upcoming', 'Renew passport', '2026-12-20'],
    ['inbox', 'Learn to sail when:someday', 'anytime', 'Learn to sail', 'someday'],
    ['inbox', 'Call when:tomorrow the tiler', 'upcoming', 'Call the tiler', '2026-12-02'],
    ['inbox', 'Call   the   tiler   when:TOMORROW', 'upcoming', 'Call the tiler', '2026-12-02'],
    ['inbox', 'Water plants when:"tomorrow"', 'upcoming', 'Water plants', '2026-12-02'],
    ['inbox', 'Water plants when:nextweek', 'inbox', 'Water plants when:nextweek', undefined],
    ['inbox', 'Water plants when:yesterday', 'inbox', 'Water plants when:yesterday', undefined],
    ['inbox', 'Water plants when:tues', 'inbox', 'Water plants when:tues', undefined],
    ['inbox', 'Water plants When:tomorrow', 'inbox', 'Water plants When:tomorrow', undefined],
    ['today', 'Water plants when:notaday', 'today', 'Water plants when:notaday', today],
    ['upcoming', 'Water plants when:nextweek', 'upcoming', 'Water plants when:nextweek', '2026-12-02'],
    ['anytime', 'Water plants when:nextweek', 'anytime', 'Water plants when:nextweek', undefined],
  ];
  for (const [list, title, lands, name, when] of cases) {
    const out = await save(memory('- [ ] Buy milk\n'), add(list, title, today));
    const found = added(parseAll(out), list, title, today);
    assert.equal(found?.list, lands, title + ' from ' + list);
    assert.equal(found?.task.title, name, title + ' from ' + list);
    assert.equal(found?.task.when, when, title + ' from ' + list);
  }

  const fromUpcoming = await save(memory(), add('upcoming', 'Call mom when:tomorrow', today));
  assert.equal(fromUpcoming.tasks, '- [ ] Call mom when:2026-12-02\n', 'the token is the date, not a second when');
  const spaced = await save(memory(), add('inbox', 'Call   the   tiler   when:tomorrow', today));
  assert.match(spaced.tasks, /^- \[ \] Call   the   tiler   when:2026-12-02 \^[a-z0-9]{6}\n$/);
  assert.equal(added(parseAll(spaced), 'inbox', 'Call   the   tiler   when:tomorrow', today)?.task.title, 'Call the tiler', 'the shown name joins the words with one space');
  const second = await save(memory(), add('inbox', 'Call when:tomorrow when:today', today));
  assert.match(second.tasks, /^- \[ \] Call when:2026-12-02 \^[a-z0-9]{6}\n$/);
  assert.equal(added(parseAll(second), 'inbox', 'Call when:tomorrow when:today', today)?.task.title, 'Call', 'a later recognized when leaves the title; the first is the day');
  const three = await save(memory(), add('inbox', 'Ring the bank when:today when:tomorrow when:monday', today));
  assert.match(three.tasks, /^- \[ \] Ring the bank when:2026-12-01 \^[a-z0-9]{6}\n$/);
  assert.equal(added(parseAll(three), 'inbox', 'Ring the bank when:today when:tomorrow when:monday', today)?.task.title, 'Ring the bank');
  const unknown = await save(memory(), add('upcoming', 'Mend the gate when:nextweek', today));
  assert.equal(unknown.tasks, '- [ ] Mend the gate when:nextweek when:2026-12-02\n');
  const kept = parseAll({ inbox: '- [ ] Water plants when:tomorrow\n', tasks: '', trash: '' });
  assert.equal(listsOf(kept, today).inbox[0]!.title, 'Water plants when:tomorrow', 'a file that already says when:tomorrow is not rewritten on read');
  assert.equal(listsOf(kept, today).inbox[0]!.when, undefined);

  for (const title of ['when:tomorrow', '  when:Monday  ', 'when:today #home', 'when:tomorrow when:today', 'when:tomorrow   when:today', 'when:today when:tomorrow when:monday', '  when:mon   when:today   when:friday  ']) {
    const store = memory('- [ ] Buy milk\n');
    await assert.rejects(save(store, add('upcoming', title, today)), { message: 'Give the task a name first.' });
    assert.deepEqual(writes(store), [], title);
  }
});

test('added() is null when the new line is saved but is not read as a task', async () => {
  const title = 'a\u2028b';
  const out = await save(memory(), add('inbox', title, TODAY));
  assert.equal(out.inbox, '- [ ] a\u2028b\n');
  assert.equal(added(parseAll(out), 'inbox', title, TODAY), null);
});

test('a title with no words is refused and nothing is written', async () => {
  const store = memory('- [ ] One\n');
  await assert.rejects(save(store, add('inbox', '  #tag ', TODAY)), { message: 'Give the task a name first.' });
  assert.deepEqual(writes(store), []);
});

test('a save reads the files again, and writes only the file the change alters', async () => {
  const store = memory('- [ ] One\n', '- [ ] Two\n');
  const one = listsOf(parseAll(store.files!), TODAY).inbox[0]!;
  store.files!.inbox = '- [ ] Zero\n- [ ] One\n';
  const out = await save(store, complete('inbox', one.id, TODAY));
  assert.equal(out.inbox, '- [ ] Zero\n- [x] One done:2026-12-01\n', 'the line another editor added is kept');
  assert.deepEqual(store.log, ['read inbox', 'read tasks', 'read trash', 'write inbox']);
});

test('a change that alters nothing writes nothing and creates no file', async () => {
  const store = memory('- [x] One done:2026-11-30\n');
  const one = doneOf(parseAll(store.files!))[0]!;
  const out = await save(store, complete(one.file, one.task.id, TODAY));
  assert.deepEqual(out, { inbox: '- [x] One done:2026-11-30\n', tasks: '', trash: '' });
  assert.deepEqual(writes(store), []);
});

test('a due word is that date in a new task and in a renamed one', async () => {
  const added = await save(memory(), add('inbox', 'CAB $150 check due:today', TODAY));
  assert.equal(added.inbox, '- [ ] CAB $150 check due:2026-12-01\n');
  const store = memory('- [ ] Pay rent due:2026-12-20\n- [ ] Call the tiler\n');
  const lists = listsOf(parseAll(store.files!), TODAY);
  await save(store, rename('inbox', lists.inbox[0]!.id, 'Pay rent due:tomorrow', TODAY));
  await save(store, rename('inbox', lists.inbox[1]!.id, 'Call the tiler due:fri', TODAY));
  assert.equal(store.files!.inbox, '- [ ] Pay rent due:2026-12-02\n- [ ] Call the tiler due:2026-12-04\n');
});

test('complete, reopen and rename change one task of one file', async () => {
  const store = memory('- [ ] One #a\n- [ ] Two\n', '- [ ] Three when:2026-12-01 ^abc123\n');
  const lists = listsOf(parseAll(store.files!), TODAY);
  await save(store, complete('tasks', lists.today[0]!.id, TODAY));
  assert.equal(store.files!.tasks, '- [x] Three when:2026-12-01 done:2026-12-01 ^abc123\n');
  const done = doneOf(parseAll(store.files!));
  assert.deepEqual(done.map(found => [found.file, found.task.title]), [['tasks', 'Three']]);
  await save(store, reopen('tasks', done[0]!.task.id));
  assert.equal(store.files!.tasks, '- [ ] Three when:2026-12-01 ^abc123\n');
  await save(store, rename('inbox', lists.inbox[0]!.id, 'Uno #a', TODAY));
  assert.equal(store.files!.inbox, '- [ ] Uno #a\n- [ ] Two\n');
});

test('completing a repeating task writes its next copy, and its undo reopens it and removes the copy', async () => {
  const before = '- [ ] Gym when:2026-11-30 repeat:weekly@mon,thu\n';
  const store = memory('', before);
  const gym = listsOf(parseAll(store.files!), TODAY).today[0]!;
  const done = completion('tasks', gym, TODAY);
  await save(store, done.apply);
  assert.match(store.files!.tasks, /^- \[x\] Gym when:2026-11-30 done:2026-12-01\n- \[ \] Gym when:2026-12-03 repeat:weekly@mon,thu \^[a-z0-9]{6}\n$/);
  await save(store, done.undo);
  assert.equal(store.files!.tasks, '- [ ] Gym when:2026-11-30 repeat:weekly@mon,thu\n');
  await save(store, complete('tasks', gym.id, TODAY));
  assert.match(store.files!.tasks, /\n- \[ \] Gym when:2026-12-03 repeat:weekly@mon,thu \^[a-z0-9]{6}\n$/, 'complete() writes the copy too');
});

test('completing a task on its last time writes no copy, and each undo puts the rule back as it was', async () => {
  for (const [before, after] of [
    ['- [ ] Pill when:2026-11-30 repeat:daily/1x\n', /^- \[x\] Pill when:2026-11-30 done:2026-12-01\n$/],
    ['- [ ] Pill when:2026-11-30 repeat:daily/until-2026-12-01\n', /^- \[x\] Pill when:2026-11-30 done:2026-12-01\n$/],
    ['- [ ] Pill when:2026-11-30 repeat:daily/2x\n', /^- \[x\] Pill when:2026-11-30 done:2026-12-01\n- \[ \] Pill when:2026-12-02 repeat:daily\/1x \^[a-z0-9]{6}\n$/],
  ] as const) {
    const store = memory('', before);
    const pill = listsOf(parseAll(store.files!), TODAY).today[0]!;
    const done = completion('tasks', pill, TODAY);
    await save(store, done.apply);
    assert.match(store.files!.tasks, after, before);
    await save(store, done.undo);
    assert.equal(store.files!.tasks, before);
    await save(store, complete('tasks', pill.id, TODAY));
    assert.match(store.files!.tasks, after, 'complete() on ' + before);
  }
});

test('setting a repeat may move when and due, and its undo puts the rule, when and due back', async () => {
  const before = '- [ ] Gym when:2026-12-01 due:2026-12-02 repeat:daily\n';
  const store = memory('', before);
  const gym = listsOf(parseAll(store.files!), TODAY).today[0]!;
  const change = repeatChange('tasks', gym, 'weekly@thu');
  await save(store, change.apply);
  assert.equal(store.files!.tasks, '- [ ] Gym when:2026-12-03 due:2026-12-04 repeat:weekly@thu\n');
  await save(store, change.undo);
  assert.equal(store.files!.tasks, before);
});

test('a task that is no longer in the file is refused by name and nothing is written', async () => {
  const store = memory('- [ ] One\n');
  await assert.rejects(save(store, complete('inbox', { title: 'Gone', occurrence: 0 }, TODAY)), { message: '"Gone" is no longer in the file.' });
  assert.deepEqual(writes(store), []);
});

test('planning an Inbox task moves its lines to the end of Tasks.md with when:<today> and a 6-character id', async () => {
  const store = memory('- [ ] One\n- [ ] Two #b\n  a note\n- [ ] Three\n', '- [ ] Old\n');
  const two = listsOf(parseAll(store.files!), TODAY).inbox[1]!;
  const plan = planForToday('inbox', two, TODAY);
  assert.equal(plan.removes, false);
  const out = await save(store, plan.apply);
  assert.equal(out.inbox, '- [ ] One\n- [ ] Three\n');
  assert.match(out.tasks, /^- \[ \] Old\n- \[ \] Two #b when:2026-12-01 \^[a-z0-9]{6}\n  a note\n$/);
  assert.deepEqual(writes(store), ['write tasks', 'write inbox'], 'the file that gains the task is written first');
  assert.equal(plan.lands(parseAll(out), TODAY), 'today');

  const back = await save(store, plan.undo);
  assert.match(back.inbox, /^- \[ \] One\n- \[ \] Two #b \^[a-z0-9]{6}\n  a note\n- \[ \] Three\n$/, 'back where it was, keeping its id');
  assert.equal(back.tasks, '- [ ] Old\n');
});

test('a when on an Inbox task moves its lines to Tasks.md as planning does; a due alone leaves it in the Inbox', async () => {
  const store = memory('- [ ] One\n- [ ] Two #b\n  a note\n- [ ] Three\n', '- [ ] Old\n');
  const two = listsOf(parseAll(store.files!), TODAY).inbox[1]!;
  const later = schedule('inbox', two, { when: '2026-12-09', due: '2026-12-20' });
  let out = await save(store, later.apply);
  assert.equal(out.inbox, '- [ ] One\n- [ ] Three\n');
  assert.match(out.tasks, /^- \[ \] Old\n- \[ \] Two #b when:2026-12-09 due:2026-12-20 \^[a-z0-9]{6}\n  a note\n$/);
  assert.deepEqual(writes(store), ['write tasks', 'write inbox'], 'the file that gains the task is written first');
  assert.equal(later.lands(parseAll(out), TODAY), 'upcoming');
  out = await save(store, later.undo);
  assert.match(out.inbox, /^- \[ \] One\n- \[ \] Two #b \^[a-z0-9]{6}\n  a note\n- \[ \] Three\n$/, 'back where it was, without the dates, keeping its id');
  assert.equal(out.tasks, '- [ ] Old\n');

  const one = listsOf(parseAll(store.files!), TODAY).inbox[0]!;
  const due = schedule('inbox', one, { due: '2026-11-30' });
  out = await save(store, due.apply);
  assert.match(out.inbox, /^- \[ \] One due:2026-11-30\n/);
  assert.equal(due.lands(parseAll(out), TODAY), 'inbox', 'an overdue Inbox task stays in the Inbox');
  out = await save(store, due.undo);
  assert.match(out.inbox, /^- \[ \] One\n/);
});

test('dates on a Tasks.md task are set in place, null removes them, and the task lands in the list they put it in', async () => {
  const store = memory('', '- [ ] Later when:2026-12-09T18:00 due:2026-12-20\n- [ ] Free\n');
  const lists = listsOf(parseAll(store.files!), TODAY);
  const cleared = schedule('tasks', lists.upcoming[0]!, { when: null });
  let out = await save(store, cleared.apply);
  assert.equal(out.tasks, '- [ ] Later due:2026-12-20\n- [ ] Free\n');
  assert.equal(cleared.lands(parseAll(out), TODAY), 'anytime');
  out = await save(store, cleared.undo);
  assert.equal(out.tasks, '- [ ] Later due:2026-12-20 when:2026-12-09T18:00\n- [ ] Free\n', 'Undo puts the time back, after the last field');
  const past = schedule('tasks', lists.anytime[0]!, { when: '2026-11-01', due: null });
  out = await save(store, past.apply);
  assert.equal(out.tasks, '- [ ] Later due:2026-12-20 when:2026-12-09T18:00\n- [ ] Free when:2026-11-01\n');
  assert.equal(past.lands(parseAll(out), TODAY), 'today', 'a past day is taken, and puts the task in Today');
});

test('a task that has an id keeps it when it moves', async () => {
  const store = memory('- [ ] One ^keepme\n');
  const out = await save(store, planForToday('inbox', listsOf(parseAll(store.files!), TODAY).inbox[0]!, TODAY).apply);
  assert.equal(out.tasks, '- [ ] One when:2026-12-01 ^keepme\n');
});

test('planning a Tasks.md task sets its when, and a task planned by today loses its plan', async () => {
  const store = memory('', '- [ ] Later when:2026-12-09\n- [ ] Free\n- [ ] Planned when:2026-11-28\n');
  const lists = listsOf(parseAll(store.files!), TODAY);

  const later = planForToday('tasks', lists.upcoming[0]!, TODAY);
  assert.equal(later.removes, false);
  let out = await save(store, later.apply);
  assert.equal(out.tasks, '- [ ] Later when:2026-12-01\n- [ ] Free\n- [ ] Planned when:2026-11-28\n');
  assert.equal(later.lands(parseAll(out), TODAY), 'today');
  out = await save(store, later.undo);
  assert.equal(out.tasks, '- [ ] Later when:2026-12-09\n- [ ] Free\n- [ ] Planned when:2026-11-28\n');

  const free = planForToday('tasks', lists.anytime[0]!, TODAY);
  out = await save(store, free.apply);
  assert.equal(out.tasks, '- [ ] Later when:2026-12-09\n- [ ] Free when:2026-12-01\n- [ ] Planned when:2026-11-28\n');
  out = await save(store, free.undo);
  assert.equal(out.tasks, '- [ ] Later when:2026-12-09\n- [ ] Free\n- [ ] Planned when:2026-11-28\n');

  const planned = planForToday('tasks', lists.today[0]!, TODAY);
  assert.equal(planned.removes, true);
  out = await save(store, planned.apply);
  assert.equal(out.tasks, '- [ ] Later when:2026-12-09\n- [ ] Free\n- [ ] Planned\n');
  assert.equal(planned.lands(parseAll(out), TODAY), 'anytime');
  assert.deepEqual(writes(store).filter(entry => entry !== 'write tasks'), [], 'Inbox.md is never written');
});

test('a move whose second write fails puts the first file back and rejects with that write\'s reason', async () => {
  const store = memory('- [ ] One\n', '- [ ] Old\n');
  store.failWrite = (file, nth) => (file === 'inbox' && nth === 2 ? 'Inbox.md is read-only.' : null);
  const plan = planForToday('inbox', listsOf(parseAll(store.files!), TODAY).inbox[0]!, TODAY);
  await assert.rejects(save(store, plan.apply), { message: 'Inbox.md is read-only.' });
  assert.deepEqual(store.files, { inbox: '- [ ] One\n', tasks: '- [ ] Old\n', trash: '' });
  assert.deepEqual(writes(store), ['write tasks', 'write inbox', 'write tasks']);
});

test('a folder that is gone is not asked for Tasks.md, and a save in it rejects with FolderGone and writes nothing', async () => {
  const store = memory();
  store.files = null;
  assert.equal(await readFiles(store), null);
  assert.deepEqual(store.log, ['read inbox']);
  await assert.rejects(save(store, add('inbox', 'One', TODAY)), (e: unknown) => e instanceof FolderGone && e.message === 'Your task folder cannot be found.');
  assert.deepEqual(writes(store), []);
});

test('a file that cannot be read rejects with an Unreadable that names it and carries the reason', async () => {
  const store = memory();
  store.read = async file => { if (file === 'tasks') throw new Error('Tasks.md is not UTF-8 text.'); return ''; };
  const named = (e: unknown) => e instanceof Unreadable && e.file === 'tasks' && e.message === 'Tasks.md is not UTF-8 text.';
  await assert.rejects(readFiles(store), named);
  await assert.rejects(save(store, add('inbox', 'One', TODAY)), named);
});

test('a task planned for tomorrow is in Today once tomorrow comes', () => {
  const tasks = '- [ ] Later when:2026-12-02\n';
  assert.deepEqual(titles('', tasks, TODAY).upcoming, ['Later']);
  assert.deepEqual(titles('', tasks, TOMORROW).today, ['Later']);
});

test('deleting a task moves its lines to the end of Trash.md with from, deleted and a 6-character id', async () => {
  const store = memory('- [ ] One\n- [ ] Two #b\n  a note\n- [ ] Three\n', '- [ ] Old\n', '- [ ] Gone from:Tasks.md deleted:2026-11-20 ^aaaaaa\n');
  const two = listsOf(parseAll(store.files!), TODAY).inbox[1]!;
  const deleted = trash('inbox', two, TODAY);
  const out = await save(store, deleted.apply);
  assert.equal(out.inbox, '- [ ] One\n- [ ] Three\n');
  assert.equal(out.tasks, '- [ ] Old\n');
  assert.match(out.trash, /^- \[ \] Gone from:Tasks\.md deleted:2026-11-20 \^aaaaaa\n- \[ \] Two #b from:Inbox\.md deleted:2026-12-01 \^[a-z0-9]{6}\n  a note\n$/);
  assert.deepEqual(writes(store), ['write trash', 'write inbox'], 'the file that gains the task is written first');

  const back = await save(store, deleted.undo);
  assert.match(back.inbox, /^- \[ \] One\n- \[ \] Two #b \^[a-z0-9]{6}\n  a note\n- \[ \] Three\n$/, 'back where it was, keeping its id');
  assert.equal(back.trash, '- [ ] Gone from:Tasks.md deleted:2026-11-20 ^aaaaaa\n');
});

test('a deleted Tasks.md task keeps its fields and its id, and a repeating one gets no next copy', async () => {
  const store = memory('', '- [ ] Gym when:2026-11-30 repeat:weekly ^keepme\n');
  const out = await save(store, trash('tasks', listsOf(parseAll(store.files!), TODAY).today[0]!, TODAY).apply);
  assert.deepEqual(out, { inbox: '', tasks: '', trash: '- [ ] Gym when:2026-11-30 repeat:weekly from:Tasks.md deleted:2026-12-01 ^keepme\n' });
});

test('a deleted task is in Trash and in no other list, newest deleted first, and is not a done task', () => {
  const trashed = '- [ ] Old from:Inbox.md deleted:2026-11-20 ^aaaaaa\n- [x] Ticked done:2026-11-01 from:Tasks.md deleted:2026-12-01 ^bbbbbb\n'
    + '- [ ] Planned when:2026-12-01 from:Tasks.md deleted:2026-11-25 ^cccccc\n- [ ] No day\n';
  const docs = docsOf('- [ ] Kept\n', '', trashed);
  const lists = listsOf(docs, TODAY);
  assert.deepEqual(lists.trash.map(task => [task.title, task.deleted, task.from]), [
    ['Ticked', '2026-12-01', 'Tasks.md'], ['Planned', '2026-11-25', 'Tasks.md'], ['Old', '2026-11-20', 'Inbox.md'], ['No day', undefined, undefined],
  ]);
  assert.deepEqual([lists.inbox.map(task => task.title), lists.today, lists.upcoming, lists.anytime], [['Kept'], [], [], []]);
  assert.deepEqual(doneOf(docs), []);
});

test('from and deleted are fields only in Trash.md: elsewhere they are words of the title', async () => {
  const before = '- [ ] Refund from:amazon deleted:2026-01-01\n';
  const store = memory(before);
  const task = listsOf(parseAll(store.files!), TODAY).inbox[0]!;
  assert.equal(task.title, 'Refund from:amazon deleted:2026-01-01');
  const deleted = trash('inbox', task, TODAY);
  const out = await save(store, deleted.apply);
  const found = listsOf(parseAll(out), TODAY).trash[0]!;
  assert.deepEqual([found.title, found.from, found.deleted], ['Refund from:amazon deleted:2026-01-01', 'Inbox.md', '2026-12-01']);
  const back = await save(store, restore(found));
  assert.match(back.inbox, /^- \[ \] Refund from:amazon deleted:2026-01-01 \^[a-z0-9]{6}\n$/);
  assert.equal(back.trash, '');
});

test('restoring a task moves its lines to the end of the list it was deleted from, without from and deleted', async () => {
  const trashed = '# Trash\n- [ ] Two #b from:Tasks.md deleted:2026-11-30 ^abc123\n  a note\n- [ ] Other from:Inbox.md deleted:2026-11-30 ^def456\n';
  const store = memory('- [ ] One\n', '- [ ] Old\n', trashed);
  const two = listsOf(parseAll(store.files!), TODAY).trash[0]!;
  const out = await save(store, restore(two));
  assert.deepEqual(out, {
    inbox: '- [ ] One\n', tasks: '- [ ] Old\n- [ ] Two #b ^abc123\n  a note\n', trash: '# Trash\n- [ ] Other from:Inbox.md deleted:2026-11-30 ^def456\n',
  });
  assert.deepEqual(writes(store), ['write tasks', 'write trash']);
});

test('a task whose from names no list the app has, or that has no from, is restored to the Inbox', async () => {
  const store = memory('- [ ] One\n', '', '- [ ] Filed from:"Work/Q1 launch.md" deleted:2026-11-30 ^abc123\n- [ ] Bare\n');
  const [filed, bare] = listsOf(parseAll(store.files!), TODAY).trash;
  assert.equal(filed!.from, 'Work/Q1 launch.md');
  await save(store, restore(filed!));
  const out = await save(store, restore(bare!));
  assert.deepEqual(out, { inbox: '- [ ] One\n- [ ] Filed ^abc123\n- [ ] Bare\n', tasks: '', trash: '' });
});

test('a delete whose second write fails puts Trash.md back and rejects with that write\'s reason', async () => {
  const store = memory('- [ ] One\n');
  store.failWrite = (file, nth) => (file === 'inbox' && nth === 2 ? 'Inbox.md is read-only.' : null);
  await assert.rejects(save(store, trash('inbox', listsOf(parseAll(store.files!), TODAY).inbox[0]!, TODAY).apply), { message: 'Inbox.md is read-only.' });
  assert.deepEqual(store.files, { inbox: '- [ ] One\n', tasks: '', trash: '' });
});

test('a delete whose second write fails removes the Trash.md its first write made', async () => {
  const store = memory('- [ ] One\n');
  store.absent = new Set(['tasks', 'trash']);
  store.failWrite = (file, nth) => (file === 'inbox' && nth === 2 ? 'Inbox.md is read-only.' : null);
  await assert.rejects(save(store, trash('inbox', listsOf(parseAll(store.files!), TODAY).inbox[0]!, TODAY).apply), { message: 'Inbox.md is read-only.' });
  assert.deepEqual(store.files, { inbox: '- [ ] One\n', tasks: '', trash: '' });
  assert.deepEqual([...store.absent].sort(), ['tasks', 'trash'], 'the folder should have no Trash.md again');
  assert.deepEqual(store.log.filter(entry => !entry.startsWith('read')), ['write trash', 'write inbox', 'remove trash']);
});

test('a task no longer where it was is refused by name: deleting a deleted task, restoring a restored one', async () => {
  const store = memory('- [ ] One\n');
  const one = listsOf(parseAll(store.files!), TODAY).inbox[0]!;
  await save(store, trash('inbox', one, TODAY).apply);
  await assert.rejects(save(store, trash('inbox', one, TODAY).apply), { message: '"One" is no longer in the file.' });
  const gone = listsOf(parseAll(store.files!), TODAY).trash[0]!;
  await save(store, restore(gone));
  await assert.rejects(save(store, restore(gone)), { message: '"One" is no longer in the file.' });
});

test('emptying the Trash removes every task of Trash.md with the lines that belong to it, and keeps every other line', async () => {
  const trashed = '---\nnote: kept\n---\n# Trash\n\n- [ ] Old shoes #home from:Tasks.md deleted:2026-11-20 ^abc123\n  size 9\n\n  - [ ] laces\nA line of prose\n'
    + '- [x] Old receipt done:2026-11-01 from:Inbox.md deleted:2026-11-28 ^def456\n- [ ] from:only deleted:2026-11-28\n- [ ] Bare\n';
  const store = memory('- [ ] One\n', '- [ ] Two\n', trashed);
  const out = await save(store, emptyTrash());
  assert.deepEqual(out, { inbox: '- [ ] One\n', tasks: '- [ ] Two\n', trash: '---\nnote: kept\n---\n# Trash\n\nA line of prose\n- [ ] from:only deleted:2026-11-28\n' });
  assert.deepEqual(listsOf(parseAll(out), TODAY).trash, []);
  assert.deepEqual(writes(store), ['write trash']);
});

test('emptying a Trash that holds no task writes nothing, and a byte order mark stays first', async () => {
  for (const trashed of ['', '# Trash\n']) {
    const store = memory('- [ ] One\n', '', trashed);
    await save(store, emptyTrash());
    assert.deepEqual(writes(store), [], JSON.stringify(trashed));
  }
  const marked = memory('', '', '﻿- [ ] Gone deleted:2026-11-20\n# Kept\n- [ ] Also gone\n');
  assert.equal((await save(marked, emptyTrash())).trash, '﻿# Kept\n');
  const only = memory('', '', '﻿- [ ] Gone\n');
  assert.equal((await save(only, emptyTrash())).trash, '﻿');
});

test('a when typed into a title replaces the one the task has, and the move toast names where that task went', () => {
  const today = '2026-12-08';
  const apply = (text: string, typed: string) => {
    const before = docsOf('', text);
    const open = listsOf(before, today);
    const task = open.today[0] ?? open.upcoming[0] ?? open.anytime[0]!;
    return rename('tasks', task.id, typed, today)(before);
  };
  const later = apply(`- [ ] Renew passport when:${today} #trip\n`, 'Renew passport when:2026-12-15 #trip');
  const moved = listsOf(later, today).upcoming[0]!;
  assert.equal(later.tasks[0]!.text, '- [ ] Renew passport when:2026-12-15 #trip');
  assert.equal(moved.title, 'Renew passport');
  assert.equal(moved.when, '2026-12-15');
  assert.equal(movedToast('today', 'tasks', moved, today), 'Moved to Upcoming · Tue, Dec 15');

  const added = apply('- [ ] Sort the shed\n', 'Sort the shed when:2026-12-15');
  assert.equal(added.tasks[0]!.text, '- [ ] Sort the shed when:2026-12-15');
  assert.equal(movedToast('anytime', 'tasks', listsOf(added, today).upcoming[0]!, today), 'Moved to Upcoming · Tue, Dec 15');

  const someday = apply(`- [ ] Renew passport when:${today}\n`, 'Renew passport when:someday');
  assert.equal(someday.tasks[0]!.text, '- [ ] Renew passport when:someday');
  assert.equal(movedToast('today', 'tasks', listsOf(someday, today).anytime[0]!, today), 'Moved to Anytime');

  const back = apply('- [ ] Renew passport when:2026-12-15\n', `Renew passport when:${today}`);
  assert.equal(back.tasks[0]!.text, `- [ ] Renew passport when:${today}`);
  assert.equal(movedToast('upcoming', 'tasks', listsOf(back, today).today[0]!, today), 'Moved to Today');

  const same = apply(`- [ ] Renew passport when:${today}\n`, `Renew passport when:${today}`);
  assert.equal(same.tasks[0]!.text, `- [ ] Renew passport when:${today}`);
  assert.equal(movedToast('today', 'tasks', listsOf(same, today).today[0]!, today), null, 'the same day leaves the task in Today, so no toast');

  const due = apply('- [ ] Pay rent\n', `Pay rent due:${today}`);
  assert.equal(due.tasks[0]!.text, `- [ ] Pay rent due:${today}`);
  assert.equal(movedToast('anytime', 'tasks', listsOf(due, today).today[0]!, today), 'Moved to Today', 'a typed due that puts the task in Today fires the same toast');
});

test('a day word typed into a title is written as its date, and an Inbox task with a when moves to Tasks.md', () => {
  const today = '2026-12-08';
  const anytime = docsOf('', '- [ ] Sort the shed\n');
  const scheduled = rename('tasks', listsOf(anytime, today).anytime[0]!.id, 'Sort the garage when:tomorrow', today)(anytime);
  assert.equal(scheduled.tasks[0]!.text, '- [ ] Sort the garage when:2026-12-09');
  assert.equal(listsOf(scheduled, today).upcoming[0]!.title, 'Sort the garage');

  const inbox = docsOf('- [ ] Call mum\n- [ ] Stay\n', '');
  const moved = rename('inbox', listsOf(inbox, today).inbox[0]!.id, 'Call mum when:tomorrow #family', today)(inbox);
  assert.equal(serialize(moved.inbox), '- [ ] Stay\n');
  assert.match(serialize(moved.tasks), /^- \[ \] Call mum #family when:2026-12-09 \^[a-z0-9]+\n$/);
  assert.equal(listsOf(moved, today).upcoming[0]!.title, 'Call mum');

  const kept = rename('inbox', listsOf(inbox, today).inbox[0]!.id, 'Call mum #family', today)(inbox);
  assert.equal(serialize(kept.inbox), '- [ ] Call mum #family\n- [ ] Stay\n', 'a rename with no when stays in the Inbox');
});

test('a move toast names the list the task lands in, and a later day, and says nothing when it stays', () => {
  const today = '2026-12-08';
  assert.equal(movedToast('today', 'tasks', { when: '2026-12-11' }, today), 'Moved to Upcoming · Fri, Dec 11');
  assert.equal(movedToast('today', 'tasks', { when: '2025-12-12' }, '2025-12-08'), 'Moved to Upcoming · Fri, Dec 12');
  assert.equal(movedToast('anytime', 'tasks', { when: '2026-12-11T09:30' }, today), 'Moved to Upcoming · Fri, Dec 11', 'a time is not part of the day');
  assert.equal(movedToast('today', 'tasks', { when: '2027-01-15' }, today), 'Moved to Upcoming · Fri, Jan 15, 2027', 'a day in another year names the year');
  assert.equal(movedToast('upcoming', 'tasks', { when: '2026-12-08' }, today), 'Moved to Today');
  assert.equal(movedToast('upcoming', 'tasks', { when: '2026-11-01' }, today), 'Moved to Today', 'a past day is Today');
  assert.equal(movedToast('today', 'tasks', {}, today), 'Moved to Anytime');
  assert.equal(movedToast('today', 'tasks', { when: 'someday' }, today), 'Moved to Anytime', 'someday is Anytime, the list the app shows it in');
  assert.equal(movedToast('inbox', 'tasks', { when: today }, today), 'Moved to Today', 'an Inbox task given a when is then in Tasks.md');
  assert.equal(movedToast('anytime', 'tasks', { due: today }, today), 'Moved to Today', 'a due day of today puts the task in Today');
  assert.equal(movedToast('upcoming', 'tasks', { when: '2026-12-20', due: today }, today), 'Moved to Today', 'a due day by today wins over a later when');

  assert.equal(movedToast('today', 'tasks', { when: today }, today), null, 'a when of today leaves a Today task where it is');
  assert.equal(movedToast('today', 'tasks', { when: '2026-12-01' }, today), null, 'a past when stays in Today');
  assert.equal(movedToast('today', 'tasks', { when: '2026-12-20', due: today }, today), null, 'due today keeps a later when in Today');
  assert.equal(movedToast('upcoming', 'tasks', { when: '2026-12-20' }, today), null, 'another later day stays in Upcoming');
  assert.equal(movedToast('anytime', 'tasks', { when: 'someday' }, today), null);
  assert.equal(movedToast('anytime', 'tasks', {}, today), null);
  assert.equal(movedToast('inbox', 'inbox', { when: '2026-12-20' }, today), null, 'an Inbox.md task stays in the Inbox whatever its when');
});
