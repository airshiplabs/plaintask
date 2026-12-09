import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { mount } from './app.ts';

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
  names: () => call<string[] | null>('list_names'),
  readNamed: name => call<string | null>('read_named', { name }),
  writeNamed: (name, text) => call<boolean>('write_named', { name, text }),
  moveNamed: (from, to) => call<void>('move_named', { from, to }),
  commitMerge: (original, basis, merged, from, to) => call<void>('commit_merge', { original, basis, merged, from, to }),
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
});

// The window is hidden until the page is drawn. Frames only run once it is visible:
// the first is requested before layout, the second runs after that layout has been painted.
await invoke('ready');
requestAnimationFrame(() => requestAnimationFrame(() => { void invoke('first_frame'); }));
