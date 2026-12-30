// sync-memory.ts - a task folder, a record store and a Pro sync server kept in memory, for the sync engine tests.
// The server keeps versions as docs/sync-protocol.md says: version base + 1, newest-only pulls after a sequence number
// with the device that uploaded each one, and a notice to every other device after each upload.
import assert from 'node:assert/strict';
import { track, T0, fakeClock, settle, timers, trackedCrypto } from './sync-clock.ts';
export { T0, fakeClock, settle, trackedCrypto };
import { fileIdOf, openFile, sealFile, syncKeys, type SyncKeys } from '../packages/core/src/sync-crypto.ts';
import {
  SyncOffline,
  SyncRefused,
  type DeviceInfo,
  type Notices,
  type Pull,
  type SyncServer,
  type UploadFile,
} from '../packages/core/src/sync-server.ts';
import {
  proSync,
  type SyncEntry,
  type SyncFolder,
  type SyncRecord,
  type SyncStore,
} from '../packages/core/src/sync.ts';

export const ACCOUNT_KEY = Uint8Array.from({ length: 32 }, (_, i) => 100 + i);
export const DAY = '2026-12-10';
export const FOLDER = '/Users/test/Tasks';

let modifiedClock = 0;

export interface MemoryFolder extends SyncFolder {
  files(): Record<string, string>;
  text(path: string): string | null;
  set(path: string, text: string): void;
  drop(path: string): void;
  skip(path: string, reason: NonNullable<SyncEntry['skipped']>): void;
  /** Makes `dir` a symbolic link, as the app's scan, read, write and remove see it: one entry whatever its target. The files it held stay. */
  link(dir: string): void;
  unlink(dir: string): void;
  gone: boolean;
  readonly writes: string[];
  failNextWrite(path: string): void;
  beforeNextLock(hook: () => void): void;
  /** Makes the next read of `path` take the file's text now and answer only once the returned function runs. */
  holdNextRead(path: string): () => void;
}

export function memoryFolder(initial: Record<string, string> = {}): MemoryFolder {
  const files = new Map<string, { text: string; modified: number }>();
  const skipped = new Map<string, NonNullable<SyncEntry['skipped']>>();
  const hooks: (() => void)[] = [];
  const failing = new Set<string>();
  const writes: string[] = [];
  const holds = new Map<string, Promise<void>>();
  const links = new Set<string>();
  const linked = (path: string) => [...links].some((dir) => path.startsWith(dir + '/'));
  const refusedLink = (path: string) => new Error(path + ' is a symbolic link or in one, so Pro sync leaves it out.');
  const put = (path: string, text: string) => {
    files.set(path, { text, modified: ++modifiedClock });
  };
  for (const [path, text] of Object.entries(initial)) put(path, text);
  const folder: MemoryFolder = {
    gone: false,
    writes,
    files: () =>
      Object.fromEntries(
        [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([path, file]) => [path, file.text]),
      ),
    text: (path) => files.get(path)?.text ?? null,
    set: put,
    drop: (path) => {
      files.delete(path);
    },
    skip: (path, reason) => {
      skipped.set(path, reason);
    },
    link: (dir) => {
      links.add(dir);
    },
    unlink: (dir) => {
      links.delete(dir);
    },
    failNextWrite: (path) => {
      failing.add(path);
    },
    beforeNextLock: (hook) => {
      hooks.push(hook);
    },
    holdNextRead: (path) => {
      let release!: () => void;
      holds.set(
        path,
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );
      return () => release();
    },
    scan: () =>
      track(
        Promise.resolve(
          folder.gone
            ? null
            : [
                ...[...files]
                  .filter(([path]) => !linked(path))
                  .map(([path, file]): SyncEntry => ({
                    path,
                    size: Buffer.byteLength(file.text),
                    modified: file.modified,
                    ...(skipped.has(path) && { skipped: skipped.get(path)! }),
                  })),
                ...[...links].map((dir): SyncEntry => ({ path: dir, size: 0, modified: 0, skipped: 'symlink' })),
              ],
        ),
      ),
    read: (path) => {
      if (linked(path)) return track(Promise.reject(refusedLink(path)));
      const text = folder.gone ? null : (files.get(path)?.text ?? null);
      const hold = holds.get(path);
      holds.delete(path);
      return hold ? hold.then(() => text) : track(Promise.resolve(text));
    },
    write: (path, text) =>
      track(
        (async () => {
          if (linked(path)) throw refusedLink(path);
          if (failing.delete(path)) throw new Error('Could not save ' + path + ': the disk is full');
          if (folder.gone) throw new Error('Your task folder cannot be found.');
          put(path, text);
          writes.push(path);
        })(),
      ),
    remove: (path) =>
      track(
        (async () => {
          if (linked(path)) throw refusedLink(path);
          files.delete(path);
          writes.push(path);
        })(),
      ),
    lock: (body) =>
      track(
        (async () => {
          hooks.shift()?.();
          return body();
        })(),
      ),
  };
  return folder;
}

export interface MemoryStore extends SyncStore {
  readonly records: Map<SyncRecord, string>;
  failWrites(failing: boolean): void;
}

export function memoryStore(initial: Partial<Record<SyncRecord, string>> = {}): MemoryStore {
  const records = new Map(Object.entries(initial) as [SyncRecord, string][]);
  let failing = false;
  return {
    records,
    failWrites: (on) => {
      failing = on;
    },
    read: (name) => track(Promise.resolve(records.get(name) ?? null)),
    write: (name, text) =>
      track(
        (async () => {
          if (failing) throw new Error('Could not save ' + name + ': the app quit');
          records.set(name, text);
        })(),
      ),
  };
}

interface Stored {
  readonly version: number;
  readonly device: string;
  readonly box: string;
  readonly seq: number;
}
interface Device {
  readonly token: string;
  name: string | null;
  signedIn: boolean;
}
interface Socket {
  readonly onSeq: (seq: number) => void;
  readonly onClose: (code: number) => void;
}

export function memoryServer(options: { pageBytes?: number } = {}) {
  const pageBytes = options.pageBytes ?? 8 * 1024 * 1024;
  let seq = 0;
  const files = new Map<string, Stored>();
  const devices = new Map<string, Device>();
  const sockets = new Map<string, Set<Socket>>();
  const unreachable = new Set<string>();
  const muted = new Set<string>();
  const pullHooks: (() => void)[] = [];
  let everyoneOffline = false;
  let failing: number | null = null;
  let refusing = 0;
  const attempts: number[] = [];
  const uploads: { readonly device: string; readonly files: readonly UploadFile[]; readonly bytes: number }[] = [];
  const uploadCalls: { readonly device: string; readonly at: number }[] = [];
  const requests: { readonly device: string; readonly at: number }[] = [];
  let pullFailures = 0;
  let keysMade: Promise<SyncKeys> | null = null;
  const keys = () => (keysMade ??= syncKeys(globalThis.crypto, ACCOUNT_KEY));

  const deviceOf = (token: string): string => {
    requests.push({
      device: [...devices].find(([, device]) => device.token === token)?.[0] ?? 'unknown',
      at: Date.now(),
    });
    const found = [...devices].find(([, device]) => device.token === token);
    if (!found || !found[1].signedIn)
      throw new SyncRefused(401, 'signed_out', 'This device was signed out of Pro sync. Sign in again.');
    return found[0];
  };
  const handshake = (token: string): string => {
    try {
      return deviceOf(token);
    } catch (refused) {
      if (!(refused instanceof SyncRefused)) throw refused;
      throw new SyncOffline('The Pro sync server cannot be reached.', { cause: refused });
    }
  };
  const reach = (device: string) => {
    if (everyoneOffline || unreachable.has(device)) {
      attempts.push(Date.now());
      throw new SyncOffline('The Pro sync server cannot be reached.');
    }
    if (failing !== null) {
      attempts.push(Date.now());
      throw new SyncRefused(failing, 'server_error', 'The Pro sync server has a problem.');
    }
  };
  const closeAll = (device: string, code: number) => {
    const open = [...(sockets.get(device) ?? [])];
    sockets.get(device)?.clear();
    for (const socket of open) queueMicrotask(() => socket.onClose(code));
  };
  const notifyAll = (except: string) => {
    for (const [device, open] of sockets) {
      if (device === except || muted.has(device)) continue;
      for (const socket of open) queueMicrotask(() => socket.onSeq(seq));
    }
  };
  const commit = (
    device: string,
    list: readonly { readonly id: string; readonly version: number; readonly box: string }[],
  ) => {
    seq += 1;
    for (const file of list) files.set(file.id, { version: file.version, device, box: file.box, seq });
    notifyAll(device);
    return seq;
  };

  const client: SyncServer = {
    requestCode: () => track(Promise.resolve()),
    signIn: () =>
      track(Promise.reject(new SyncRefused(410, 'code_expired', 'This code has expired. Ask for a new code.'))),
    accountKey: () => track(Promise.resolve(null)),
    storeAccountKey: () => track(Promise.resolve('stored' as const)),
    pull: (token, after) =>
      track(
        (async (): Promise<Pull> => {
          const device = deviceOf(token);
          reach(device);
          if (pullFailures > 0) {
            pullFailures -= 1;
            throw new Error('The connection was reset during a pull.');
          }
          for (const hook of pullHooks) hook();
          const newer = [...files].filter(([, file]) => file.seq > after).sort(([, a], [, b]) => a.seq - b.seq);
          const page: typeof newer = [];
          let bytes = 0;
          for (const entry of newer) {
            if (page.length > 0 && bytes + entry[1].box.length > pageBytes) break;
            page.push(entry);
            bytes += entry[1].box.length;
          }
          const more = page.length < newer.length;
          return {
            seq: more ? page.at(-1)![1].seq : seq,
            files: page.map(([id, file]) => ({ id, version: file.version, device: file.device, box: file.box })),
            more,
          };
        })(),
      ),
    upload: (token, list) =>
      track(
        (async () => {
          const device = deviceOf(token);
          reach(device);
          uploadCalls.push({ device, at: Date.now() });
          if (refusing > 0) {
            refusing -= 1;
            throw new SyncRefused(
              409,
              'stale',
              'A file changed on the server since this Mac read it.',
              list.map((file) => file.id),
            );
          }
          const stale = list.filter((file) => (files.get(file.id)?.version ?? 0) !== file.base);
          if (stale.length > 0)
            throw new SyncRefused(
              409,
              'stale',
              'A file changed on the server since this Mac read it.',
              stale.map((file) => file.id),
            );
          uploads.push({ device, files: list, bytes: Buffer.byteLength(JSON.stringify({ files: list })) });
          return {
            seq: commit(
              device,
              list.map((file) => ({ id: file.id, version: file.base + 1, box: file.box })),
            ),
          };
        })(),
      ),
    notices: (token, onSeq, onClose) =>
      track(
        (async (): Promise<Notices> => {
          const device = handshake(token);
          reach(device);
          const socket = { onSeq, onClose };
          if (!sockets.has(device)) sockets.set(device, new Set());
          sockets.get(device)!.add(socket);
          return {
            close: () => {
              sockets.get(device)?.delete(socket);
            },
          };
        })(),
      ),
    devices: (token) =>
      track(
        (async (): Promise<readonly DeviceInfo[]> => {
          const self = deviceOf(token);
          return [...devices].map(([id, device]) => ({
            id,
            name: device.name,
            signedIn: device.signedIn,
            lastSeen: T0,
            current: id === self,
          }));
        })(),
      ),
    nameDevice: (token, id, box) =>
      track(
        (async () => {
          deviceOf(token);
          const device = devices.get(id);
          if (!device) throw new SyncRefused(404, 'no_device', 'No such Mac.');
          device.name = box;
        })(),
      ),
    signOutDevice: (token, id) =>
      track(
        (async () => {
          deviceOf(token);
          const device = devices.get(id);
          if (!device) throw new SyncRefused(404, 'no_device', 'No such Mac.');
          device.signedIn = false;
          closeAll(id, 4401);
        })(),
      ),
  };

  const textOf = async (path: string): Promise<string | null | undefined> => {
    const id = await fileIdOf(await keys(), path);
    const stored = files.get(id);
    if (!stored) return undefined;
    return (await openFile(await keys(), id, stored.version, stored.box)).text;
  };

  return {
    client,
    uploads,
    uploadCalls,
    requests,
    attempts,
    join(name: string): { readonly token: string; readonly device: string } {
      const token = 'pt1.cus_test.' + name;
      devices.set(name, { token, name: null, signedIn: true });
      return { token, device: name };
    },
    async storeAs(device: string, path: string, text: string | null): Promise<number> {
      const id = await fileIdOf(await keys(), path);
      const version = (files.get(id)?.version ?? 0) + 1;
      const box = await sealFile(await keys(), id, version, { path, text });
      commit(device, [{ id, version, box }]);
      return version;
    },
    async storeBox(
      device: string,
      entry: {
        readonly path: string;
        readonly version: number;
        readonly box?: string;
        readonly sealedPath?: string;
        readonly text?: string;
      },
    ): Promise<void> {
      const id = await fileIdOf(await keys(), entry.path);
      const box =
        entry.box ??
        (await sealFile(await keys(), id, entry.version, {
          path: entry.sealedPath ?? entry.path,
          text: entry.text ?? '',
        }));
      commit(device, [{ id, version: entry.version, box }]);
    },
    textOf,
    async versionOf(path: string): Promise<number> {
      return files.get(await fileIdOf(await keys(), path))?.version ?? 0;
    },
    async paths(): Promise<Record<string, string>> {
      const opened = await Promise.all(
        [...files].map(async ([id, file]) => openFile(await keys(), id, file.version, file.box)),
      );
      return Object.fromEntries(
        opened
          .filter((file) => file.text !== null)
          .map((file) => [file.path, file.text as string])
          .sort(([a], [b]) => (a! < b! ? -1 : a! > b! ? 1 : 0)),
      );
    },
    fileCount: () => [...files.values()].length,
    attemptTimes: () => [...new Set(attempts)],
    notify(device: string) {
      for (const socket of sockets.get(device) ?? []) queueMicrotask(() => socket.onSeq(seq));
    },
    socketsOf: (device: string) => sockets.get(device)?.size ?? 0,
    offline() {
      everyoneOffline = true;
      for (const device of devices.keys()) closeAll(device, 1006);
    },
    online() {
      everyoneOffline = false;
    },
    disconnect(device: string) {
      unreachable.add(device);
      closeAll(device, 1006);
    },
    connect(device: string) {
      unreachable.delete(device);
    },
    failWith(status: number) {
      failing = status;
    },
    recover() {
      failing = null;
    },
    refuseUploads(count: number) {
      refusing = count;
    },
    mute(device: string) {
      muted.add(device);
    },
    revoke(device: string) {
      devices.get(device)!.signedIn = false;
      closeAll(device, 4401);
    },
    forgetName(device: string) {
      devices.get(device)!.name = null;
    },
    onPull(hook: () => void) {
      pullHooks.push(hook);
    },
    failNextPull() {
      pullFailures += 1;
    },
  };
}

export type MemoryServer = ReturnType<typeof memoryServer>;

export async function memoryMac(
  server: MemoryServer,
  options: {
    name: string;
    files?: Record<string, string>;
    folder?: string;
    taskFolder?: string;
    windowMs?: number;
    isOnline?: () => boolean;
  },
) {
  const { token, device } = server.join(options.name);
  const synced = options.folder ?? FOLDER;
  const folder = memoryFolder(options.files ?? {});
  const store = memoryStore({
    'device.json': JSON.stringify({
      token,
      device,
      accountKey: Buffer.from(ACCOUNT_KEY).toString('base64url'),
      folder: synced,
    }),
  });
  const statuses: { readonly state: string; readonly message: string; readonly updated: number }[] = [];
  const signOuts: string[] = [];
  let written = 0;
  let engine: ReturnType<typeof proSync> | null = null;
  const make = () =>
    proSync({
      folder,
      server: server.client,
      store,
      crypto: trackedCrypto,
      now: () => Date.now(),
      timers,
      run: (work) => work(),
      onWritten: () => {
        written += 1;
      },
      onStatus: (status) => {
        statuses.push(status as (typeof statuses)[number]);
      },
      deviceName: options.name,
      windowMs: options.windowMs,
      isOnline: options.isOnline,
      taskFolder: async () => options.taskFolder ?? synced,
      signOut: async (reason) => {
        signOuts.push(reason);
      },
    });
  return {
    name: options.name,
    device,
    folder,
    store,
    statuses,
    signOuts,
    get engine() {
      return engine!;
    },
    get written() {
      return written;
    },
    status: () => statuses.at(-1),
    async start() {
      engine = make();
      engine.start();
      await settle();
    },
    async stop() {
      engine?.stop();
      engine = null;
      await settle();
    },
    async edit(path: string, text: string | null) {
      if (text === null) folder.drop(path);
      else folder.set(path, text);
      engine?.changed();
      await settle();
    },
  };
}

export type MemoryMac = Awaited<ReturnType<typeof memoryMac>>;

export type Edits = Record<string, string | null>;

export function applyEdits(mac: MemoryMac, edits: Edits): void {
  for (const [path, text] of Object.entries(edits)) {
    if (text === null) mac.folder.drop(path);
    else mac.folder.set(path, text);
  }
}

export async function twoMacs(
  clock: ReturnType<typeof fakeClock>,
  server: MemoryServer,
  base: Record<string, string>,
  names: readonly [string, string] = ['mac-a', 'mac-b'],
) {
  const a = await memoryMac(server, { name: names[0], files: base });
  await a.start();
  await clock.advance(15000);
  const b = await memoryMac(server, { name: names[1] });
  await b.start();
  await clock.advance(15000);
  assert.deepEqual(b.folder.files(), base, "precondition: the second Mac did not get the first Mac's files");
  return { a, b };
}

export async function offlineEdits(
  clock: ReturnType<typeof fakeClock>,
  server: MemoryServer,
  options: {
    base: Record<string, string>;
    a: Edits;
    b: Edits;
    first: 'a' | 'b';
    names?: readonly [string, string];
  },
) {
  const macs = await twoMacs(clock, server, options.base, options.names);
  await macs.a.stop();
  await macs.b.stop();
  applyEdits(macs.a, options.a);
  applyEdits(macs.b, options.b);
  const [first, second] = options.first === 'a' ? [macs.a, macs.b] : [macs.b, macs.a];
  await first.start();
  await clock.advance(15000);
  await second.start();
  await clock.advance(15000);
  await clock.advance(15000);
  return { a: macs.a.folder.files(), b: macs.b.folder.files(), server: await server.paths(), macs };
}
