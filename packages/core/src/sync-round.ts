// One Pro sync round, including retries when the server has a newer version.
import { localDate } from './dates.ts';
import { BoxRefused, openDeviceName, openFile, sealFile, type SyncKeys } from './sync-crypto.ts';
import { isConflictCopy } from './catalog.ts';
import { conflictCopyName, mergeSyncFile, settleMoves, type Settled } from './sync-merge.ts';
import { SyncRefused, type SyncServer, type UploadFile } from './sync-server.ts';
import { decide, isSyncedPath, pathRefusal, skippedIn, type MineChange, type ServerChange } from './sync-rules.ts';
import type { SyncDeps, SyncDevice, SyncEntry, SyncFolder, SyncStore } from './sync.ts';
import type { SyncState as Shown } from './sync-status.ts';

const UPLOAD_BYTES = 8 * 1024 * 1024;
const EMPTY_UPLOAD_BYTES = '{"files":[]}'.length;
const MAX_FILES = 10000;
const ID_BATCH_SIZE = 256;

/** An upload set split into parts whose request bodies are at most UPLOAD_BYTES each. Boxes and ids are ASCII, so
    a JSON string's length is its size in bytes. */
function inParts<T extends { readonly sent: UploadFile }>(all: readonly T[]): T[][] {
  const parts: T[][] = [];
  let part: T[] = [],
    bytes = EMPTY_UPLOAD_BYTES;
  for (const one of all) {
    const size = JSON.stringify(one.sent).length + 1;
    if (part.length > 0 && bytes + size > UPLOAD_BYTES) {
      parts.push(part);
      part = [];
      bytes = EMPTY_UPLOAD_BYTES;
    }
    part.push(one);
    bytes += size;
  }
  if (part.length > 0) parts.push(part);
  return parts;
}

const tooManyFiles = (count: number) =>
  'Pro sync syncs up to ' +
  MAX_FILES.toLocaleString('en-US') +
  ' files, and this task folder has ' +
  count.toLocaleString('en-US') +
  '. Move some files out of it, then quit Plaintask and open it again.';
const FORMAT = 1;
const MAX_STALE_RETRIES = 3;
const STALE = 409;

const NEWER_FORMAT = 'This task folder uses a newer format. Update Plaintask to sync it.';
const otherFolder = (folder: string) =>
  'Pro sync syncs ' + folder + '. To sync this folder, sign out of Pro sync in Settings, then sign in again.';
const SKIPPED: Record<NonNullable<SyncEntry['skipped']>, string> = {
  symlink: 'is a symbolic link',
  'not-utf8': 'is not UTF-8 text',
  'too-large': 'is larger than 4 MB',
};
const skippedMessage = (skipped: readonly SyncEntry[]) =>
  skipped[0]!.path +
  ' ' +
  SKIPPED[skipped[0]!.skipped!] +
  ', so Pro sync leaves it out.' +
  (skipped.length > 1
    ? ' ' + (skipped.length - 1) + ' more ' + (skipped.length === 2 ? 'file is' : 'files are') + ' left out too.'
    : '');
interface Base {
  readonly path: string;
  readonly version: number;
  readonly text: string | null;
  readonly size?: number;
  readonly modified?: number;
}
interface SyncState {
  seq: number;
  readonly files: Map<string, Base>;
}

/** One file in a round: its base, its entry in the folder, the newer server version, and this device's text. */
interface Row {
  readonly id: string;
  readonly base: Base | undefined;
  entry: SyncEntry | undefined;
  readonly remote: ServerFile | undefined;
  readonly path: string;
  mineText: string | null;
}

/** A file a round writes: `text`, or a removal for null, or only its copies for undefined. `was` is the text the
    decision read, and `done` records the result once the write is on disk. */
interface Pending {
  readonly path: string;
  readonly text: string | null | undefined;
  readonly was: string | null;
  readonly copies: readonly { readonly path: string; readonly text: string }[];
  readonly done: () => void | Promise<void>;
}

/** How much a write grows its file, with its copies. A round writes the file that grows most first, as a save does, so
    a task that moves between two files is never in neither. */
const growth = (pending: Pending) =>
  (pending.text === undefined ? (pending.was?.length ?? 0) : (pending.text?.length ?? 0)) -
  (pending.was?.length ?? 0) +
  pending.copies.reduce((sum, copy) => sum + copy.text.length, 0);

interface ServerFile {
  readonly version: number;
  readonly path: string;
  readonly text: string | null;
  readonly device: string;
}

export function readState(text: string | null): SyncState {
  if (text === null) return { seq: 0, files: new Map() };
  const read = JSON.parse(text) as { seq?: number; files?: Record<string, Base> };
  return { seq: read.seq ?? 0, files: new Map(Object.entries(read.files ?? {})) };
}

const stateText = (state: SyncState) => JSON.stringify({ seq: state.seq, files: Object.fromEntries(state.files) });

interface RoundDeps {
  readonly deps: SyncDeps;
  readonly account: { readonly device: SyncDevice; readonly keys: SyncKeys };
  readonly state: SyncState;
  readonly folder: SyncFolder;
  readonly server: Pick<SyncServer, 'pull' | 'upload' | 'devices'>;
  readonly store: Pick<SyncStore, 'write'>;
  readonly taskFolder: SyncDeps['taskFolder'];
  readonly idOf: (path: string) => Promise<string>;
  readonly leftOutBy: (skipped: readonly SyncEntry[]) => Promise<(id: string, path: string) => boolean>;
  readonly halt: (message: string) => void;
  readonly show: (state: Shown, message?: string) => void;
  readonly openWindow: () => void;
  readonly kick: () => void;
  readonly connected: () => boolean;
  readonly missing: (gone: boolean) => void;
}

export async function runRound(context: RoundDeps, upload: boolean) {
  const {
    deps,
    account,
    state,
    folder,
    server,
    store,
    taskFolder,
    idOf,
    leftOutBy,
    halt,
    show,
    openWindow,
    kick,
    connected,
    missing,
  } = context;
  const pullAll = async (): Promise<{
    readonly seq: number;
    readonly files: Map<string, { readonly version: number; readonly device: string; readonly box: string }>;
  }> => {
    const files = new Map<string, { version: number; device: string; box: string }>();
    let after = state.seq;
    for (;;) {
      const page = await server.pull(account.device.token, after);
      for (const file of page.files) {
        const had = files.get(file.id);
        if (!had || had.version < file.version) files.set(file.id, file);
      }
      after = page.seq;
      if (!page.more) return { seq: after, files };
    }
  };

  /** The newer server versions this device can take, by file id. A box that does not open, names a path Pro sync
      refuses, or goes back to a version this device has seen, is left out. */
  const openPulled = async (
    pulled: Map<string, { readonly version: number; readonly device: string; readonly box: string }>,
  ) => {
    const opened = new Map<string, ServerFile>();
    const refused: string[] = [];
    await Promise.all(
      [...pulled].map(async ([id, file]) => {
        const base = state.files.get(id);
        if (base && file.version <= base.version) return;
        let read;
        try {
          read = await openFile(account.keys, id, file.version, file.box);
        } catch (error) {
          if (!(error instanceof BoxRefused)) throw error;
          refused.push("a file from the server did not open with this account's key, so Pro sync left it out.");
          return;
        }
        const refusal = pathRefusal(read.path);
        if (refusal !== null) {
          refused.push(refusal + ' Pro sync left this file from the server out.');
          return;
        }
        opened.set(id, { version: file.version, path: read.path, text: read.text, device: file.device });
      }),
    );
    return { opened, refused };
  };

  /** The name the device with this id sent, or null when it sent none that opens. */
  const nameOf = async (device: string): Promise<string | null> => {
    try {
      const found = (await server.devices(account.device.token)).find((other) => other.id === device);
      return found?.name ? await openDeviceName(account.keys, device, found.name) : null;
    } catch {
      return null;
    }
  };

  /** Writes one decided file under the folder lock, its conflict copies first, when the file still holds the text the
      decision read. False means the file changed since then: it is skipped this round. */
  const writeUnchanged = (pending: Pending) =>
    deps.run(() =>
      folder.lock(async () => {
        if ((await folder.read(pending.path)) !== pending.was) return false;
        for (const copy of pending.copies) await folder.write(copy.path, copy.text);
        if (pending.text === null) await folder.remove(pending.path);
        else if (pending.text !== undefined) await folder.write(pending.path, pending.text);
        return true;
      }),
    );

  /** Halts and says why when this folder cannot sync: another folder than the one signed in, or a newer format. */
  const folderRefusal = async (): Promise<string | null> => {
    const now = await taskFolder();
    if (now !== null && now !== account.device.folder) return otherFolder(account.device.folder);
    const format = await folder.read('.plaintask/format');
    if (format !== null && Number.parseInt(format.trim(), 10) > FORMAT) return NEWER_FORMAT;
    return null;
  };

  /** Settles the tasks both sides moved (settleMoves), before any file is decided. Under the folder lock it writes each
      conflict copy, then this device's changed files, and adds the copies to `rows`. A write that fails ends the round
      with no upload, and the next round settles again. Null means a file changed since the read: the round ends, and
      the next one reads it again. */
  const settle = async (rows: Row[], taken: Set<string>, day: string): Promise<Settled | null> => {
    const paths = new Set(rows.map((row) => row.path));
    const settled = settleMoves(
      rows
        .filter(
          (row) =>
            row.path.toLowerCase().endsWith('.md') &&
            !isConflictCopy(row.path, paths) &&
            (row.remote !== undefined || row.mineText !== (row.base?.text ?? null)),
        )
        .map((row) => ({
          path: row.path,
          base: row.base?.text ?? null,
          mine: row.mineText,
          server: row.remote ? row.remote.text : (row.base?.text ?? null),
        })),
    );
    if (settled.copied.length === 0) return settled;
    const copies = settled.copied.map((path) => {
      const copy = conflictCopyName(path, deps.deviceName, day, taken);
      taken.add(copy);
      return { path: copy, text: rows.find((row) => row.path === path)!.mineText! };
    });
    const same = await deps.run(() =>
      folder.lock(async () => {
        for (const path of settled.mine.keys())
          if ((await folder.read(path)) !== rows.find((row) => row.path === path)!.mineText) return false;
        for (const copy of copies) await folder.write(copy.path, copy.text);
        for (const [path, text] of settled.mine) await folder.write(path, text);
        return true;
      }),
    );
    if (!same) return null;
    deps.onWritten();
    for (const row of rows) {
      const text = settled.mine.get(row.path);
      if (text !== undefined) {
        row.mineText = text;
        row.entry = undefined;
      }
    }
    for (const copy of copies)
      rows.push({
        id: await idOf(copy.path),
        base: undefined,
        entry: undefined,
        remote: undefined,
        path: copy.path,
        mineText: copy.text,
      });
    return settled;
  };

  const roundOnce = async (upload: boolean) => {
    const pulled = await pullAll();
    const { opened: serverFiles, refused } = await openPulled(pulled.files);
    let applied = true;
    for (const [id, file] of serverFiles) {
      if (file.device !== account.device.device) continue;
      state.files.set(id, { path: file.path, version: file.version, text: file.text });
      serverFiles.delete(id);
    }

    const entries = await folder.scan();
    if (entries === null) {
      missing(true);
      return;
    }
    missing(false);
    const local = new Map<string, SyncEntry>();
    // A cold start otherwise waits for a separate WebCrypto round trip for every file.
    // Keep the scan order even when the IDs finish out of order.
    for (let i = 0; i < entries.length; i += ID_BATCH_SIZE) {
      const batch = entries.slice(i, i + ID_BATCH_SIZE).filter((entry) => !entry.skipped && isSyncedPath(entry.path));
      const ids = await Promise.all(batch.map((entry) => idOf(entry.path)));
      batch.forEach((entry, index) => local.set(ids[index]!, entry));
    }
    const skipped = skippedIn(entries);
    const leftOut = await leftOutBy(skipped);

    const every = new Set([...local.keys(), ...state.files.keys(), ...serverFiles.keys()]);
    const kept = new Set([
      ...local.keys(),
      ...[...serverFiles].filter(([, file]) => file.text !== null).map(([id]) => id),
    ]).size;
    if (kept > MAX_FILES) {
      halt(tooManyFiles(kept));
      return;
    }
    const taken = new Set([
      ...entries.map((entry) => entry.path),
      ...[...state.files.values()].map((file) => file.path),
      ...[...serverFiles.values()].map((file) => file.path),
    ]);
    const day = localDate(new Date(deps.now()));
    const uploads: {
      readonly id: string;
      readonly path: string;
      readonly base: number;
      readonly text: string | null;
      readonly entry?: SyncEntry;
    }[] = [];
    let wrote = false;
    const rows: Row[] = [];
    for (const id of every) {
      const base = state.files.get(id);
      const entry = local.get(id);
      const remote = serverFiles.get(id);
      const path = entry?.path ?? base?.path ?? remote!.path;
      if (leftOut(id, path)) {
        if (remote) applied = false;
        continue;
      }
      const sameAsBase = entry && base && base.size === entry.size && base.modified === entry.modified;
      const mineText = entry === undefined ? null : sameAsBase ? base.text : await folder.read(entry.path);
      rows.push({ id, base, entry, remote, path, mineText });
    }
    const settled = await settle(rows, taken, day);
    if (settled === null) return;
    const writes: Pending[] = [];
    for (const { id, base, entry, remote, path, mineText } of rows) {
      const baseText = base?.text ?? null;
      const mineChange: MineChange =
        baseText === null
          ? mineText === null
            ? 'unchanged'
            : 'new'
          : mineText === null
            ? 'removed'
            : mineText === baseText
              ? 'unchanged'
              : 'changed';
      const serverChange: ServerChange = remote === undefined ? 'unchanged' : remote.text === null ? 'removed' : 'text';
      const decision = decide(
        { change: mineChange, text: mineText },
        { change: serverChange, text: remote?.text ?? null },
      );
      switch (decision) {
        case 'nothing':
          if (entry && mineText !== null) state.files.set(id, { ...base!, size: entry.size, modified: entry.modified });
          break;
        case 'record':
          state.files.set(id, {
            path,
            version: remote!.version,
            text: remote!.text,
            ...(entry && { size: entry.size, modified: entry.modified }),
          });
          break;
        case 'write':
        case 'remove':
          writes.push({
            path: entry?.path ?? remote!.path,
            text: remote!.text,
            was: mineText,
            copies: [],
            done: () => {
              state.files.set(id, { path: entry?.path ?? remote!.path, version: remote!.version, text: remote!.text });
            },
          });
          break;
        case 'upload':
          if (remote) state.files.set(id, { path, version: remote.version, text: remote.text });
          uploads.push({
            id,
            path,
            base: remote?.version ?? base?.version ?? 0,
            text: mineText,
            ...(entry && { entry }),
          });
          break;
        case 'merge': {
          const merged = mergeSyncFile(path, baseText, mineText!, remote!.text!, deps.now(), settled.moved.get(path));
          const copies: { readonly path: string; readonly text: string }[] = [];
          for (const [lost, text, name] of [
            [merged.lost.mine, mineText!, deps.deviceName],
            [merged.lost.server, remote!.text!, null],
          ] as const) {
            if (!lost) continue;
            const copy = conflictCopyName(path, name ?? (await nameOf(remote!.device)), day, taken);
            taken.add(copy);
            copies.push({ path: copy, text });
          }
          writes.push({
            path,
            text: merged.text === mineText ? undefined : merged.text,
            was: mineText,
            copies,
            done: async () => {
              state.files.set(id, { path, version: remote!.version, text: remote!.text });
              if (merged.text !== remote!.text) uploads.push({ id, path, base: remote!.version, text: merged.text });
              for (const copy of copies)
                uploads.push({ id: await idOf(copy.path), path: copy.path, base: 0, text: copy.text });
            },
          });
          break;
        }
      }
    }
    let failure: unknown = null;
    for (const pending of writes.sort((a, b) => growth(b) - growth(a))) {
      try {
        if (!(await writeUnchanged(pending))) {
          applied = false;
          continue;
        }
      } catch (error) {
        applied = false;
        failure ??= error;
        continue;
      }
      wrote ||= pending.text !== undefined || pending.copies.length > 0;
      await pending.done();
    }
    if (wrote) deps.onWritten();
    if (applied) state.seq = pulled.seq;

    if (uploads.length > 0 && !upload) openWindow();
    if (uploads.length > 0 && upload) {
      const sealed = await Promise.all(
        uploads.map(async (file) => ({
          file,
          sent: {
            id: file.id,
            base: file.base,
            box: await sealFile(account.keys, file.id, file.base + 1, { path: file.path, text: file.text }),
          },
        })),
      );
      for (const part of inParts(sealed)) {
        await server.upload(
          account.device.token,
          part.map((one) => one.sent),
        );
        for (const { file } of part) {
          state.files.set(file.id, {
            path: file.path,
            version: file.base + 1,
            text: file.text,
            ...(file.entry && file.text !== null && { size: file.entry.size, modified: file.entry.modified }),
          });
        }
      }
      kick();
    }
    await store.write('state.json', stateText(state));
    if (failure !== null) throw failure;
    if (refused.length > 0) show('error', 'Pro sync refused a file from the server: ' + refused[0]);
    else if (skipped.length > 0) show('error', skippedMessage(skipped));
    else if (uploads.length > 0 && !upload) show('syncing');
    else if (connected()) show('synced');
  };

  /** One round, pulled again after each `409 stale`. After three in one round, the next round tries again. */
  const refusal = await folderRefusal();
  if (refusal !== null) {
    halt(refusal);
    return;
  }
  for (let stale = 1; ; stale++) {
    try {
      await roundOnce(upload);
      return;
    } catch (failure) {
      if (!(failure instanceof SyncRefused && failure.status === STALE) || stale >= MAX_STALE_RETRIES) throw failure;
    }
  }
}
