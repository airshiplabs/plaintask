import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import type { SyncStatus } from '@plaintask/core';
import { mount } from './settings.ts';
import { appSyncServer } from './sync-net.ts';

/** Runs a Rust command. Tauri rejects with the Rust error's text itself; the backend rejects with an Error. */
const call = <T>(command: string, args?: Record<string, unknown>) =>
  invoke<T>(command, args).catch((e: unknown) => {
    throw e instanceof Error ? e : new Error(String(e));
  });

await mount(
  {
    setTitle: isTauri() ? (title) => getCurrentWindow().setTitle(title) : undefined,
    folder: () => call<string | null>('task_folder'),
    cliFolder: () => call<string | null>('cli_folder'),
    chooseFolder: () => call<string | null>('choose_folder'),
    linkCli: () => call<string>('link_cli'),
    onFolderChanged: async (changed) => {
      await listen('folder-changed', () => changed(), { target: 'settings' });
    },
    copy: (text) => navigator.clipboard.writeText(text),
    sync: {
      protectFirstKey: isTauri()
        ? () => getCurrentWindow().onCloseRequested((event) => event.preventDefault())
        : undefined,
      store: {
        read: (name) => call<string | null>('read_sync_record', { name }),
        write: async (name, text, current) => {
          const generation = await call<number>('sync_generation');
          if (current && !current()) return false;
          await call<void>('write_sync_record', { generation, name, text });
          return true;
        },
      },
      signOut: () => call<void>('sign_out_sync'),
      server: appSyncServer(),
      crypto: window.crypto,
      announceAccount: () => emitTo('main', 'sync-account'),
      status: () => call<string | null>('read_sync_status'),
      onStatus: async (heard) => {
        await listen<SyncStatus>('sync-status', (e) => heard(e.payload), { target: 'settings' });
      },
    },
  },
  document.querySelector<HTMLElement>('[data-settings]')!,
);
