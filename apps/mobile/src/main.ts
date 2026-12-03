import { invoke } from '@tauri-apps/api/core';
import { mount } from '../../desktop/src/app.ts';

const call = <T>(command: string, args?: Record<string, unknown>) =>
  invoke<T>(command, args).catch((e: unknown) => { throw e instanceof Error ? e : new Error(String(e)); });

const breakpointCompact = getComputedStyle(document.documentElement).getPropertyValue('--breakpoint-compact').trim();
if (!breakpointCompact) throw new Error('tokens.css has no --breakpoint-compact');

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

await mount({
  folder: () => call<string | null>('folder'),
  chooseFolder: () => call<string | null>('choose_folder'),
  cliFolder: async () => null,
  read: file => call<string | null>({ inbox: 'read_inbox', tasks: 'read_tasks', trash: 'read_trash' }[file]),
  write: (file, text) => call<void>({ inbox: 'write_inbox', tasks: 'write_tasks', trash: 'write_trash' }[file], { text }),
  badge: async () => {},
  onUpdate: async () => {},
  installUpdate: async () => {},
  restartForUpdate: async () => {},
  onFolderChanged: async () => {},
}, { narrow: matchMedia(`(width < ${breakpointCompact})`) });
