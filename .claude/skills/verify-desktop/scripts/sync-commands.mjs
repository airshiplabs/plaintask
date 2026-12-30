// The sync commands used by the headless desktop page.
import { randomBytes } from 'node:crypto';
import fsp from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

export function syncCommands({ p, state, opts, emitAll, save, statusFile }) {
  const OLD_ROUND =
    "This device signed out of Pro sync or chose another task folder after this sync round began, so Plaintask did not use this round's read or write.";
  const REVOKED = 'This device was signed out of Pro sync. Sign in again.';
  const RECORDS = ['device.json', 'state.json'],
    MAX_SYNC_FILE_BYTES = 4 * 1024 * 1024;
  const utf8 = (bytes) => {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      return null;
    }
  };
  const sameRound = (generation) => {
    if (generation !== state.generation) throw OLD_ROUND;
  };
  const chosenFolder = () => {
    if (!state.chosen) throw 'No task folder is chosen yet.';
    return p.tasks;
  };
  const recordFile = (name) => {
    if (!RECORDS.includes(name)) throw JSON.stringify(name) + ' is not a Pro sync record.';
    return join(p.sync, name);
  };
  const textOf = (file) =>
    fsp.readFile(file, 'utf8').catch((e) => {
      if (e.code === 'ENOENT') return null;
      throw 'Could not read ' + file + ': ' + e.message;
    });
  async function writePrivate(file, text) {
    await fsp.mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const temp = join(
      dirname(file),
      '.' + basename(file) + '.' + process.pid + '.' + randomBytes(8).toString('hex') + '.tmp',
    );
    try {
      await fsp.writeFile(temp, text, { mode: 0o600 });
      await fsp.rename(temp, file);
    } catch (e) {
      await fsp.rm(temp, { force: true }).catch(() => {});
      throw e;
    }
  }
  function refusedPath(rel) {
    const parts = rel.split('/'),
      plaintask = parts[0] === '.plaintask';
    if (rel.startsWith('/') || parts.includes('..') || parts.includes('.'))
      return rel + ' is not inside the task folder.';
    if (parts.includes('')) return rel + ' is not a file name.';
    if (parts.some((part, i) => part.startsWith('.') && !(plaintask && i === 0)))
      return rel + ' is in a hidden folder.';
    return (plaintask ? parts.length === 2 : /.\.md$/i.test(rel)) ? null : rel + ' is not a file Pro sync keeps.';
  }
  const holdsSyncedFiles = (rel) =>
    rel.split('/')[0] === '.plaintask' ? !rel.includes('/') : !rel.split('/').some((part) => part.startsWith('.'));
  async function syncedFile(rel) {
    const refused = refusedPath(rel);
    if (refused) throw refused;
    let path = p.tasks;
    for (const part of rel.split('/')) {
      path = join(path, part);
      const found = await fsp.lstat(path).catch((e) => {
        if (e.code === 'ENOENT') return null;
        throw 'Could not read ' + path + ': ' + e.message;
      });
      if (found === null) break;
      if (found.isSymbolicLink()) throw rel + ' is a symbolic link or in one, so Pro sync leaves it out.';
    }
    return join(p.tasks, rel);
  }
  async function scan() {
    if (!(await fsp.stat(p.tasks).catch(() => null))?.isDirectory()) return null;
    const entries = [];
    const walk = async (dir, prefix) => {
      for (const item of await fsp.readdir(dir, { withFileTypes: true })) {
        const rel = prefix + item.name,
          full = join(dir, item.name);
        if (item.isSymbolicLink()) {
          if (!refusedPath(rel) || holdsSyncedFiles(rel))
            entries.push({ path: rel, size: 0, modified: 0, skipped: 'symlink' });
          continue;
        }
        if (item.isDirectory()) {
          if (holdsSyncedFiles(rel)) await walk(full, rel + '/');
          continue;
        }
        if (refusedPath(rel) || !item.isFile()) continue;
        const meta = await fsp.stat(full);
        const skipped =
          meta.size > MAX_SYNC_FILE_BYTES ? 'too-large' : utf8(await fsp.readFile(full)) === null ? 'not-utf8' : null;
        entries.push({ path: rel, size: meta.size, modified: Math.floor(meta.mtimeMs), ...(skipped && { skipped }) });
      }
    };
    await walk(p.tasks, '');
    return entries;
  }
  return {
    read_sync_record: ({ name }) => textOf(recordFile(name)),
    write_sync_record: async ({ generation, name, text }) => {
      sameRound(generation);
      await writePrivate(recordFile(name), text);
      return null;
    },
    sync_generation: () => state.generation,
    sync_scan: async ({ generation }) => {
      chosenFolder();
      const entries = await scan();
      sameRound(generation);
      return entries;
    },
    sync_read: async ({ generation, path }) => {
      chosenFolder();
      const file = await syncedFile(path);
      const bytes = await fsp.readFile(file).catch((e) => {
        if (e.code === 'ENOENT') return null;
        throw 'Could not read ' + file + ': ' + e.message;
      });
      const text = bytes === null ? null : utf8(bytes);
      if (bytes !== null && text === null) throw file + ' is not UTF-8 text, so Plaintask will not sync it.';
      sameRound(generation);
      return text;
    },
    sync_write: async ({ generation, path, text }) => {
      chosenFolder();
      sameRound(generation);
      if (!(await fsp.stat(p.tasks).catch(() => null))?.isDirectory())
        throw 'The task folder ' + p.tasks + ' cannot be found.';
      const file = await syncedFile(path);
      await fsp.mkdir(dirname(file), { recursive: true });
      await save(file, text);
      return null;
    },
    sync_remove: async ({ generation, path }) => {
      chosenFolder();
      sameRound(generation);
      await fsp.rm(await syncedFile(path), { force: true });
      return null;
    },
    publish_sync_status: async ({ generation, text }) => {
      let status;
      try {
        status = JSON.parse(text);
      } catch (e) {
        throw 'The sync status is not JSON: ' + e.message;
      }
      sameRound(generation);
      await writePrivate(statusFile, text);
      emitAll('sync-status', status);
      return null;
    },
    read_sync_status: () => textOf(statusFile),
    sign_out_sync: async ({ reason = null, generation = null }) => {
      if (reason !== null && reason !== 'revoked')
        throw JSON.stringify(reason) + ' is not a reason to sign out of Pro sync.';
      if (generation !== null && generation !== state.generation) return null;
      state.generation++;
      const device = await textOf(recordFile('device.json')).catch(() => null);
      let folder = '';
      try {
        folder = String(JSON.parse(device ?? '{}').folder ?? '');
      } catch {
        folder = '';
      }
      for (const name of RECORDS) await fsp.rm(recordFile(name), { force: true });
      const now = Date.now(),
        status = {
          v: 1,
          state: reason ? 'error' : 'off',
          message: reason ? REVOKED : '',
          folder,
          since: now,
          synced: 0,
          updated: now,
        };
      await writePrivate(statusFile, JSON.stringify(status));
      emitAll('sync-status', status);
      return null;
    },
    device_name: () => opts.mac ?? 'Test Mac',
  };
}
