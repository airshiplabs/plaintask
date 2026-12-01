// folder.test.ts - the task folder's rules (packages/core/src/folder.ts): which list a task is in, what each change
// writes to which file, and how a change is saved.
//   node --experimental-strip-types --test tests/folder.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  add, added, complete, completion, doneOf, FolderGone, listsOf, parseAll, planForToday, readFiles, rename, reopen, repeatChange, save, Unreadable,
  type FileId, type ListId, type Storage, type Texts,
} from '../packages/core/src/folder.ts';

const TODAY = '2026-12-01';
const TOMORROW = '2026-12-02';

interface Memory extends Storage { files: Record<FileId, string> | null; log: string[]; failWrite?: (file: FileId, nth: number) => string | null }
function memory(inbox = '', tasks = ''): Memory {
  const store: Memory = {
    files: { inbox, tasks },
    log: [],
    async read(file) { store.log.push('read ' + file); return store.files ? store.files[file] : null; },
    async write(file, text) {
      store.log.push('write ' + file);
      const why = store.failWrite?.(file, store.log.filter(entry => entry.startsWith('write')).length);
      if (why) throw new Error(why);
      if (!store.files) throw new Error('gone');
      store.files[file] = text;
    },
  };
  return store;
}
const writes = (store: Memory) => store.log.filter(entry => entry.startsWith('write'));
const docsOf = (inbox: string, tasks: string) => parseAll({ inbox, tasks });
const titles = (inbox: string, tasks: string, today = TODAY) => {
  const lists = listsOf(docsOf(inbox, tasks), today);
  return Object.fromEntries(Object.entries(lists).map(([list, found]) => [list, found.map(task => task.title)]));
};

test('an open task of Inbox.md is in the Inbox whatever its dates', () => {
  const found = titles('- [ ] Plain\n- [ ] Planned when:2026-12-01\n- [ ] Later when:2027-01-01\n- [ ] Due due:2026-11-01\n- [x] Done\n', '');
  assert.deepEqual(found, { inbox: ['Plain', 'Planned', 'Later', 'Due'], today: [], upcoming: [], anytime: [] });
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
  });
});

test('Upcoming is in order of day, the other lists in file order', () => {
  const found = titles('', '- [ ] Third when:2026-12-20\n- [ ] B\n- [ ] First when:2026-12-02\n- [ ] A\n- [ ] Second when:2026-12-02T08:00\n');
  assert.deepEqual(found.upcoming, ['First', 'Second', 'Third']);
  assert.deepEqual(found.anytime, ['B', 'A']);
});

test('a task added to a list goes to that list\'s file with that list\'s when', async () => {
  const wrote: Record<ListId, Texts> = {
    inbox: { inbox: '- [ ] Call the tiler\n', tasks: '' },
    today: { inbox: '', tasks: '- [ ] Call the tiler when:2026-12-01\n' },
    upcoming: { inbox: '', tasks: '- [ ] Call the tiler when:2026-12-02\n' },
    anytime: { inbox: '', tasks: '- [ ] Call the tiler\n' },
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
  assert.deepEqual(store.log, ['read inbox', 'read tasks', 'write inbox']);
});

test('a change that alters nothing writes nothing and creates no file', async () => {
  const store = memory('- [x] One done:2026-11-30\n');
  const one = doneOf(parseAll(store.files!))[0]!;
  const out = await save(store, complete(one.file, one.task.id, TODAY));
  assert.deepEqual(out, { inbox: '- [x] One done:2026-11-30\n', tasks: '' });
  assert.deepEqual(writes(store), []);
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
  await save(store, rename('inbox', lists.inbox[0]!.id, 'Uno #a'));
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
  assert.deepEqual(store.files, { inbox: '- [ ] One\n', tasks: '- [ ] Old\n' });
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
