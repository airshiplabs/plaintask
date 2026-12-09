// storage.test.ts - what @plaintask/core asks of a Storage, checked against the CLI's task folder on disk
// (apps/cli/src/storage.ts) and against a Storage kept in memory, and what the one on disk refuses.
//   node --experimental-strip-types --test tests/storage.test.ts
import assert from 'node:assert/strict';
import { chmod, link, lstat, mkdir, mkdtemp, readdir, readFile, readlink, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fsStorage, keepCopies, mergeCopies, moveRel, readRel } from '../apps/cli/src/storage.ts';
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

test('a symlink that points out of the folder is not read or moved, and a nested path is refused', async () => {
  const folder = await tempFolder(), outside = await tempFolder(), secret = join(outside, 'secret');
  await writeFile(secret, 'secret\n');
  await symlink(secret, join(folder, 'Inbox 2.md'));
  await assert.rejects(readRel(folder, 'Inbox 2.md'), /outside the task folder/);
  await assert.rejects(moveRel(folder, 'Inbox 2.md', '.plaintask/conflicts/Inbox 2.md'), /outside the task folder/);
  assert.equal(await readFile(secret, 'utf8'), 'secret\n');
  await writeFile(join(folder, 'Notes.md'), 'copy\n');
  await assert.rejects(moveRel(folder, 'Notes.md', 'notes/secret.md'), /outside the task folder/);
  const archive = join(folder, '.plaintask', 'conflicts', 'Notes.md');
  await mkdir(join(folder, '.plaintask', 'conflicts'), { recursive: true });
  await writeFile(archive, 'kept\n');
  await assert.rejects(moveRel(folder, 'Notes.md', '.plaintask/conflicts/Notes.md'), /already there/);
  assert.equal(await readFile(join(folder, 'Notes.md'), 'utf8'), 'copy\n');
  assert.equal(await readFile(archive, 'utf8'), 'kept\n');
});

test('keep and merge do not follow a symlinked .plaintask out of the folder', async () => {
  const folder = await tempFolder(), outside = await tempFolder();
  const inbox = '- [ ] Buy milk\n', copy = '- [ ] From the other phone\n';
  await writeFile(join(folder, 'Inbox.md'), inbox);
  await writeFile(join(folder, 'Inbox 2.md'), copy);
  await symlink(outside, join(folder, '.plaintask'));
  await assert.rejects(keepCopies(folder, 'Inbox 2.md'), /outside the task folder/);
  await assert.rejects(mergeCopies(folder, 'Inbox 2.md', new Date('2026-12-09T18:00:00Z')), /outside the task folder/);
  assert.equal(await readFile(join(folder, 'Inbox.md'), 'utf8'), inbox);
  assert.equal(await readFile(join(folder, 'Inbox 2.md'), 'utf8'), copy);
  assert.deepEqual(await readdir(outside), []);
});

test('merge does not follow a symlinked .plaintask/conflicts out of the folder', async () => {
  const folder = await tempFolder(), outside = await tempFolder();
  const inbox = '- [ ] Buy milk\n', copy = '- [ ] From the other phone\n';
  await writeFile(join(folder, 'Inbox.md'), inbox);
  await writeFile(join(folder, 'Inbox 2.md'), copy);
  await mkdir(join(folder, '.plaintask'));
  await symlink(outside, join(folder, '.plaintask', 'conflicts'));
  await assert.rejects(mergeCopies(folder, 'Inbox 2.md', new Date('2026-12-09T18:00:00Z')), /outside the task folder/);
  assert.equal(await readFile(join(folder, 'Inbox.md'), 'utf8'), inbox);
  assert.equal(await readFile(join(folder, 'Inbox 2.md'), 'utf8'), copy);
  assert.deepEqual(await readdir(outside), []);
});

test('merge of a hard-linked copy writes nothing', async () => {
  const folder = await tempFolder(), outside = await tempFolder();
  const inbox = '- [ ] Buy milk\n', copy = '- [ ] From the other phone\n';
  await writeFile(join(folder, 'Inbox.md'), inbox);
  await writeFile(join(outside, 'shared.md'), copy);
  await link(join(outside, 'shared.md'), join(folder, 'Inbox 2.md'));
  await assert.rejects(mergeCopies(folder, 'Inbox 2.md', new Date('2026-12-09T18:00:00Z')), /hard link/);
  assert.equal(await readFile(join(folder, 'Inbox.md'), 'utf8'), inbox);
  assert.equal(await readFile(join(outside, 'shared.md'), 'utf8'), copy);
  assert.equal(await readFile(join(folder, 'Inbox 2.md'), 'utf8'), copy);
});
