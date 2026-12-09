import { invoke } from '@tauri-apps/api/core';
import { mount } from '../../desktop/src/app.ts';

const call = <T>(command: string, args?: Record<string, unknown>) =>
  invoke<T>(command, args).catch((e: unknown) => { throw e instanceof Error ? e : new Error(String(e)); });

const BREAKPOINT_COMPACT_PX = 600;

const viewport = window.visualViewport;
const keyboard = () => {
  if (!viewport) return;
  const covered = Math.max(0, innerHeight - viewport.height - viewport.offsetTop);
  document.documentElement.style.setProperty('--keyboard', covered + 'px');
};
viewport?.addEventListener('resize', keyboard);
viewport?.addEventListener('scroll', keyboard);

const DEFAULT_BODY_PX = 17, REM_PX = 16;
const textSize = () => {
  const probe = document.createElement('span');
  probe.style.font = '-apple-system-body';
  document.body.append(probe);
  const scale = parseFloat(getComputedStyle(probe).fontSize) / DEFAULT_BODY_PX;
  probe.remove();
  document.documentElement.style.fontSize = REM_PX * (scale || 1) + 'px';
};
textSize();
document.addEventListener('visibilitychange', () => { if (!document.hidden) textSize(); });

const keepOnlyCameToFront = (event: FocusEvent) => { if (event.target === window && event.isTrusted) event.stopImmediatePropagation(); };
window.addEventListener('focus', keepOnlyCameToFront, true);

await mount({
  folder: () => call<string>('folder'),
  cliFolder: async () => null,
  read: file => call<string | null>({ inbox: 'read_inbox', tasks: 'read_tasks', trash: 'read_trash' }[file]),
  write: (file, text) => call<boolean>({ inbox: 'write_inbox', tasks: 'write_tasks', trash: 'write_trash' }[file], { text }),
  remove: file => call<void>({ inbox: 'remove_inbox', tasks: 'remove_tasks', trash: 'remove_trash' }[file]),
  names: () => call<string[] | null>('list_names'),
  readNamed: name => call<string | null>('read_named', { name }),
  writeNamed: (name, text) => call<boolean>('write_named', { name, text }),
  moveNamed: (from, to) => call<void>('move_named', { from, to }),
  commitMerge: (original, basis, merged, from, to) => call<void>('commit_merge', { original, basis, merged, from, to }),
  badge: async () => {},
  onUpdate: async () => {},
  showMenu: async () => {},
  onMenu: async () => {},
  installUpdate: async () => {},
  restartForUpdate: async () => {},
  onFolderChanged: async () => {},
}, { narrow: matchMedia(`(max-width: ${BREAKPOINT_COMPACT_PX - 1}px)`) });
