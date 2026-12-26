import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { RootFiles, SyncStatus } from '@plaintask/core';
import { mount } from './app.ts';
import { appSyncServer } from './sync-net.ts';

/** Runs a Rust command. Tauri rejects with the Rust error's text itself; the Backend rejects with an Error. */
const call = <T>(command: string, args?: Record<string, unknown>) =>
  invoke<T>(command, args).catch((e: unknown) => { throw e instanceof Error ? e : new Error(String(e)); });

await mount({
  folder: () => call<string | null>('folder'),
  chooseFolder: start => call<string | null>('choose_folder', { start }),
  cliFolder: () => call<string | null>('cli_folder'),
  lock: async body => {
    await call('acquire_write_lock', { agent: 'app' });
    try { return await body(); }
    finally { await call('release_write_lock'); }
  },
  read: file => call<string | null>({ inbox: 'read_inbox', tasks: 'read_tasks', trash: 'read_trash' }[file]),
  write: (file, text) => call<boolean>({ inbox: 'write_inbox', tasks: 'write_tasks', trash: 'write_trash' }[file], { text }),
  remove: file => call<void>({ inbox: 'remove_inbox', tasks: 'remove_tasks', trash: 'remove_trash' }[file]),
  readRoot: () => call<RootFiles | null>('read_root'),
  badge: count => call<void>('set_badge', { count }),
  onUpdate: async ({ offer, restart }) => {
    await listen<string>('update-available', e => offer(e.payload));
    await listen('update-restart', () => restart());
  },
  installUpdate: () => call<void>('check_for_updates'),
  restartForUpdate: () => call<void>('restart_for_update'),
  onFolderChanged: async changed => { await listen('folder-changed', () => changed(), { target: 'main' }); },
  showMenu: choices => call<void>('task_menu', { choices }),
  onMenu: async chosen => { await listen<string>('task-menu', e => chosen(e.payload), { target: 'main' }); },
  sync: {
    readRecord: name => call<string | null>('read_sync_record', { name }),
    generation: () => call<number>('sync_generation'),
    session: generation => ({
      folder: {
        scan: () => call('sync_scan', { generation }),
        read: path => call<string | null>('sync_read', { generation, path }),
        write: (path, text) => call<void>('sync_write', { generation, path, text }),
        remove: path => call<void>('sync_remove', { generation, path }),
        lock: async body => {
          await call('acquire_write_lock', { agent: 'app' });
          try { return await body(); }
          finally { await call('release_write_lock'); }
        },
      },
      store: {
        read: name => call<string | null>('read_sync_record', { name }),
        write: (name, text) => call<void>('write_sync_record', { generation, name, text }),
      },
      publish: status => call<void>('publish_sync_status', { generation, text: JSON.stringify(status) }),
    }),
    signOut: (reason, generation) => call<void>('sign_out_sync', { reason, generation }),
    server: appSyncServer(),
    crypto: window.crypto,
    onAccount: async changed => { await listen('sync-account', () => changed(), { target: 'main' }); },
    deviceName: () => call<string>('device_name'),
    onStatus: async heard => { await listen<SyncStatus>('sync-status', e => heard(e.payload), { target: 'main' }); },
  },
});

// The window is hidden until the page is drawn. Frames only run once it is visible:
// the first is requested before layout, the second runs after that layout has been painted.
await invoke('ready');
requestAnimationFrame(() => requestAnimationFrame(() => { void invoke('first_frame'); }));
