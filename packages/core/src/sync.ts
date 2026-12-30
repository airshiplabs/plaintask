// sync.ts - the Pro sync engine: keeps one task folder the same as the server copies, through the folder, server,
// record store, crypto and clock its caller gives. docs/sync-protocol.md holds the decision table it follows.
import {
  fileIdOf,
  fromBase64url,
  pathKey,
  sealDeviceName,
  syncKeys,
  toBase64url,
  type SyncCrypto,
  type SyncKeys,
} from './sync-crypto.ts';
import { SIGNED_OUT_CLOSE, SyncOffline, SyncRefused, type Notices, type SyncServer } from './sync-server.ts';
import { readState, runRound } from './sync-round.ts';
import { isLink, isSyncedPath, skippedIn } from './sync-rules.ts';
export { decide, isSyncedPath, pathRefusal, type MineChange, type ServerChange, type Decision } from './sync-rules.ts';
import type { SyncState as Shown, SyncStatus } from './sync-status.ts';

/** A file the folder holds. `skipped` says why Pro sync leaves it out. A `symlink` entry is a symbolic link, whatever
    its target: Pro sync leaves out its path and every path under it. */
export interface SyncEntry {
  readonly path: string;
  readonly size: number;
  readonly modified: number;
  readonly skipped?: 'symlink' | 'not-utf8' | 'too-large';
}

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
  /** How long to group edits before one upload. Defaults to five seconds. */
  readonly windowMs?: number;
  /** When online, report an unreachable service separately from a lost connection. */
  readonly isOnline?: () => boolean;
  /** Runs one folder write in turn with the caller's own reads and saves. */
  readonly run: <T>(work: () => Promise<T>) => Promise<T>;
  /** Called after a round wrote or removed a file in the task folder. */
  readonly onWritten: () => void;
  /** Gets the status on each change, and again every 60 seconds. */
  readonly onStatus: (status: SyncStatus) => void;
  /** The app's task folder now, or null when none is chosen. */
  readonly taskFolder: () => Promise<string | null>;
  /** This device's name, which names its conflict copies on every device. */
  readonly deviceName: string;
  /** Signs this device out of Pro sync after the server says another device signed it out. The engine has stopped by then. */
  readonly signOut: (reason: 'revoked') => Promise<void>;
}

export interface ProSync {
  start(): void;
  /** Stops the engine. A round or scan still running reads, writes, uploads and publishes nothing more. */
  stop(): void;
  /** Tells the engine the person changed a file, so it looks now instead of at its next scan. */
  changed(): void;
  /** Retry immediately on returning to the foreground. */
  resume(): void;
  /** Scan for pending edits and await one upload attempt before suspension. */
  flush(): Promise<void>;
}

export const SCAN_MS = 5000;
export const WINDOW_MS = 5000;
const RETRY_MS = [1000, 2000, 4000];
const UPLOADING = Symbol('uploading');
const MAX_RETRY_MS = 60000;
const SIGNED_OUT = 'signed_out';
export const STATUS_EVERY_MS = 60000;
const SERVER_ERRORS_BEFORE_ERROR = 3;
const SERVER_STATUS = 500;
const GONE = 'Your task folder cannot be found.';
const SERVER_PROBLEM = 'The Pro sync server has a problem. Pro sync tries again each minute.';
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** This device's `device.json`: its token and device id, the account key, and the task folder it syncs. `words` holds the
    recovery key until the person says they wrote it down. */
export interface SyncDevice {
  readonly token: string;
  readonly device: string;
  readonly accountKey: Uint8Array<ArrayBuffer>;
  readonly folder: string;
  readonly words?: readonly string[];
}

export function deviceRecord(text: string): SyncDevice {
  const read = JSON.parse(text) as {
    token: string;
    device: string;
    accountKey: string;
    folder: string;
    words?: string[];
  };
  return {
    token: read.token,
    device: read.device,
    accountKey: fromBase64url(read.accountKey),
    folder: read.folder,
    ...(read.words && { words: read.words }),
  };
}

export function deviceRecordText(device: SyncDevice): string {
  return JSON.stringify({
    token: device.token,
    device: device.device,
    accountKey: toBase64url(device.accountKey),
    folder: device.folder,
    ...(device.words && { words: device.words }),
  });
}

class EngineStopped extends Error {
  constructor() {
    super('Pro sync stopped.');
  }
}

export function proSync(deps: SyncDeps): ProSync {
  const { timers } = deps;
  let alive = false;
  const ifRunning = <T>(work: () => Promise<T>): Promise<T> => (alive ? work() : Promise.reject(new EngineStopped()));
  const answerIfRunning = <T>(work: () => Promise<T>): Promise<T> =>
    ifRunning(work).then((answer) => {
      if (!alive) throw new EngineStopped();
      return answer;
    });
  const folder: SyncFolder = {
    scan: () => answerIfRunning(() => deps.folder.scan()),
    read: (path) => answerIfRunning(() => deps.folder.read(path)),
    write: (path, text) => ifRunning(() => deps.folder.write(path, text)),
    remove: (path) => ifRunning(() => deps.folder.remove(path)),
    lock: (body) => ifRunning(() => deps.folder.lock(body)),
  };
  const store: Pick<SyncStore, 'write'> = {
    write: (name, text) => ifRunning(() => deps.store.write(name, text)),
  };
  const server: Pick<SyncServer, 'pull' | 'upload' | 'notices' | 'devices' | 'nameDevice'> = {
    pull: (token, after) => answerIfRunning(() => deps.server.pull(token, after)),
    upload: (token, files) => ifRunning(() => deps.server.upload(token, files)),
    notices: (token, onSeq, onClose) => ifRunning(() => deps.server.notices(token, onSeq, onClose)),
    devices: (token) => answerIfRunning(() => deps.server.devices(token)),
    nameDevice: (token, id, box) => ifRunning(() => deps.server.nameDevice(token, id, box)),
  };
  let account: { readonly device: SyncDevice; readonly keys: SyncKeys } | null = null;
  let state = readState(null);
  const ids = new Map<string, string>();
  let socket: Notices | null = null;
  let scanTimer: unknown = null,
    windowTimer: unknown = null,
    retryTimer: unknown = null;
  let busy = false,
    again = false,
    scanDue = false,
    uploadDue = false,
    failures = 0,
    serverErrors = 0,
    halted = false,
    gone = false;
  let statusTimer: unknown = null,
    socketCount = 0,
    named = false;
  let shown: { state: Shown; message: string; since: number } = { state: 'syncing', message: '', since: deps.now() };
  let syncedAt = 0;
  let resumeDue = false;
  let queuedFlush: Promise<void> | null = null;
  let finishQueued: (() => void) | null = null;
  let finishActive: (() => void) | null = null;
  let starting: Promise<void> | null = null;

  const sendStatus = () => {
    if (!alive || account === null) return;
    deps.onStatus({
      v: 1,
      state: shown.state,
      message: shown.message,
      folder: account.device.folder,
      since: shown.since,
      synced: syncedAt,
      updated: deps.now(),
    });
  };
  const show = (state: Shown, message = '') => {
    if (state === 'synced') syncedAt = deps.now();
    if (state === shown.state && message === shown.message) return;
    shown = { state, message, since: state === shown.state ? shown.since : deps.now() };
    sendStatus();
  };
  const endFlushes = () => {
    finishActive?.();
    finishQueued?.();
    finishActive = finishQueued = queuedFlush = null;
  };
  const halt = (message: string) => {
    halted = true;
    endFlushes();
    for (const timer of [windowTimer, retryTimer])
      if (timer !== null && timer !== UPLOADING) timers.clearTimeout(timer);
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
    const files = new Set(
      await Promise.all(skipped.filter((entry) => !isLink(entry)).map((entry) => idOf(entry.path))),
    );
    const links = skipped.filter(isLink).map((entry) => pathKey(entry.path));
    return (id: string, path: string) =>
      files.has(id) || links.some((link) => pathKey(path) === link || pathKey(path).startsWith(link + '/'));
  };

  const later = (ms: number, work: () => void) =>
    timers.setTimeout(() => {
      if (alive && !halted) work();
    }, ms);

  const openWindow = () => {
    if (windowTimer !== null) return;
    if (shown.state !== 'error' && shown.state !== 'offline') show('syncing');
    windowTimer = later(deps.windowMs ?? WINDOW_MS, () => {
      windowTimer = UPLOADING;
      uploadDue = true;
      kick();
    });
  };

  const retry = (after?: number) => {
    if (retryTimer !== null) return;
    const wait =
      after ?? Math.min(MAX_RETRY_MS, RETRY_MS[failures] ?? RETRY_MS.at(-1)! * 2 ** (failures - RETRY_MS.length + 1));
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

  const resetRetry = () => {
    if (retryTimer !== null) timers.clearTimeout(retryTimer);
    retryTimer = null;
    failures = 0;
    serverErrors = 0;
  };

  // Flush is a job in the same queue as scans and rounds. An in-flight read or
  // upload finishes first, so the scan uses its new base and the latest edits.
  const flushNow = async () => {
    if (windowTimer === null && !uploadDue) await scanNow();
    if (!alive || halted || (windowTimer === null && !uploadDue)) return;
    if (windowTimer !== null && windowTimer !== UPLOADING) timers.clearTimeout(windowTimer);
    windowTimer = UPLOADING;
    uploadDue = true;
    if (retryTimer !== null && shown.state === 'offline') return;
    resetRetry();
    await cycle();
  };

  const runNextJob = () => {
    if (busy || !alive || halted || account === null) return;
    if (resumeDue) {
      resumeDue = false;
      resetRetry();
      again = true;
    }
    const roundDue = again && retryTimer === null;
    const job = queuedFlush ? flushNow : roundDue ? cycle : scanDue ? scanNow : null;
    if (job === null) return;
    // A later flush needs its own scan, even if this upload is still running.
    if (job === flushNow) {
      finishActive = finishQueued;
      finishQueued = queuedFlush = null;
    }
    if (job === cycle) again = false;
    if (job === scanNow) scanDue = false;
    busy = true;
    void job()
      .catch((failure: unknown) => {
        if (alive && !halted && !(failure instanceof EngineStopped)) show('error', reason(failure));
      })
      .finally(() => {
        if (job === flushNow) {
          finishActive?.();
          finishActive = null;
        }
        busy = false;
        runNextJob();
      });
  };

  const flush = async () => {
    if (starting) await starting;
    if (!alive || halted || account === null) return;
    if (queuedFlush) return queuedFlush;
    const pending = new Promise<void>((resolve) => {
      finishQueued = resolve;
    });
    queuedFlush = pending;
    runNextJob();
    return pending;
  };

  const signedOut = () => {
    shutDown();
    deps.signOut('revoked').catch((error: unknown) => {
      show('error', reason(error));
    });
  };

  /** Opens the notice socket. A socket that does not open is returned, not thrown, so the round still runs and its
      pull hears a `401 signed_out` the socket cannot. */
  const openNotices = async (): Promise<SyncOffline | null> => {
    const opened = ++socketCount;
    try {
      socket = await server.notices(
        account!.device.token,
        () => kick(),
        (code) => {
          if (opened !== socketCount) return;
          socket = null;
          if (!alive || halted) return;
          if (code === SIGNED_OUT_CLOSE) signedOut();
          else if (retryTimer === null) retry();
        },
      );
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
      await runRound(
        {
          deps,
          account: account!,
          state,
          folder,
          server,
          store,
          idOf,
          leftOutBy,
          halt,
          show,
          openWindow,
          kick,
          taskFolder: () => answerIfRunning(deps.taskFolder),
          connected: () => socket !== null,
          missing: (value) => {
            gone = value;
            if (value) show('error', GONE);
          },
        },
        upload,
      );
      if (unopened !== null) throw unopened;
      failures = 0;
      serverErrors = 0;
      if (upload) windowTimer = null;
    } catch (failure) {
      if (upload) uploadDue = true;
      if (!alive || halted) return;
      if (failure instanceof SyncRefused && failure.code === SIGNED_OUT) {
        signedOut();
        return;
      }
      if (failure instanceof SyncRefused && failure.status >= SERVER_STATUS) {
        serverErrors += 1;
        if (serverErrors >= SERVER_ERRORS_BEFORE_ERROR) {
          show('error', SERVER_PROBLEM);
          retry(MAX_RETRY_MS);
          return;
        }
      } else if (failure instanceof SyncOffline) {
        if (deps.isOnline?.() === true) show('error', "We couldn't reach Pro sync. We'll try again.");
        else show('offline');
      } else {
        show('error', reason(failure));
      }
      retry();
    }
  };

  /** Sends this device's name once, so other devices can name the conflict copies of its text. A failure tries again next round. */
  const sendName = () => {
    named = true;
    const { token, device } = account!.device;
    void sealDeviceName(account!.keys, device, deps.deviceName)
      .then((box) => server.nameDevice(token, device, box))
      .catch(() => {
        named = false;
      });
  };

  const scanNow = async () => {
    if (!alive || halted || account === null) return;
    const entries = await folder.scan();
    if (entries === null) {
      gone = true;
      show('error', GONE);
      return;
    }
    if (gone) {
      gone = false;
      kick();
      return;
    }
    const leftOut = await leftOutBy(skippedIn(entries));
    const seen = new Set<string>();
    let unsent = false;
    for (const entry of entries) {
      if (entry.skipped || !isSyncedPath(entry.path)) continue;
      const id = await idOf(entry.path);
      seen.add(id);
      const base = state.files.get(id);
      if (base === undefined || base.text === null) {
        unsent = true;
        continue;
      }
      if (base.size === entry.size && base.modified === entry.modified) continue;
      const text = await folder.read(entry.path);
      if (text === base.text) state.files.set(id, { ...base, size: entry.size, modified: entry.modified });
      else unsent = true;
    }
    for (const [id, base] of state.files)
      if (base.text !== null && !seen.has(id) && !leftOut(id, base.path)) unsent = true;
    if (unsent) openWindow();
  };

  const boot = async () => {
    const record = await deps.store.read('device.json');
    if (record === null || !alive) return;
    const device = deviceRecord(record);
    if (device.words !== undefined) return;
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
    account = null;
    resumeDue = false;
    endFlushes();
    for (const timer of [windowTimer, retryTimer])
      if (timer !== null && timer !== UPLOADING) timers.clearTimeout(timer);
    for (const timer of [scanTimer, statusTimer]) if (timer !== null) timers.clearInterval(timer);
    windowTimer = retryTimer = scanTimer = statusTimer = null;
    socket?.close();
    socket = null;
  };

  return {
    start() {
      if (alive) return;
      alive = true;
      starting = boot()
        .catch((failure: unknown) => {
          if (alive) halt(reason(failure));
        })
        .finally(() => {
          starting = null;
        });
    },
    stop: shutDown,
    changed: scanSoon,
    resume() {
      if (!alive || halted || account === null) return;
      resumeDue = true;
      runNextJob();
    },
    flush,
  };
}
