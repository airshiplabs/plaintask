// sync.ts - the Pro sync engine: keeps one task folder the same as the server copies, through the folder, server,
// record store, crypto and clock its caller gives. docs/sync-protocol.md holds the decision table it follows.
import { localDate } from './dates.ts';
import { BoxRefused, fileIdOf, fromBase64url, openDeviceName, openFile, pathKey, sealDeviceName, sealFile, syncKeys, toBase64url, type SyncCrypto, type SyncKeys } from './sync-crypto.ts';
import { isConflictCopy } from './catalog.ts';
import { conflictCopyName, mergeSyncFile, settleMoves, type Settled } from './sync-merge.ts';
import { SyncOffline, SyncRefused, type Notices, type SyncServer, type UploadFile } from './sync-server.ts';
import type { SyncState as Shown, SyncStatus } from './sync-status.ts';

/** A file the folder holds. `skipped` says why Pro sync leaves it out. A path ending in `/` is a folder that is a
    symbolic link: Pro sync leaves out every file in it. */
export interface SyncEntry { readonly path: string; readonly size: number; readonly modified: number; readonly skipped?: 'symlink' | 'not-utf8' | 'too-large' }

/** The task folder, by paths relative to it. */
export interface SyncFolder {
  /** Every synced file, or null when the folder is gone. */
  scan(): Promise<readonly SyncEntry[] | null>;
  /** The file's text, or null when there is no such file. */
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Runs `body` while holding the folder's write lock. */
  lock<T>(body: () => Promise<T>): Promise<T>;
}

export type SyncRecord = 'device.json' | 'state.json';

/** The two records the engine keeps outside the task folder. */
export interface SyncStore {
  read(name: SyncRecord): Promise<string | null>;
  write(name: SyncRecord, text: string): Promise<void>;
}

export interface SyncTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface SyncDeps {
  readonly folder: SyncFolder;
  readonly server: SyncServer;
  readonly store: SyncStore;
  readonly crypto: SyncCrypto;
  readonly now: () => number;
  readonly timers: SyncTimers;
  /** Runs one folder write in turn with the caller's own reads and saves. */
  readonly run: <T>(work: () => Promise<T>) => Promise<T>;
  /** Called after a round wrote or removed a file in the task folder. */
  readonly onWritten: () => void;
  /** Gets the status on each change, and again every 60 seconds. */
  readonly onStatus: (status: SyncStatus) => void;
  /** The app's task folder now, or null when none is chosen. */
  readonly taskFolder: () => Promise<string | null>;
  /** This Mac's name, which names its conflict copies on every device. */
  readonly deviceName: string;
  /** Signs this Mac out of Pro sync after the server says another Mac signed it out. The engine has stopped by then. */
  readonly signOut: (reason: 'revoked') => Promise<void>;
}

export interface ProSync {
  start(): void;
  /** Stops the engine. A round or scan still running reads, writes, uploads and publishes nothing more. */
  stop(): void;
  /** Tells the engine the person changed a file, so it looks now instead of at its next scan. */
  changed(): void;
}

export const SCAN_MS = 5000;
export const WINDOW_MS = 5000;
const RETRY_MS = [1000, 2000, 4000];
const UPLOADING = Symbol('uploading');
const MAX_RETRY_MS = 60000;
const SIGNED_OUT = 'signed_out';
const SIGNED_OUT_CLOSE = 4401;
const UPLOAD_BYTES = 8 * 1024 * 1024;
const EMPTY_UPLOAD_BYTES = '{"files":[]}'.length;
const MAX_FILES = 10000;

/** An upload set split into parts whose request bodies are at most UPLOAD_BYTES each. Boxes and ids are ASCII, so
    a JSON string's length is its size in bytes. */
function inParts<T extends { readonly sent: UploadFile }>(all: readonly T[]): T[][] {
  const parts: T[][] = [];
  let part: T[] = [], bytes = EMPTY_UPLOAD_BYTES;
  for (const one of all) {
    const size = JSON.stringify(one.sent).length + 1;
    if (part.length > 0 && bytes + size > UPLOAD_BYTES) { parts.push(part); part = []; bytes = EMPTY_UPLOAD_BYTES; }
    part.push(one);
    bytes += size;
  }
  if (part.length > 0) parts.push(part);
  return parts;
}

const tooManyFiles = (count: number) => 'Pro sync syncs up to ' + MAX_FILES.toLocaleString('en-US') + ' files, and this task folder has ' +
  count.toLocaleString('en-US') + '. Move some files out of it, then quit Plaintask and open it again.';
export const STATUS_EVERY_MS = 60000;
const SERVER_ERRORS_BEFORE_ERROR = 3;
const SERVER_STATUS = 500;
const FORMAT = 1;
const MAX_STALE_RETRIES = 3;
const STALE = 409;

const GONE = 'Your task folder cannot be found.';
const NEWER_FORMAT = 'This task folder uses a newer format. Update Plaintask to sync it.';
const SERVER_PROBLEM = 'The Pro sync server has a problem. Pro sync tries again each minute.';
const otherFolder = (folder: string) => 'Pro sync syncs ' + folder + '. To sync this folder, sign out of Pro sync in Settings, then sign in again.';
const SKIPPED: Record<NonNullable<SyncEntry['skipped']>, string> = {
  'symlink': 'is a symbolic link',
  'not-utf8': 'is not UTF-8 text',
  'too-large': 'is larger than 4 MB',
};
const skippedMessage = (skipped: readonly SyncEntry[]) =>
  skipped[0]!.path + ' ' + SKIPPED[skipped[0]!.skipped!] + ', so Pro sync leaves it out.' +
  (skipped.length > 1 ? ' ' + (skipped.length - 1) + ' more ' + (skipped.length === 2 ? 'file is' : 'files are') + ' left out too.' : '');
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Why Pro sync refuses `path`, or null when it is a path Pro sync keeps. */
export function pathRefusal(path: string): string | null {
  if (path.startsWith('/')) return path + ' is not inside the task folder.';
  const parts = path.split('/');
  if (parts.some(part => part === '..' || part === '.')) return path + ' is not inside the task folder.';
  if (parts.some(part => part === '')) return path + ' is not a file name.';
  const plaintask = parts[0] === '.plaintask';
  if (parts.some((part, i) => part.startsWith('.') && !(plaintask && i === 0))) return path + ' is in a hidden folder.';
  if (plaintask ? parts.length !== 2 : !path.toLowerCase().endsWith('.md')) return path + ' is not a file Pro sync keeps.';
  return null;
}

export function isSyncedPath(path: string): boolean {
  return pathRefusal(path) === null;
}

const isLinkedFolder = (entry: SyncEntry) => entry.skipped === 'symlink' && entry.path.endsWith('/');

const skippedIn = (entries: readonly SyncEntry[]) => entries.filter(entry => entry.skipped && (isSyncedPath(entry.path) || isLinkedFolder(entry)));

export type MineChange = 'unchanged' | 'new' | 'changed' | 'removed';
export type ServerChange = 'unchanged' | 'text' | 'removed';
/** What one row of the decision table does. `merge` merges this device's text with the server's (sync-merge.ts). */
export type Decision = 'nothing' | 'write' | 'remove' | 'record' | 'upload' | 'merge';

/** The decision table: what to do with one file, given this device's text and the server's against the base. */
export function decide(mine: { readonly change: MineChange; readonly text: string | null }, server: { readonly change: ServerChange; readonly text: string | null }): Decision {
  if (server.change !== 'unchanged' && mine.text === server.text) return 'record';
  if (server.change === 'unchanged') return mine.change === 'unchanged' ? 'nothing' : 'upload';
  switch (mine.change) {
    case 'unchanged': return server.change === 'text' ? 'write' : 'remove';
    case 'removed': return 'write';
    case 'new':
    case 'changed': return server.change === 'removed' ? 'upload' : 'merge';
  }
}

interface Base {
  readonly path: string;
  readonly version: number;
  readonly text: string | null;
  readonly size?: number;
  readonly modified?: number;
}
interface SyncState { seq: number; readonly files: Map<string, Base> }

/** This Mac's `device.json`: its token and device id, the account key, and the task folder it syncs. `words` holds the
    recovery key until the person says they wrote it down. */
export interface SyncDevice {
  readonly token: string;
  readonly device: string;
  readonly accountKey: Uint8Array<ArrayBuffer>;
  readonly folder: string;
  readonly words?: readonly string[];
}

export function deviceRecord(text: string): SyncDevice {
  const read = JSON.parse(text) as { token: string; device: string; accountKey: string; folder: string; words?: string[] };
  return { token: read.token, device: read.device, accountKey: fromBase64url(read.accountKey), folder: read.folder, ...(read.words && { words: read.words }) };
}

export function deviceRecordText(device: SyncDevice): string {
  return JSON.stringify({ token: device.token, device: device.device, accountKey: toBase64url(device.accountKey), folder: device.folder, ...(device.words && { words: device.words }) });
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
  (pending.text === undefined ? pending.was?.length ?? 0 : pending.text?.length ?? 0) - (pending.was?.length ?? 0)
  + pending.copies.reduce((sum, copy) => sum + copy.text.length, 0);

interface ServerFile { readonly version: number; readonly path: string; readonly text: string | null; readonly device: string }

function readState(text: string | null): SyncState {
  if (text === null) return { seq: 0, files: new Map() };
  const read = JSON.parse(text) as { seq?: number; files?: Record<string, Base> };
  return { seq: read.seq ?? 0, files: new Map(Object.entries(read.files ?? {})) };
}

const stateText = (state: SyncState) => JSON.stringify({ seq: state.seq, files: Object.fromEntries(state.files) });

class EngineStopped extends Error {
  constructor() { super('Pro sync stopped.'); }
}

export function proSync(deps: SyncDeps): ProSync {
  const { timers } = deps;
  let alive = false;
  const ifRunning = <T>(work: () => Promise<T>): Promise<T> => alive ? work() : Promise.reject(new EngineStopped());
  const answerIfRunning = <T>(work: () => Promise<T>): Promise<T> => ifRunning(work).then(answer => {
    if (!alive) throw new EngineStopped();
    return answer;
  });
  const folder: SyncFolder = {
    scan: () => answerIfRunning(() => deps.folder.scan()),
    read: path => answerIfRunning(() => deps.folder.read(path)),
    write: (path, text) => ifRunning(() => deps.folder.write(path, text)),
    remove: path => ifRunning(() => deps.folder.remove(path)),
    lock: body => ifRunning(() => deps.folder.lock(body)),
  };
  const store: Pick<SyncStore, 'write'> = {
    write: (name, text) => ifRunning(() => deps.store.write(name, text)),
  };
  const server: Pick<SyncServer, 'pull' | 'upload' | 'notices' | 'devices' | 'nameDevice'> = {
    pull: (token, after) => answerIfRunning(() => deps.server.pull(token, after)),
    upload: (token, files) => ifRunning(() => deps.server.upload(token, files)),
    notices: (token, onSeq, onClose) => ifRunning(() => deps.server.notices(token, onSeq, onClose)),
    devices: token => answerIfRunning(() => deps.server.devices(token)),
    nameDevice: (token, id, box) => ifRunning(() => deps.server.nameDevice(token, id, box)),
  };
  let account: { readonly device: SyncDevice; readonly keys: SyncKeys } | null = null;
  let state: SyncState = { seq: 0, files: new Map() };
  const ids = new Map<string, string>();
  let socket: Notices | null = null;
  let scanTimer: unknown = null, windowTimer: unknown = null, retryTimer: unknown = null;
  let busy = false, again = false, scanDue = false, uploadDue = false, failures = 0, serverErrors = 0, halted = false, gone = false;
  let statusTimer: unknown = null, socketCount = 0, named = false;
  let shown: { state: Shown; message: string; since: number } = { state: 'syncing', message: '', since: deps.now() };
  let syncedAt = 0;

  const sendStatus = () => {
    if (!alive || account === null) return;
    deps.onStatus({ v: 1, state: shown.state, message: shown.message, folder: account.device.folder, since: shown.since, synced: syncedAt, updated: deps.now() });
  };
  const show = (state: Shown, message = '') => {
    if (state === 'synced') syncedAt = deps.now();
    if (state === shown.state && message === shown.message) return;
    shown = { state, message, since: state === shown.state ? shown.since : deps.now() };
    sendStatus();
  };
  const halt = (message: string) => {
    halted = true;
    for (const timer of [windowTimer, retryTimer]) if (timer !== null && timer !== UPLOADING) timers.clearTimeout(timer);
    if (scanTimer !== null) timers.clearInterval(scanTimer);
    windowTimer = retryTimer = scanTimer = null;
    socket?.close();
    socket = null;
    show('error', message);
  };

  const idOf = async (path: string) => {
    const known = ids.get(path);
    if (known !== undefined) return known;
    const id = await fileIdOf(account!.keys, path);
    ids.set(path, id);
    return id;
  };

  const leftOutBy = async (skipped: readonly SyncEntry[]) => {
    const files = new Set(await Promise.all(skipped.filter(entry => !isLinkedFolder(entry)).map(entry => idOf(entry.path))));
    const folders = skipped.filter(isLinkedFolder).map(entry => pathKey(entry.path));
    return (id: string, path: string) => files.has(id) || folders.some(folder => pathKey(path).startsWith(folder));
  };

  const later = (ms: number, work: () => void) => timers.setTimeout(() => { if (alive && !halted) work(); }, ms);

  const openWindow = () => {
    if (windowTimer !== null) return;
    if (shown.state !== 'error') show('syncing');
    windowTimer = later(WINDOW_MS, () => {
      windowTimer = UPLOADING;
      uploadDue = true;
      kick();
    });
  };

  const retry = (after?: number) => {
    const wait = after ?? Math.min(MAX_RETRY_MS, RETRY_MS[failures] ?? RETRY_MS.at(-1)! * 2 ** (failures - RETRY_MS.length + 1));
    failures += 1;
    retryTimer = later(wait, () => {
      retryTimer = null;
      kick();
    });
  };

  const kick = () => {
    if (!alive || halted || account === null || retryTimer !== null) return;
    again = true;
    runNextJob();
  };

  const scanSoon = () => {
    scanDue = true;
    runNextJob();
  };

  const runNextJob = () => {
    if (busy || !alive) return;
    const roundDue = again && !halted && retryTimer === null;
    again = false;
    const job = roundDue ? cycle : scanDue ? scanNow : null;
    if (job === null) return;
    if (job === scanNow) scanDue = false;
    busy = true;
    void job()
      .catch((failure: unknown) => { if (!(failure instanceof EngineStopped)) throw failure; })
      .finally(() => {
        busy = false;
        runNextJob();
      });
  };

  const signedOut = () => {
    shutDown();
    deps.signOut('revoked').catch((error: unknown) => { show('error', reason(error)); });
  };

  /** Opens the notice socket. A socket that does not open is returned, not thrown, so the round still runs and its
      pull hears a `401 signed_out` the socket cannot. */
  const openNotices = async (): Promise<SyncOffline | null> => {
    const opened = ++socketCount;
    try {
      socket = await server.notices(account!.device.token, () => kick(), code => {
        if (opened !== socketCount) return;
        socket = null;
        if (!alive || halted) return;
        if (code === SIGNED_OUT_CLOSE) signedOut();
        else if (retryTimer === null) retry();
      });
    } catch (failure) {
      if (!(failure instanceof SyncOffline)) throw failure;
      return failure;
    }
    if (!alive || halted) socket.close();
    return null;
  };

  const cycle = async () => {
    const upload = uploadDue;
    uploadDue = false;
    try {
      const unopened = socket === null ? await openNotices() : null;
      if (!named) sendName();
      await round(upload);
      if (unopened !== null) throw unopened;
      failures = 0;
      serverErrors = 0;
      if (upload) windowTimer = null;
    } catch (failure) {
      if (upload) uploadDue = true;
      if (!alive || halted) return;
      if (failure instanceof SyncRefused && failure.code === SIGNED_OUT) { signedOut(); return; }
      if (failure instanceof SyncRefused && failure.status >= SERVER_STATUS) {
        serverErrors += 1;
        if (serverErrors >= SERVER_ERRORS_BEFORE_ERROR) { show('error', SERVER_PROBLEM); retry(MAX_RETRY_MS); return; }
      } else if (failure instanceof SyncOffline) {
        show('offline');
      } else {
        show('error', reason(failure));
      }
      retry();
    }
  };

  const pullAll = async (): Promise<{ readonly seq: number; readonly files: Map<string, { readonly version: number; readonly device: string; readonly box: string }> }> => {
    const files = new Map<string, { version: number; device: string; box: string }>();
    let after = state.seq;
    for (;;) {
      const page = await server.pull(account!.device.token, after);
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
  const openPulled = async (pulled: Map<string, { readonly version: number; readonly device: string; readonly box: string }>) => {
    const opened = new Map<string, ServerFile>();
    const refused: string[] = [];
    await Promise.all([...pulled].map(async ([id, file]) => {
      const base = state.files.get(id);
      if (base && file.version <= base.version) return;
      let read;
      try {
        read = await openFile(account!.keys, id, file.version, file.box);
      } catch (error) {
        if (!(error instanceof BoxRefused)) throw error;
        refused.push('a file from the server did not open with this account\'s key, so Pro sync left it out.');
        return;
      }
      const refusal = pathRefusal(read.path);
      if (refusal !== null) { refused.push(refusal + ' Pro sync left this file from the server out.'); return; }
      opened.set(id, { version: file.version, path: read.path, text: read.text, device: file.device });
    }));
    return { opened, refused };
  };

  /** Sends this Mac's name once, so other Macs can name the conflict copies of its text. A failure tries again next round. */
  const sendName = () => {
    named = true;
    const { token, device } = account!.device;
    void sealDeviceName(account!.keys, device, deps.deviceName)
      .then(box => server.nameDevice(token, device, box))
      .catch(() => { named = false; });
  };

  /** The name the device with this id sent, or null when it sent none that opens. */
  const nameOf = async (device: string): Promise<string | null> => {
    try {
      const found = (await server.devices(account!.device.token)).find(other => other.id === device);
      return found?.name ? await openDeviceName(account!.keys, device, found.name) : null;
    } catch {
      return null;
    }
  };

  /** Writes one decided file under the folder lock, its conflict copies first, when the file still holds the text the
      decision read. False means the file changed since then: it is skipped this round. */
  const writeUnchanged = (pending: Pending) => deps.run(() => folder.lock(async () => {
    if (await folder.read(pending.path) !== pending.was) return false;
    for (const copy of pending.copies) await folder.write(copy.path, copy.text);
    if (pending.text === null) await folder.remove(pending.path);
    else if (pending.text !== undefined) await folder.write(pending.path, pending.text);
    return true;
  }));

  /** Halts and says why when this folder cannot sync: another folder than the one signed in, or a newer format. */
  const folderRefusal = async (): Promise<string | null> => {
    const now = await answerIfRunning(deps.taskFolder);
    if (now !== null && now !== account!.device.folder) return otherFolder(account!.device.folder);
    const format = await folder.read('.plaintask/format');
    if (format !== null && Number.parseInt(format.trim(), 10) > FORMAT) return NEWER_FORMAT;
    return null;
  };

  /** Settles the tasks both sides moved (settleMoves), before any file is decided. Under the folder lock it writes each
      conflict copy, then this device's changed files, and adds the copies to `rows`. A write that fails ends the round
      with no upload, and the next round settles again. Null means a file changed since the read: the round ends, and
      the next one reads it again. */
  const settle = async (rows: Row[], taken: Set<string>, day: string): Promise<Settled | null> => {
    const paths = new Set(rows.map(row => row.path));
    const settled = settleMoves(rows
      .filter(row => row.path.toLowerCase().endsWith('.md') && !isConflictCopy(row.path, paths) && (row.remote !== undefined || row.mineText !== (row.base?.text ?? null)))
      .map(row => ({ path: row.path, base: row.base?.text ?? null, mine: row.mineText, server: row.remote ? row.remote.text : row.base?.text ?? null })));
    if (settled.copied.length === 0) return settled;
    const copies = settled.copied.map(path => {
      const copy = conflictCopyName(path, deps.deviceName, day, taken);
      taken.add(copy);
      return { path: copy, text: rows.find(row => row.path === path)!.mineText! };
    });
    const same = await deps.run(() => folder.lock(async () => {
      for (const path of settled.mine.keys()) if (await folder.read(path) !== rows.find(row => row.path === path)!.mineText) return false;
      for (const copy of copies) await folder.write(copy.path, copy.text);
      for (const [path, text] of settled.mine) await folder.write(path, text);
      return true;
    }));
    if (!same) return null;
    deps.onWritten();
    for (const row of rows) {
      const text = settled.mine.get(row.path);
      if (text !== undefined) { row.mineText = text; row.entry = undefined; }
    }
    for (const copy of copies) rows.push({ id: await idOf(copy.path), base: undefined, entry: undefined, remote: undefined, path: copy.path, mineText: copy.text });
    return settled;
  };

  /** One round, pulled again after each `409 stale`. After three in one round, the next round tries again. */
  const round = async (upload: boolean) => {
    const refusal = await folderRefusal();
    if (refusal !== null) { halt(refusal); return; }
    for (let stale = 1; ; stale++) {
      try {
        await roundOnce(upload);
        return;
      } catch (failure) {
        if (!(failure instanceof SyncRefused && failure.status === STALE) || stale >= MAX_STALE_RETRIES) throw failure;
      }
    }
  };

  const roundOnce = async (upload: boolean) => {
    const pulled = await pullAll();
    const { opened: serverFiles, refused } = await openPulled(pulled.files);
    let applied = true;
    for (const [id, file] of serverFiles) {
      if (file.device !== account!.device.device) continue;
      state.files.set(id, { path: file.path, version: file.version, text: file.text });
      serverFiles.delete(id);
    }

    const entries = await folder.scan();
    if (entries === null) { gone = true; show('error', GONE); return; }
    gone = false;
    const local = new Map<string, SyncEntry>();
    for (const entry of entries) if (!entry.skipped && isSyncedPath(entry.path)) local.set(await idOf(entry.path), entry);
    const skipped = skippedIn(entries);
    const leftOut = await leftOutBy(skipped);

    const every = new Set([...local.keys(), ...state.files.keys(), ...serverFiles.keys()]);
    const kept = new Set([...local.keys(), ...[...serverFiles].filter(([, file]) => file.text !== null).map(([id]) => id)]).size;
    if (kept > MAX_FILES) { halt(tooManyFiles(kept)); return; }
    const taken = new Set([...entries.map(entry => entry.path), ...[...state.files.values()].map(file => file.path), ...[...serverFiles.values()].map(file => file.path)]);
    const day = localDate(new Date(deps.now()));
    const uploads: { readonly id: string; readonly path: string; readonly base: number; readonly text: string | null; readonly entry?: SyncEntry }[] = [];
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
      const mineChange: MineChange = baseText === null
        ? (mineText === null ? 'unchanged' : 'new')
        : mineText === null ? 'removed' : mineText === baseText ? 'unchanged' : 'changed';
      const serverChange: ServerChange = remote === undefined ? 'unchanged' : remote.text === null ? 'removed' : 'text';
      const decision = decide({ change: mineChange, text: mineText }, { change: serverChange, text: remote?.text ?? null });
      switch (decision) {
        case 'nothing':
          if (entry && mineText !== null) state.files.set(id, { ...base!, size: entry.size, modified: entry.modified });
          break;
        case 'record':
          state.files.set(id, { path, version: remote!.version, text: remote!.text, ...(entry && { size: entry.size, modified: entry.modified }) });
          break;
        case 'write':
        case 'remove':
          writes.push({
            path: entry?.path ?? remote!.path, text: remote!.text, was: mineText, copies: [],
            done: () => { state.files.set(id, { path: entry?.path ?? remote!.path, version: remote!.version, text: remote!.text }); },
          });
          break;
        case 'upload':
          if (remote) state.files.set(id, { path, version: remote.version, text: remote.text });
          uploads.push({ id, path, base: remote?.version ?? base?.version ?? 0, text: mineText, ...(entry && { entry }) });
          break;
        case 'merge': {
          const merged = mergeSyncFile(path, baseText, mineText!, remote!.text!, deps.now(), settled.moved.get(path));
          const copies: { readonly path: string; readonly text: string }[] = [];
          for (const [lost, text, name] of [[merged.lost.mine, mineText!, deps.deviceName], [merged.lost.server, remote!.text!, null]] as const) {
            if (!lost) continue;
            const copy = conflictCopyName(path, name ?? await nameOf(remote!.device), day, taken);
            taken.add(copy);
            copies.push({ path: copy, text });
          }
          writes.push({
            path, text: merged.text === mineText ? undefined : merged.text, was: mineText, copies,
            done: async () => {
              state.files.set(id, { path, version: remote!.version, text: remote!.text });
              if (merged.text !== remote!.text) uploads.push({ id, path, base: remote!.version, text: merged.text });
              for (const copy of copies) uploads.push({ id: await idOf(copy.path), path: copy.path, base: 0, text: copy.text });
            },
          });
          break;
        }
      }
    }
    let failure: unknown = null;
    for (const pending of writes.sort((a, b) => growth(b) - growth(a))) {
      try {
        if (!(await writeUnchanged(pending))) { applied = false; continue; }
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
      const sealed = await Promise.all(uploads.map(async file => ({
        file, sent: { id: file.id, base: file.base, box: await sealFile(account!.keys, file.id, file.base + 1, { path: file.path, text: file.text }) },
      })));
      for (const part of inParts(sealed)) {
        await server.upload(account!.device.token, part.map(one => one.sent));
        for (const { file } of part) {
          state.files.set(file.id, { path: file.path, version: file.base + 1, text: file.text, ...(file.entry && file.text !== null && { size: file.entry.size, modified: file.entry.modified }) });
        }
      }
      again = true;
    }
    await store.write('state.json', stateText(state));
    if (failure !== null) throw failure;
    if (refused.length > 0) show('error', 'Pro sync refused a file from the server: ' + refused[0]);
    else if (skipped.length > 0) show('error', skippedMessage(skipped));
    else if (uploads.length > 0 && !upload) show('syncing');
    else if (socket !== null) show('synced');
  };

  const scanNow = async () => {
    if (!alive || halted || account === null) return;
    const entries = await folder.scan();
    if (entries === null) { gone = true; show('error', GONE); return; }
    if (gone) { gone = false; kick(); return; }
    const leftOut = await leftOutBy(skippedIn(entries));
    const seen = new Set<string>();
    let unsent = false;
    for (const entry of entries) {
      if (entry.skipped || !isSyncedPath(entry.path)) continue;
      const id = await idOf(entry.path);
      seen.add(id);
      const base = state.files.get(id);
      if (base === undefined || base.text === null) { unsent = true; continue; }
      if (base.size === entry.size && base.modified === entry.modified) continue;
      const text = await folder.read(entry.path);
      if (text === base.text) state.files.set(id, { ...base, size: entry.size, modified: entry.modified });
      else unsent = true;
    }
    for (const [id, base] of state.files) if (base.text !== null && !seen.has(id) && !leftOut(id, base.path)) unsent = true;
    if (unsent) openWindow();
  };

  const boot = async () => {
    const record = await deps.store.read('device.json');
    if (record === null || !alive) return;
    const device = deviceRecord(record);
    const keys = await syncKeys(deps.crypto, device.accountKey);
    state = readState(await deps.store.read('state.json'));
    if (!alive) return;
    account = { device, keys };
    sendStatus();
    statusTimer = timers.setInterval(sendStatus, STATUS_EVERY_MS);
    scanTimer = timers.setInterval(scanSoon, SCAN_MS);
    kick();
  };

  const shutDown = () => {
    alive = false;
    for (const timer of [windowTimer, retryTimer]) if (timer !== null && timer !== UPLOADING) timers.clearTimeout(timer);
    for (const timer of [scanTimer, statusTimer]) if (timer !== null) timers.clearInterval(timer);
    windowTimer = retryTimer = scanTimer = statusTimer = null;
    socket?.close();
    socket = null;
  };

  return {
    start() {
      if (alive) return;
      alive = true;
      void boot();
    },
    stop: shutDown,
    changed: scanSoon,
  };
}
