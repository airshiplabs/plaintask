import { invoke } from '@tauri-apps/api/core';
import { mount } from '../../desktop/src/app.ts';

const call = <T>(command: string, args?: Record<string, unknown>) =>
  invoke<T>(command, args).catch((e: unknown) => { throw e instanceof Error ? e : new Error(String(e)); });

const breakpointCompact = getComputedStyle(document.documentElement).getPropertyValue('--breakpoint-compact').trim();
if (!breakpointCompact) throw new Error('tokens.css has no --breakpoint-compact');

const narrow = matchMedia(`(width < ${breakpointCompact})`);

const viewport = window.visualViewport;
let coveredAsTheAppSays: number | undefined;
const keyboard = () => {
  if (!viewport) return;
  const covered = coveredAsTheAppSays ?? Math.max(0, document.documentElement.clientHeight - viewport.height - viewport.offsetTop);
  document.documentElement.style.setProperty('--keyboard', covered + 'px');
};
const showFocusedField = () => {
  const field = document.activeElement;
  if (!viewport || !(field instanceof HTMLInputElement) || field.closest('.app__sheet')) return;
  const room = coveredAsTheAppSays === undefined ? viewport.height : document.documentElement.clientHeight - coveredAsTheAppSays;
  const fieldBox = field.getBoundingClientRect(), form = field.form?.getBoundingClientRect();
  const buttons = field.form?.querySelector('.pt-composer__actions')?.getBoundingClientRect();
  const spare = buttons ? room - (buttons.bottom - fieldBox.top) : -1;
  const lastShown = form && buttons && spare >= 0 ? Math.min(form.bottom, buttons.bottom + spare / 2) : fieldBox.bottom;
  scrollTo(0, Math.max(0, lastShown + scrollY - room));
};
const measureKeyboardAgain = () => {
  const field = document.activeElement;
  if (field instanceof HTMLInputElement && field.type === 'text') field.inputMode = field.inputMode ? '' : 'text';
};
const layOutFixedBoxesAgain = () => {
  for (const box of document.querySelectorAll<HTMLElement>('.app__sheet, .app__toasts')) box.style.maxWidth = box.style.maxWidth ? '' : '100%';
};

const QUIET_MS = 300;
let quiet: ReturnType<typeof setTimeout> | undefined, windowResized = false;
const settle = () => {
  if (windowResized) { measureKeyboardAgain(); layOutFixedBoxesAgain(); }
  windowResized = false;
  if (document.querySelector('.app__sheet.is-open')) scrollTo(0, 0);
};
const waitForQuiet = () => {
  clearTimeout(quiet);
  quiet = setTimeout(settle, QUIET_MS);
};
addEventListener('resize', () => { windowResized = true; waitForQuiet(); });
viewport?.addEventListener('resize', () => { keyboard(); showFocusedField(); waitForQuiet(); });
viewport?.addEventListener('scroll', () => { keyboard(); waitForQuiet(); });
addEventListener('plaintask:keyboard', e => { coveredAsTheAppSays = (e as CustomEvent<number>).detail; keyboard(); showFocusedField(); waitForQuiet(); });
document.addEventListener('transitionend',e => { if (e.target instanceof Node && e.target.contains(document.activeElement)) showFocusedField(); });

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
}, { narrow });
narrow.addEventListener('change', showFocusedField);
