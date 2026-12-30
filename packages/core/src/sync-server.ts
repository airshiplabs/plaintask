// sync-server.ts - the Pro sync server's routes (docs/sync-protocol.md), over the fetch and WebSocket the caller gives.

export interface PulledFile {
  readonly id: string;
  readonly version: number;
  readonly device: string;
  readonly box: string;
}
/** One page of a pull. `more` means another page follows after `seq`. */
export interface Pull {
  readonly seq: number;
  readonly files: readonly PulledFile[];
  readonly more: boolean;
}
/** A file to store as version `base + 1`, its box sealed for that version. */
export interface UploadFile {
  readonly id: string;
  readonly base: number;
  readonly box: string;
}
export interface Notices {
  close(): void;
}
/** A device on the account. `name` is its sealed name, or null before it sends one. `current` is the asking device. */
export interface DeviceInfo {
  readonly id: string;
  readonly name: string | null;
  readonly signedIn: boolean;
  readonly lastSeen: number;
  readonly current: boolean;
}

export interface SyncServer {
  requestCode(email: string): Promise<void>;
  signIn(email: string, code: string): Promise<{ readonly token: string; readonly device: string }>;
  /** The account key sealed under the recovery key, or null when no device has stored one yet. */
  accountKey(token: string): Promise<string | null>;
  /** Stores the sealed account key. `taken` means another device stored one first; read that one instead. */
  storeAccountKey(token: string, sealed: string): Promise<'stored' | 'taken'>;
  pull(token: string, after: number): Promise<Pull>;
  upload(token: string, files: readonly UploadFile[]): Promise<{ readonly seq: number }>;
  /** Resolves once the socket is open, and rejects with SyncOffline when it does not open, a refused token too: a
      WebSocket cannot read the HTTP status that refused it. `onSeq` hears each upload from another device; `onClose`
      hears the close code once, 4401 when this device was signed out, as soon as the server's `signed_out` message
      arrives. */
  notices(token: string, onSeq: (seq: number) => void, onClose: (code: number) => void): Promise<Notices>;
  devices(token: string): Promise<readonly DeviceInfo[]>;
  /** Stores a device's sealed name. */
  nameDevice(token: string, id: string, box: string): Promise<void>;
  /** Signs one of the account's devices out, this one too. Its token stops working and its notices close with 4401. */
  signOutDevice(token: string, id: string): Promise<void>;
}

interface Answer {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}
export type Fetch = (
  url: string,
  init: { readonly method: string; readonly headers: Readonly<Record<string, string>>; readonly body?: string },
) => Promise<Answer>;

interface Socket {
  addEventListener(type: 'open' | 'error', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
  addEventListener(type: 'close', listener: (event: { readonly code: number }) => void): void;
  close(code?: number): void;
}
export type SocketMaker = new (url: string, protocols: string[]) => Socket;

/** The server answered with an error. `code` is its error code, `files` the file ids a `409 stale` names, `left` the
    tries a `wrong_code` leaves, and `retryAfter` the seconds a `too_many` asks to wait. */
export class SyncRefused extends Error {
  readonly status: number;
  readonly code: string;
  readonly files: readonly string[];
  readonly left: number | undefined;
  readonly retryAfter: number | undefined;
  constructor(
    status: number,
    code: string,
    message: string,
    files: readonly string[] = [],
    more: { readonly left?: number; readonly retryAfter?: number } = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.files = files;
    this.left = more.left;
    this.retryAfter = more.retryAfter;
  }
}

const numberOf = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/** The server could not be reached. */
export class SyncOffline extends Error {}

export const SIGNED_OUT_CLOSE = 4401;
const UNREACHABLE = 'The Pro sync server cannot be reached.';
const SERVER_PROBLEM = 'The Pro sync server has a problem.';

function parsed(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function syncServer(
  origin: string,
  net: {
    readonly fetch: Fetch;
    readonly WebSocket: SocketMaker;
    readonly onAccess?: (token: string, access: unknown) => void;
  },
): SyncServer {
  const call = async (
    method: string,
    path: string,
    token: string | null,
    body?: object,
  ): Promise<Record<string, unknown> | null> => {
    const headers: Record<string, string> = {};
    if (token !== null) headers['authorization'] = 'Bearer ' + token;
    if (body !== undefined) headers['content-type'] = 'application/json';
    let answer: Answer;
    try {
      answer = await net.fetch(origin + path, {
        method,
        headers,
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    } catch (cause) {
      throw new SyncOffline(UNREACHABLE, { cause });
    }
    const read = parsed(await answer.text());
    if (answer.ok) {
      if (token && read?.['entitlement']) net.onAccess?.(token, read['entitlement']);
      return read;
    }
    const code = typeof read?.['error'] === 'string' ? read['error'] : 'server_error';
    const message = typeof read?.['message'] === 'string' ? read['message'] : SERVER_PROBLEM;
    const files = Array.isArray(read?.['files'])
      ? (read['files'] as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];
    const left = numberOf(read?.['left']),
      retryAfter = numberOf(read?.['retryAfter']);
    throw new SyncRefused(answer.status, code, message, files, {
      ...(left !== undefined && { left }),
      ...(retryAfter !== undefined && { retryAfter }),
    });
  };

  return {
    requestCode: async (email) => {
      await call('POST', '/v1/sign-in-code', null, { email });
    },
    signIn: async (email, code) => {
      const read = await call('POST', '/v1/sign-in', null, { email, code });
      return { token: String(read?.['token'] ?? ''), device: String(read?.['device'] ?? '') };
    },
    accountKey: async (token) => {
      try {
        const read = await call('GET', '/v1/account-key', token);
        return typeof read?.['sealed'] === 'string' ? read['sealed'] : null;
      } catch (error) {
        if (error instanceof SyncRefused && error.code === 'none') return null;
        throw error;
      }
    },
    storeAccountKey: async (token, sealed) => {
      try {
        await call('PUT', '/v1/account-key', token, { sealed });
        return 'stored';
      } catch (error) {
        if (error instanceof SyncRefused && error.code === 'taken') return 'taken';
        throw error;
      }
    },
    pull: async (token, after) => {
      const read = await call('GET', '/v1/uploads?after=' + after, token);
      return {
        seq: Number(read?.['seq'] ?? after),
        files: (read?.['files'] ?? []) as PulledFile[],
        more: read?.['more'] === true,
      };
    },
    upload: async (token, files) => {
      const read = await call('POST', '/v1/uploads', token, { files });
      return { seq: Number(read?.['seq'] ?? 0) };
    },
    devices: async (token) => {
      const read = await call('GET', '/v1/devices', token);
      return (Array.isArray(read?.['devices']) ? read['devices'] : []) as DeviceInfo[];
    },
    nameDevice: async (token, id, box) => {
      await call('PUT', '/v1/devices/' + encodeURIComponent(id) + '/name', token, { name: box });
    },
    signOutDevice: async (token, id) => {
      await call('DELETE', '/v1/devices/' + encodeURIComponent(id), token);
    },
    notices: (token, onSeq, onClose) =>
      new Promise((resolve, reject) => {
        let socket: Socket;
        try {
          socket = new net.WebSocket(origin.replace(/^http/, 'ws') + '/v1/upload-notices', [token]);
        } catch (cause) {
          reject(new SyncOffline(UNREACHABLE, { cause }));
          return;
        }
        let open = false,
          ended = false;
        const end = (code: number) => {
          if (ended) return;
          ended = true;
          onClose(code);
        };
        socket.addEventListener('open', () => {
          open = true;
          resolve({ close: () => socket.close() });
        });
        socket.addEventListener('message', (event) => {
          const read = typeof event.data === 'string' ? parsed(event.data) : null;
          if (read?.['error'] === 'signed_out') {
            end(SIGNED_OUT_CLOSE);
            socket.close();
            return;
          }
          if (read?.['entitlement']) net.onAccess?.(token, read['entitlement']);
          const seq = read?.['seq'];
          if (typeof seq === 'number') onSeq(seq);
        });
        socket.addEventListener('error', () => {
          if (!open) reject(new SyncOffline(UNREACHABLE));
        });
        socket.addEventListener('close', (event) => {
          if (open) end(event.code);
          else reject(new SyncOffline(UNREACHABLE));
        });
      }),
  };
}
