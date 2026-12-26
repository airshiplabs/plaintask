// storage.test.ts - what @plaintask/core asks of a Storage, checked against the CLI's task folder on disk
// (apps/cli/src/storage.ts) and against a Storage kept in memory, and what the one on disk refuses.
//   node --experimental-strip-types --test tests/storage.test.ts
import assert from 'node:assert/strict';
import { chmod, link, lstat, mkdir, mkdtemp, readdir, readFile, readlink, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fsStorage, readTree } from '../apps/cli/src/storage.ts';
import { findLines, projectLines } from '../packages/core/src/catalog.ts';
import type { FileId, Storage } from '../packages/core/src/folder.ts';

interface Made { readonly storage: Storage; remove(): Promise<void> }

async function inMemory(): Promise<Made> {
  let files: Partial<Record<FileId, string>> | null = {};
  return {
    storage: {
      async read(file) { return files ? files[file] ?? '' : null; },
      async write(file, text) { if (!files) throw new Error('Could not save: the folder is gone'); const made = files[file] === undefined; files[file] = text; return made; },
      async remove(file) { if (files) delete files[file]; },
    },
    async remove() { files = null; },
  };
}

const folders: string[] = [];
async function tempFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'plaintask-storage-'));
  folders.push(folder);
  return folder;
}
async function onDisk(): Promise<Made> {
  const folder = await tempFolder();
  return { storage: fsStorage(folder), remove: () => rm(folder, { recursive: true }) };
}
test.after(() => Promise.all(folders.map(folder => rm(folder, { recursive: true, force: true }))));

const AWKWARD = '﻿# Inbox\r\n\r\n- [ ] Café run\n- [x] Done done:2026-11-30\r\n- [ ] No newline at the end';

for (const [kind, make] of [['in memory', inMemory], ['on disk', onDisk]] as const) {
  test('a folder with no file reads as an empty text (' + kind + ')', async () => {
    const { storage } = await make();
    assert.equal(await storage.read('inbox'), '');
    assert.equal(await storage.read('tasks'), '');
  });

  test('what is written is what is read, byte for byte (' + kind + ')', async () => {
    const { storage } = await make();
    await storage.write('inbox', AWKWARD);
    assert.equal(await storage.read('inbox'), AWKWARD);
  });

  test('writing one file leaves the other as it was (' + kind + ')', async () => {
    const { storage } = await make();
    await storage.write('inbox', '- [ ] One\n');
    await storage.write('tasks', '- [ ] Two\n');
    await storage.write('inbox', '- [x] One\n');
    assert.equal(await storage.read('tasks'), '- [ ] Two\n');
  });

  test('a write says whether it made the file, and a removed file reads as an empty text (' + kind + ')', async () => {
    const { storage } = await make();
    assert.equal(await storage.write('trash', ''), true, 'the first write makes Trash.md');
    assert.equal(await storage.write('trash', '- [ ] Old\n'), false, 'a second write replaces it');
    await storage.remove('trash');
    assert.equal(await storage.read('trash'), '');
    assert.equal(await storage.write('trash', '- [ ] Old\n'), true, 'a write after the remove makes it again');
    await storage.remove('inbox');
  });

  test('a folder that is gone reads as null, and a write to it is refused (' + kind + ')', async () => {
    const { storage, remove } = await make();
    await remove();
    assert.equal(await storage.read('inbox'), null);
    await assert.rejects(storage.write('inbox', '- [ ] One\n'), /Could not save/);
    assert.equal(await storage.read('inbox'), null, 'the write did not bring the folder back');
  });
}

test('reading a folder creates no file in it', async () => {
  const folder = await tempFolder();
  await fsStorage(folder).read('inbox');
  await fsStorage(folder).read('tasks');
  assert.deepEqual(await readdir(folder), []);
});

test('removing a file removes only that file', async () => {
  const folder = await tempFolder();
  await fsStorage(folder).write('inbox', '- [ ] One\n');
  await fsStorage(folder).write('trash', '');
  await fsStorage(folder).remove('trash');
  assert.deepEqual(await readdir(folder), ['Inbox.md']);
});

test('the bytes on disk are the text as UTF-8, and a write leaves no temporary file', async () => {
  const folder = await tempFolder();
  await fsStorage(folder).write('inbox', AWKWARD);
  assert.deepEqual(await readFile(join(folder, 'Inbox.md')), Buffer.from(AWKWARD, 'utf8'));
  assert.deepEqual(await readdir(folder), ['Inbox.md']);
});

test('a file that is not UTF-8 is not read, and is left as it is', async () => {
  const folder = await tempFolder(), path = join(folder, 'Inbox.md'), latin1 = Buffer.from([0x2d, 0x20, 0x5b, 0x20, 0x5d, 0x20, 0xe9, 0x0a]);
  await writeFile(path, latin1);
  await assert.rejects(fsStorage(folder).read('inbox'), { message: path + ' is not UTF-8 text, so Plaintask will not change it.' });
  assert.deepEqual(await readFile(path), latin1);
});

test('an existing file keeps its permissions', async () => {
  const folder = await tempFolder(), path = join(folder, 'Tasks.md');
  await writeFile(path, '- [ ] One\n');
  await chmod(path, 0o640);
  await fsStorage(folder).write('tasks', '- [x] One\n');
  assert.equal((await stat(path)).mode & 0o7777, 0o640);
});

test('a symlinked file stays a symlink, and the file it names gets the text', async () => {
  const folder = await tempFolder(), elsewhere = await tempFolder(), real = join(elsewhere, 'real.md'), path = join(folder, 'Inbox.md');
  await writeFile(real, '- [ ] One\n');
  await symlink(real, path);
  await fsStorage(folder).write('inbox', '- [x] One\n');
  assert.equal((await lstat(path)).isSymbolicLink(), true);
  assert.equal(await readlink(path), real);
  assert.equal(await readFile(real, 'utf8'), '- [x] One\n');
});

test('a hard-linked file is refused and left as it is', async () => {
  const folder = await tempFolder(), path = join(folder, 'Inbox.md');
  await writeFile(path, '- [ ] One\n');
  await link(path, join(folder, 'second-name.md'));
  await assert.rejects(fsStorage(folder).write('inbox', '- [x] One\n'), /has a hard link, which a save would leave with the old text, so Plaintask will not change it\. A symlink works\.$/);
  assert.equal(await readFile(path, 'utf8'), '- [ ] One\n');
});

test('a read-only file is refused and left as it is', async () => {
  const folder = await tempFolder(), path = join(folder, 'Inbox.md');
  await writeFile(path, '- [ ] One\n');
  await chmod(path, 0o444);
  await assert.rejects(fsStorage(folder).write('inbox', '- [x] One\n'), /is read-only or locked, so Plaintask will not change it\.$/);
  assert.equal(await readFile(path, 'utf8'), '- [ ] One\n');
  assert.deepEqual(await readdir(folder), ['Inbox.md']);
});

test('a task folder reads only ignore and order inside its root .plaintask folder', async () => {
  const folder = await tempFolder();
  await mkdir(join(folder, '.plaintask', 'cache'), { recursive: true });
  await writeFile(join(folder, '.plaintask', 'ignore'), 'Archive/\n');
  await writeFile(join(folder, '.plaintask', 'order'), 'Work/\n');
  await writeFile(join(folder, '.plaintask', 'private.md'), Buffer.from([0xff]));
  await writeFile(join(folder, '.plaintask', 'cache', 'private.md'), Buffer.from([0xff]));
  assert.deepEqual(await readTree(folder), [
    { path: '.plaintask/ignore', kind: 'file', text: 'Archive/\n' },
    { path: '.plaintask/order', kind: 'file', text: 'Work/\n' },
  ]);
});

test('a .plaintask folder inside an area stays hidden', async () => {
  const folder = await tempFolder();
  await mkdir(join(folder, 'Work', '.plaintask'), { recursive: true });
  await writeFile(join(folder, 'Work', '.plaintask', 'Secret.md'), '- [ ] Private task\n');
  assert.deepEqual(await readTree(folder), [{ path: 'Work', kind: 'dir' }]);
});

test('ignored files and folders are skipped before their contents are read', async () => {
  const folder = await tempFolder();
  await mkdir(join(folder, '.plaintask'));
  await mkdir(join(folder, 'Archive'));
  await writeFile(join(folder, '.plaintask', 'ignore'), '# Excluded\nArchive///\nPrivate.md\n!keep Launch 2.md\n');
  await writeFile(join(folder, 'Archive', 'Legacy.md'), Buffer.from([0xff]));
  await writeFile(join(folder, 'Private.md'), Buffer.from([0xff]));
  await writeFile(join(folder, 'Launch 2.md'), '- [ ] Ship\n');
  const entries = await readTree(folder);
  assert.deepEqual(entries?.map(entry => entry.path).sort(), ['.plaintask/ignore', 'Launch 2.md', 'Private.md']);
  assert.equal(entries?.find(entry => entry.path === 'Launch 2.md')?.text, '- [ ] Ship\n');
});

test('reading ignore rules leaves a symbolic link to the metadata folder alone', async () => {
  const folder = await tempFolder(), elsewhere = await tempFolder();
  await writeFile(join(elsewhere, 'ignore'), Buffer.from([0xff]));
  await symlink(elsewhere, join(folder, '.plaintask'));
  await writeFile(join(folder, 'Launch.md'), '- [ ] Ship\n');
  assert.deepEqual(await fsStorage(folder).readRoot!(), { names: ['Launch.md'], ignore: '' });
  assert.deepEqual(await readTree(folder), [{ path: 'Launch.md', kind: 'file', text: '- [ ] Ship\n' }]);
});

test('reading ignore rules leaves a symbolic link to the ignore file alone', async () => {
  const folder = await tempFolder(), elsewhere = await tempFolder();
  await writeFile(join(elsewhere, 'ignore'), Buffer.from([0xff]));
  await mkdir(join(folder, '.plaintask'));
  await symlink(join(elsewhere, 'ignore'), join(folder, '.plaintask', 'ignore'));
  await writeFile(join(folder, 'Launch.md'), '- [ ] Ship\n');
  assert.deepEqual(await fsStorage(folder).readRoot!(), { names: ['Launch.md'], ignore: '' });
  assert.deepEqual(await readTree(folder), [{ path: 'Launch.md', kind: 'file', text: '- [ ] Ship\n' }]);
});

test('reading ignore rules leaves a file named .plaintask alone', async () => {
  const folder = await tempFolder();
  await writeFile(join(folder, '.plaintask'), 'Not a directory\n');
  await writeFile(join(folder, 'Launch.md'), '- [ ] Ship\n');
  const root = await fsStorage(folder).readRoot!();
  assert.deepEqual([...root!.names].sort(), ['.plaintask', 'Launch.md']);
  assert.equal(root!.ignore, '');
  assert.deepEqual(await readTree(folder), [{ path: 'Launch.md', kind: 'file', text: '- [ ] Ship\n' }]);
});

test('ignored originals still hide their conflict copies from projects and find', async () => {
  const folder = await tempFolder();
  await mkdir(join(folder, '.plaintask'));
  await writeFile(join(folder, '.plaintask', 'ignore'), 'Private.md\n');
  await writeFile(join(folder, 'Private.md'), Buffer.from([0xff]));
  await writeFile(join(folder, 'Private 2.md'), '- [ ] Search secret\n');
  await writeFile(join(folder, 'Public.md'), '- [ ] Search public\n');
  const entries = await readTree(folder);
  assert.ok(entries);
  assert.deepEqual(projectLines(entries), ['Public']);
  assert.deepEqual(findLines(entries, 'secret', '2026-12-15'), []);
});

test('ignoring metadata does not disable ordering or kept conflict copies', async () => {
  const folder = await tempFolder();
  await mkdir(join(folder, '.plaintask'));
  await writeFile(join(folder, '.plaintask', 'ignore'), '.plaintask/\n!keep Phase 2.md\n');
  await writeFile(join(folder, '.plaintask', 'order'), 'Zed.md\nAlpha.md\n');
  for (const name of ['Zed', 'Alpha', 'Phase', 'Phase 2']) await writeFile(join(folder, name + '.md'), '- [ ] Work\n');
  const entries = await readTree(folder);
  assert.ok(entries);
  assert.deepEqual(projectLines(entries), ['Zed', 'Alpha', 'Phase', 'Phase 2']);
});

test('unreadable ignore metadata reports which path could not be read', async () => {
  const folder = await tempFolder(), metadata = join(folder, '.plaintask');
  await mkdir(metadata);
  await chmod(metadata, 0);
  try {
    await assert.rejects(readTree(folder), error => error instanceof Error
      && error.message.startsWith('Could not read ' + join(metadata, 'ignore') + ': ') && error.message.includes('EACCES'));
  } finally {
    await chmod(metadata, 0o700);
  }
});

test('readRoot lists the files with no ignore rules before .plaintask exists', async () => {
  const folder = await tempFolder(), storage = fsStorage(folder);
  await writeFile(join(folder, 'Inbox.md'), '');
  assert.deepEqual(await storage.readRoot!(), { names: ['Inbox.md'], ignore: '' });
  assert.deepEqual(await readdir(folder), ['Inbox.md']);
});

test('readRoot names the files beside Inbox.md, not the folders, with what .plaintask/ignore says', async () => {
  const folder = await tempFolder(), storage = fsStorage(folder);
  await mkdir(join(folder, '.plaintask'));
  await mkdir(join(folder, 'Work 2.md'));
  await writeFile(join(folder, 'Inbox.md'), '');
  await writeFile(join(folder, 'Inbox 2.md'), '');
  const bare = await storage.readRoot!();
  assert.deepEqual([[...bare!.names].sort(), bare!.ignore], [['Inbox 2.md', 'Inbox.md'], '']);
  await writeFile(join(folder, '.plaintask', 'ignore'), '!keep Inbox 2.md\n');
  assert.equal((await storage.readRoot!())!.ignore, '!keep Inbox 2.md\n');
  await rm(folder, { recursive: true });
  assert.equal(await storage.readRoot!(), null);
});
