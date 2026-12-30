import { invoke } from '@tauri-apps/api/core';
import type { ProSync, RootFiles } from '@plaintask/core';
import { appSyncServer } from '../../desktop/src/sync-net.ts';
import { syncSettings } from './sync-settings.ts';
import { type SyncBackend, mount } from '../../desktop/src/app.ts';

const call = <T>(command: string, args?: Record<string, unknown>) =>
  invoke<T>(command, args).catch((e: unknown) => {
    throw e instanceof Error ? e : new Error(String(e));
  });

const breakpointCompact = getComputedStyle(document.documentElement).getPropertyValue('--breakpoint-compact').trim();
if (!breakpointCompact) throw new Error('tokens.css has no --breakpoint-compact');

const narrow = matchMedia(`(width < ${breakpointCompact})`);

const viewport = window.visualViewport;
let coveredAsTheAppSays: number | undefined;
const keyboard = () => {
  if (!viewport) return;
  const covered =
    coveredAsTheAppSays ?? Math.max(0, document.documentElement.clientHeight - viewport.height - viewport.offsetTop);
  document.documentElement.style.setProperty('--keyboard', covered + 'px');
};
const focusedFieldReach = () => {
  const field = document.activeElement;
  if (!viewport || !(field instanceof HTMLInputElement) || field.closest('.app__sheet')) return null;
  const room =
    coveredAsTheAppSays === undefined ? viewport.height : document.documentElement.clientHeight - coveredAsTheAppSays;
  const holder = field.form ?? field.closest('.pt-task.is-card');
  const fieldBox = field.getBoundingClientRect(),
    form = holder?.getBoundingClientRect();
  const buttons = holder?.querySelector('.pt-composer__actions, .app__card-tools')?.getBoundingClientRect();
  const spare = buttons ? room - (buttons.bottom - fieldBox.top) : -1;
  const lastShown = form && buttons && spare >= 0 ? Math.min(form.bottom, buttons.bottom + spare / 2) : fieldBox.bottom;
  return { field, covered: lastShown - room };
};
const showFocusedField = () => {
  const reach = focusedFieldReach();
  if (reach) scrollTo(0, Math.max(0, reach.covered + scrollY));
};
const showFocusedFieldInItsList = () => {
  const reach = focusedFieldReach(),
    list = reach?.field.closest('[data-scroll]');
  if (reach && list && reach.covered > 0) list.scrollTop += reach.covered;
};
const measureKeyboardAgain = () => {
  const field = document.activeElement;
  if (field instanceof HTMLInputElement && field.type === 'text') field.inputMode = field.inputMode ? '' : 'text';
};
const layOutFixedBoxesAgain = () => {
  for (const box of document.querySelectorAll<HTMLElement>('.app__sheet, .app__toasts'))
    box.style.maxWidth = box.style.maxWidth ? '' : '100%';
};

const QUIET_MS = 300;
let quiet: ReturnType<typeof setTimeout> | undefined,
  windowResized = false;
const settle = () => {
  if (windowResized) {
    measureKeyboardAgain();
    layOutFixedBoxesAgain();
  }
  windowResized = false;
  if (document.querySelector('.app__sheet.is-open')) scrollTo(0, 0);
  showFocusedFieldInItsList();
};
const waitForQuiet = () => {
  clearTimeout(quiet);
  quiet = setTimeout(settle, QUIET_MS);
};
addEventListener('resize', () => {
  windowResized = true;
  waitForQuiet();
});
viewport?.addEventListener('resize', () => {
  keyboard();
  showFocusedField();
  waitForQuiet();
});
viewport?.addEventListener('scroll', () => {
  keyboard();
  waitForQuiet();
});
addEventListener('plaintask:keyboard', (e) => {
  coveredAsTheAppSays = (e as CustomEvent<number>).detail;
  keyboard();
  showFocusedField();
  waitForQuiet();
});
type ScreenPlugin = { postMessage(message: null): void };
const screenPlugin = () =>
  (window as { webkit?: { messageHandlers?: { screen?: ScreenPlugin } } }).webkit?.messageHandlers?.screen;
document.addEventListener('focusin', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
    screenPlugin()?.postMessage(null);
});
document.addEventListener('transitionend', (e) => {
  if (e.target instanceof Node && e.target.contains(document.activeElement)) showFocusedField();
});

const zoom = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!,
  zoomable = zoom.content;
const isField = (target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
const lockZoom = (locked: boolean) => {
  const content = locked ? zoomable + ', maximum-scale=1' : zoomable;
  if (zoom.content !== content) zoom.content = content;
};
document.addEventListener('focusin', (e) => {
  // Settings fields already use at least 16px, so focusing them does not trigger iOS zoom.
  lockZoom(isField(e.target) && !e.target.closest('[data-settings-sheet]'));
});
const hideCaretWhileMoving = (field: Element) => {
  const moving = document
    .getAnimations()
    .filter((a) => a.effect instanceof KeyframeEffect && a.effect.target?.contains(field));
  if (!moving.length) return;
  field.classList.add('is-moving');
  Promise.allSettled(moving.map((a) => a.finished)).then(() => field.classList.remove('is-moving'));
};
document.addEventListener('focusin', (e) => {
  if (e.target instanceof Element && isField(e.target)) hideCaretWhileMoving(e.target);
});
document.addEventListener('focusout', (e) => {
  if (!isField(e.relatedTarget)) lockZoom(false);
});
new MutationObserver(() => {
  if (!isField(document.activeElement)) lockZoom(false);
}).observe(document.body, { childList: true, subtree: true });

const root = document.documentElement;
const tokenPx = (name: string) => parseFloat(getComputedStyle(root).getPropertyValue(name));
const systemText = document.body.appendChild(
  Object.assign(document.createElement('span'), { className: 'app__system-text' }),
);
const moveSidebarMarkToShownList = () => {
  const sidebar = document.querySelector<HTMLElement>('[data-side] .pt-nav');
  if (sidebar) window.Plaintask.moveIndicator(sidebar);
};
const keepPinnedWidthsWholePixelsWide = () => {
  const pinned = [
    ...document.querySelectorAll<HTMLElement>('[data-head] .pt-view-h > .pt-btn, [data-list] .app__card .pt-chip'),
  ].filter((e) => e.style.width);
  for (const e of pinned) e.style.width = '';
  const widths = pinned.map((e) => Math.ceil(e.getBoundingClientRect().width) + 'px');
  pinned.forEach((e, i) => {
    e.style.width = widths[i]!;
  });
};
let showEachHintUnderItsFieldWhenWiderThanIt = () => {};
const followSystemTextSize = () => {
  const scale = parseFloat(getComputedStyle(systemText).fontSize) / tokenPx('--root-system-text-size');
  const was = root.style.fontSize;
  root.classList.add('is-resizing-text');
  root.style.fontSize = tokenPx('--root-text-size') * scale + 'px';
  void root.offsetHeight;
  root.classList.remove('is-resizing-text');
  if (was && was !== root.style.fontSize) dispatchEvent(new Event('resize'));
  showEachHintUnderItsFieldWhenWiderThanIt();
  requestAnimationFrame(() => {
    keepPinnedWidthsWholePixelsWide();
    moveSidebarMarkToShownList();
  });
};
followSystemTextSize();
new ResizeObserver(followSystemTextSize).observe(systemText);

const main = document.querySelector<HTMLElement>('.app__main')!,
  list = document.querySelector<HTMLElement>('[data-list]')!;
new ResizeObserver(() => main.style.setProperty('--list-height', list.offsetHeight + 'px')).observe(list);

const keepOnlyCameToFront = (event: FocusEvent) => {
  if (event.target === window && event.isTrusted) event.stopImmediatePropagation();
};
window.addEventListener('focus', keepOnlyCameToFront, true);

let engine: ProSync | null = null;
let restart = () => {};
const folder = () => call<string>('folder');
const lock = async <T>(body: () => Promise<T>) => {
  await call<void>('acquire_write_lock');
  try {
    return await body();
  } finally {
    await call<void>('release_write_lock');
  }
};
const sync: SyncBackend = {
  readRecord: (name) => call<string | null>('read_sync_record', { name }),
  generation: () => call<number>('sync_generation'),
  session: (generation) => ({
    folder: {
      scan: () => call('sync_scan', { generation }),
      read: (path) => call<string | null>('sync_read', { generation, path }),
      write: (path, text) => call<void>('sync_write', { generation, path, text }),
      remove: (path) => call<void>('sync_remove', { generation, path }),
      lock,
    },
    store: {
      read: (name) => call<string | null>('read_sync_record', { name }),
      write: (name, text) => call<void>('write_sync_record', { generation, name, text }),
    },
    publish: async (status) => {
      await call<void>('publish_sync_status', { generation, text: JSON.stringify(status) });
      settings.status(status);
    },
  }),
  signOut: async (reason, generation) => {
    await call<void>('sign_out_sync', { reason, generation });
    if ((await sync.readRecord('device.json')) === null) settings.revoked();
  },
  server: appSyncServer((token, access) => settings.access(token, access)),
  crypto: window.crypto,
  onAccount: async (changed) => {
    restart = changed;
  },
  deviceName: () => call<string>('device_name'),
  onStatus: async () => {},
};
const settings = syncSettings(
  sync,
  folder,
  () => restart(),
  () => call<void>('sign_out_sync'),
);
const resume = () => {
  if (!document.hidden) engine?.resume();
};
const flush = async () => {
  // The engine queues edits made during an upload. Only the latest flush may end the background task.
  const ticket = await call<number>('begin_background_flush');
  try {
    await engine?.flush();
  } finally {
    await call<void>('end_background_flush', { ticket });
  }
};
for (const event of ['pagehide', 'plaintask:background'])
  addEventListener(event, () => {
    void flush();
  });
for (const event of ['focus', 'online', 'pageshow']) addEventListener(event, resume);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) void flush();
  else resume();
});

await mount(
  {
    folder,
    lock,
    sync,
    readRoot: () => call<RootFiles | null>('read_root'),
    cliFolder: async () => null,
    read: (file) => call<string | null>({ inbox: 'read_inbox', tasks: 'read_tasks', trash: 'read_trash' }[file]),
    write: (file, text) =>
      call<boolean>({ inbox: 'write_inbox', tasks: 'write_tasks', trash: 'write_trash' }[file], { text }),
    remove: (file) => call<void>({ inbox: 'remove_inbox', tasks: 'remove_tasks', trash: 'remove_trash' }[file]),
    badge: async () => {},
    onUpdate: async () => {},
    showMenu: async () => {},
    onMenu: async () => {},
    installUpdate: async () => {},
    restartForUpdate: async () => {},
    onFolderChanged: async () => {},
  },
  {
    narrow,
    onEngine: (next) => {
      engine = next;
    },
    onWritten: () => {
      void call<void>('reload_companions');
    },
  },
);
settings.mount();
narrow.addEventListener('change', showFocusedField);

const VIEW_KEYS: Record<string, string> = { inbox: '1', today: '2', upcoming: '3', anytime: '4', trash: '5' };
const showOpenedView = async () => {
  const key = VIEW_KEYS[(await call<string | null>('opened_view')) ?? ''];
  if (key) document.dispatchEvent(new KeyboardEvent('keydown', { key, metaKey: true, bubbles: true }));
};
addEventListener('plaintask:view-opened', () => {
  void showOpenedView();
});
await showOpenedView();

const hinted = [...document.querySelectorAll<HTMLInputElement>('.pt-field .pt-input[placeholder]')].map((input) => {
  const under = input
    .closest('.pt-field')!
    .appendChild(
      Object.assign(document.createElement('span'), { className: 'pt-field__hint', textContent: input.placeholder }),
    );
  under.setAttribute('aria-hidden', 'true');
  return { input, under };
});
showEachHintUnderItsFieldWhenWiderThanIt = () => {
  for (const { input, under } of hinted) {
    const field = input.closest('.pt-field')!,
      style = getComputedStyle(input),
      room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    field.setAttribute('data-hint-under', '');
    const hint = document.createRange();
    hint.selectNodeContents(under);
    const lines = new Set([...hint.getClientRects()].map((line) => Math.round(line.top)));
    field.toggleAttribute('data-hint-under', lines.size !== 1 || hint.getBoundingClientRect().width > room);
  }
};
const fieldWidths = new ResizeObserver(showEachHintUnderItsFieldWhenWiderThanIt);
for (const { input } of hinted) fieldWidths.observe(input);
