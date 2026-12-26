import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fsStorage, readTree } from '../apps/cli/src/storage.ts';
import { parse, serialize, tasks } from '../packages/core/src/inbox.ts';
import { BoxRefused, fileIdOf, openFile, sealFile, syncKeys } from '../packages/core/src/sync-crypto.ts';

test('a sync box authenticates the file id, version and ciphertext', async () => {
  // A single seal with a fixed test nonce makes the bytes reproducible.
  const keys = await syncKeys({ subtle: crypto.subtle, getRandomValues: bytes => bytes.fill(7) }, new Uint8Array(32));
  const file = { path: 'Inbox.md', text: '- [ ] Water plants\n' };
  const id = await fileIdOf(keys, file.path);
  const box = await sealFile(keys, id, 3, file);
  assert.deepEqual(await openFile(keys, id, 3, box), file);
  await assert.rejects(openFile(keys, await fileIdOf(keys, 'Garden.md'), 3, box), BoxRefused);
  await assert.rejects(openFile(keys, id, 4, box), BoxRefused);
  const bytes = Buffer.from(box, 'base64url');
  bytes[13] ^= 1; // First ciphertext byte after the version and 12-byte nonce.
  await assert.rejects(openFile(keys, id, 3, bytes.toString('base64url')), BoxRefused);
});

test('project saves and removals require a relative path inside the task folder', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'projects-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const folder = join(dir, 'Tasks');
  await mkdir(folder);
  const storage = fsStorage(folder);
  const other = join(dir, 'Notes.md');
  await writeFile(other, 'notes');
  for (const path of [other, '../Notes.md', 'Garden/../Notes.md', './Notes.md', 'Garden//Notes.md', '']) {
    assert.throws(() => storage.writeProject(path, 'new'), /leaves the task folder/);
    assert.throws(() => storage.removeProject(path), /leaves the task folder/);
  }
  assert.equal(await readFile(other, 'utf8'), 'notes');
  await storage.writeProject('Garden.md', 'plants');
  assert.equal(await readFile(join(folder, 'Garden.md'), 'utf8'), 'plants');
});

test('the CLI scan skips linked files, folders and ignore metadata', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'scan-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const folder = join(dir, 'Tasks');
  await mkdir(folder);
  await writeFile(join(folder, 'Garden.md'), 'plants');
  await writeFile(join(dir, 'Notes.md'), 'notes');
  await writeFile(join(dir, 'ignore'), 'Garden.md\n');
  await symlink(join(dir, 'Notes.md'), join(folder, 'Notes.md'));
  await symlink(dir, join(folder, 'Archive'));
  await symlink(dir, join(folder, '.plaintask'));
  assert.deepEqual(await readTree(folder), [{ path: 'Garden.md', kind: 'file', text: 'plants' }]);
  assert.equal((await fsStorage(folder).readRoot()).ignore, '');
});

test('quoted Trash paths keep escaped quotes and field-like text inside the path', () => {
  const text = String.raw`- [ ] Read from:"Notes \"draft\" due:2026-01-01 #book.md" due:"2026-03-01"` + '\r\n';
  const doc = parse(text);
  const [task] = tasks(doc, true);
  assert.equal(task.from, 'Notes "draft" due:2026-01-01 #book.md');
  assert.equal(task.due, '2026-03-01');
  assert.deepEqual(task.tags, []);
  assert.equal(serialize(doc), text);
});

test('an unclosed field and a duplicate date stay in the title', () => {
  const [task] = tasks(parse('- [ ] Read when:"later due:"2026-03-01" due:2026-04-01'));
  assert.equal(task.title, 'Read when:"later due:2026-04-01');
  assert.equal(task.when, undefined);
  assert.equal(task.due, '2026-03-01');
});
