// sync-status.ts - the Pro sync status file (`sync-status` in the command's config folder) and the one line the app,
// Settings, the CLI and MCP say for it. docs/sync-protocol.md holds the file's format.
import { localDate } from './dates.ts';

export type SyncState = 'off' | 'synced' | 'syncing' | 'offline' | 'error';

/** The status file. `since` is when `state` began, `synced` the last full sync (0 for never) and `updated` the last write. */
export interface SyncStatus {
  readonly v: 1;
  readonly state: SyncState;
  readonly message: string;
  readonly folder: string;
  readonly since: number;
  readonly synced: number;
  readonly updated: number;
}

/** A status file that does not parse, or is not version 1. */
export class SyncStatusUnreadable extends Error {}

const STATES: readonly SyncState[] = ['off', 'synced', 'syncing', 'offline', 'error'];
const MINUTE_MS = 60000;
/** A status this old or newer is current. An older one means the app is not running to write it. */
export const CURRENT_FOR_MS = 120000;
const SHORT: Record<SyncState, string> = {
  off: 'Off',
  synced: 'Synced',
  syncing: 'Syncing',
  offline: 'Offline',
  error: 'Sync error',
};
/** The error the app writes when another device signs this device out, as `REVOKED` in sync_store.rs. */
const SIGNED_OUT = 'This device was signed out of Pro sync. Sign in again.';

const LEGACY_SIGNED_OUT = 'This Mac was signed out of Pro sync. Sign in again in Settings.';

/** Off, or signed out by another device. No engine runs to write the status again, so its age says nothing about the app. */
const signedOut = (status: SyncStatus) =>
  status.state === 'off' ||
  (status.state === 'error' && (status.message === SIGNED_OUT || status.message === LEGACY_SIGNED_OUT));

export function parseSyncStatus(text: string): SyncStatus {
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch (cause) {
    throw new SyncStatusUnreadable('The Pro sync status file is not JSON.', { cause });
  }
  const status = (read ?? {}) as Partial<Record<keyof SyncStatus, unknown>>;
  const numbers = [status.since, status.synced, status.updated].every(
    (n) => typeof n === 'number' && Number.isFinite(n),
  );
  if (
    status.v !== 1 ||
    !STATES.includes(status.state as SyncState) ||
    typeof status.message !== 'string' ||
    typeof status.folder !== 'string' ||
    !numbers
  ) {
    throw new SyncStatusUnreadable('The Pro sync status file is not a version 1 status.');
  }
  return status as unknown as SyncStatus;
}

/** A moment as the local day and the hour and minute, to the nearest minute. */
const at = (ms: number) => {
  const shown = new Date(Math.round(ms / MINUTE_MS) * MINUTE_MS);
  return (
    localDate(shown) +
    ' ' +
    String(shown.getHours()).padStart(2, '0') +
    ':' +
    String(shown.getMinutes()).padStart(2, '0')
  );
};

/** The line for a status, or for no status at all. Given `now`, an old status says the app is not running. Given
    `folder`, a status for another folder says so. A signed-out status says neither. */
export function syncStatusLine(status: SyncStatus | null, now?: number, folder?: string | null): string {
  if (status !== null && !signedOut(status)) {
    if (now !== undefined && now - status.updated > CURRENT_FOR_MS) {
      return (
        'Not syncing: the Plaintask app is not running. Last status at ' +
        at(status.updated) +
        ': ' +
        SHORT[status.state] +
        '.'
      );
    }
    if (folder != null && folder !== status.folder)
      return 'Pro sync syncs ' + status.folder + ', not this task folder.';
  }
  switch (status?.state ?? 'off') {
    case 'off':
      return 'Pro sync is off on this device.';
    case 'synced':
      return 'Synced at ' + at(status!.synced) + '.';
    case 'syncing':
      return 'Syncing…';
    case 'offline':
      return 'Offline since ' + at(status!.since) + '. Edits sync when this device is back online.';
    case 'error':
      return 'Sync error: ' + status!.message;
  }
}
