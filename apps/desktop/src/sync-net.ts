// sync-net.ts - the Pro sync server this build talks to. build.mjs sets PLAINTASK_SYNC_ORIGIN from the environment.
import { syncServer, type SyncServer } from '@plaintask/core';

declare const PLAINTASK_SYNC_ORIGIN: string;

export const appSyncServer = (onAccess?: (token: string, access: unknown) => void): SyncServer =>
  syncServer(PLAINTASK_SYNC_ORIGIN, {
    fetch: (url, init) => window.fetch(url, init),
    WebSocket: window.WebSocket,
    ...(onAccess && { onAccess }),
  });
