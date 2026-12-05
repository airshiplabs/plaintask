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

const root = document.documentElement;
const tokenPx = (name: string) => parseFloat(getComputedStyle(root).getPropertyValue(name));
const systemText = document.body.appendChild(Object.assign(document.createElement('span'), { className: 'app__system-text' }));
const moveSidebarMarkToShownList = () => {
  const sidebar = document.querySelector<HTMLElement>('[data-side] .pt-nav');
  if (sidebar) window.Plaintask.moveIndicator(sidebar);
};
const keepHeaderButtonWholePixelsWide = () => {
  const button = document.querySelector<HTMLElement>('[data-head] .pt-view-h > .pt-btn');
  if (!button?.style.width) return;
  button.style.width = '';
  button.style.width = Math.ceil(button.getBoundingClientRect().width) + 'px';
};
let showEachHintUnderItsFieldWhenWiderThanIt = () => {};
const followSystemTextSize = () => {
  const scale = parseFloat(getComputedStyle(systemText).fontSize) / tokenPx('--root-system-text-size');
  root.classList.add('is-resizing-text');
  root.style.fontSize = tokenPx('--root-text-size') * scale + 'px';
  void root.offsetHeight;
  root.classList.remove('is-resizing-text');
  showEachHintUnderItsFieldWhenWiderThanIt();
  requestAnimationFrame(() => {
    keepHeaderButtonWholePixelsWide();
    moveSidebarMarkToShownList();
  });
};
followSystemTextSize();
new ResizeObserver(followSystemTextSize).observe(systemText);

const main = document.querySelector<HTMLElement>('.app__main')!, list = document.querySelector<HTMLElement>('[data-list]')!;
new ResizeObserver(() => main.style.setProperty('--list-height', list.offsetHeight + 'px')).observe(list);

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
}, { narrow: matchMedia(`(max-width: ${BREAKPOINT_COMPACT_PX - 1}px)`) });

const hinted = [...document.querySelectorAll<HTMLInputElement>('.pt-field > .pt-input[placeholder]')].map(input => {
  const under = input.parentElement!.appendChild(Object.assign(document.createElement('span'), { className: 'pt-field__hint', textContent: input.placeholder }));
  under.setAttribute('aria-hidden', 'true');
  return { input, under };
});
showEachHintUnderItsFieldWhenWiderThanIt = () => {
  for (const { input, under } of hinted) {
    const field = input.parentElement!, style = getComputedStyle(input), room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    field.setAttribute('data-hint-under', '');
    const hint = document.createRange();
    hint.selectNodeContents(under);
    const lines = new Set([...hint.getClientRects()].map(line => Math.round(line.top)));
    field.toggleAttribute('data-hint-under', lines.size !== 1 || hint.getBoundingClientRect().width > room);
  }
};
const fieldWidths = new ResizeObserver(showEachHintUnderItsFieldWhenWiderThanIt);
for (const { input } of hinted) fieldWidths.observe(input);
