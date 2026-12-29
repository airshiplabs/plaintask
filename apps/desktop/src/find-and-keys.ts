import { findTasks, dueLabel, VIEWS, localDate, whenLabel, type Found, type ViewId, type Task } from '@plaintask/core';
import { attachRich, type RichSource } from './richInput.ts';
import { matchShortcuts, type Shortcut, type ShortcutGroup } from './shortcuts.ts';
import { P, $, esc, rowOf, entriesOf, check, type AppState, type CardControls } from './app-dom.ts';
import type { Rows } from './rows.ts';

const KEYS =
  '<div class="app__keys-body"><div class="app__keys-head"><h2>Keyboard shortcuts</h2>' +
  P.Button({ label: 'Close', variant: 'ghost', icon: 'close', iconOnly: true }) +
  '</div>' +
  P.Field({ id: 'keys-find', name: 'shortcuts', label: 'Find shortcuts', placeholder: 'e.g. today' }) +
  '<div class="app__keys-found" aria-live="polite" data-keys-found></div></div>';
const doesHTML = ({ does, hint }: Shortcut) => {
  const at = hint ? does.indexOf(hint) : -1;
  return at < 0
    ? esc(does)
    : esc(does.slice(0, at)) +
        '<span class="app__keys-hint">' +
        esc(hint!) +
        '</span>' +
        esc(does.slice(at + hint!.length));
};
const shortcutHTML = (shortcut: Shortcut) =>
  '<li><span class="app__keys-key">' +
  shortcut.keys.map((k) => '<kbd class="pt-kbd">' + esc(k) + '</kbd>').join(' ') +
  '</span>' +
  '<span>' +
  doesHTML(shortcut) +
  '</span></li>';
const groupHTML = (group: ShortcutGroup) =>
  '<section><h3>' + esc(group.title) + '</h3><ul>' + group.shortcuts.map(shortcutHTML).join('') + '</ul></section>';
const shortcutsHTML = (query: string) => {
  const found = matchShortcuts(query);
  return found.length
    ? found.map(groupHTML).join('')
    : '<p role="status">No shortcuts match "' + esc(query.trim()) + '"</p>';
};

const FIND =
  '<div class="app__keys-body app__find-body"><div class="app__keys-head"><h2>Find</h2>' +
  P.Button({ label: 'Close', variant: 'ghost', icon: 'close', iconOnly: true }) +
  '</div>' +
  P.Field({ id: 'find-words', name: 'find', label: 'Find tasks' }) +
  '<div class="app__find-found" aria-live="polite" data-find-found></div></div>';
const foundHTML = (found: readonly Found[], query: string, day: string) => {
  if (!query.trim()) return '<p>Type words, a #tag, or due:today.</p>';
  if (!found.length) return '<p role="status">No tasks match "' + esc(query.trim()) + '"</p>';
  return (
    '<ul class="pt-found">' +
    found
      .map((one, at) => {
        const words = [one.task.title, ...one.task.tags.map((tag) => '#' + tag)].join(' ');
        const notes = [
          one.where,
          ...(one.task.when !== undefined ? [whenLabel(one.task.when, day)] : []),
          ...(one.task.due !== undefined ? [dueLabel(one.task.due, day)] : []),
        ].join(' · ');
        const inner = '<span class="pt-found__title">' + esc(words) + '</span><small>' + esc(notes) + '</small>';
        return '<li><button type="button" class="pt-found__item" data-find-at="' + at + '">' + inner + '</button></li>';
      })
      .join('') +
    '</ul>'
  );
};

export function createDialogs(
  state: AppState,
  typing: RichSource,
  closeComposer: (returnFocus?: boolean) => void,
  showMoved: (view: ViewId, task: Task) => void,
) {
  const keys = $<HTMLDialogElement>('[data-keys]');
  keys.innerHTML = KEYS;
  const keysField = $<HTMLInputElement>('input', keys),
    found = $('[data-keys-found]', keys);
  const showShortcuts = () => {
    found.innerHTML = shortcutsHTML(keysField.value);
  };
  function openKeys() {
    keysField.value = '';
    showShortcuts();
    keys.showModal();
    keysField.focus();
  }
  keysField.addEventListener('input', showShortcuts);
  $('.app__keys-head button', keys).addEventListener('click', () => keys.close());

  keys.addEventListener('click', (e) => {
    if (e.target === keys) keys.close();
  });

  const finder = $<HTMLDialogElement>('[data-find]');
  finder.innerHTML = FIND;
  const findField = $<HTMLInputElement>('input', finder),
    findFound = $('[data-find-found]', finder);
  attachRich(findField, typing);
  let findings: Found[] = [];
  function showFound() {
    const today = localDate(new Date());
    findings =
      state.text === null ? [] : findTasks(entriesOf(state.text), findField.value, today).filter((one) => one.view);
    findFound.innerHTML = foundHTML(findings, findField.value, today);
  }
  function openFind() {
    if (state.text === null || finder.open) return;
    closeComposer(false);
    if (state.session.rename === 'editing') state.field?.keep();
    showFound();
    finder.showModal();
    findField.focus();
    findField.select();
  }
  function openFound(at: number) {
    const one = findings[at];
    if (!one?.view) return;
    finder.close();
    showMoved(one.view, one.task);
  }
  const foundButtons = () => [...findFound.querySelectorAll<HTMLElement>('[data-find-at]')];
  findField.addEventListener('input', showFound);
  findField.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = foundButtons()[0];
      if (first) openFound(Number(first.dataset.findAt));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      foundButtons()[0]?.focus();
    }
  });
  findFound.addEventListener('keydown', (e) => {
    const buttons = foundButtons(),
      at = buttons.indexOf(e.target as HTMLElement);
    if (at < 0 || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && at === 0) findField.focus();
    else buttons[Math.min(Math.max(at + (e.key === 'ArrowDown' ? 1 : -1), 0), buttons.length - 1)]?.focus();
  });
  findFound.addEventListener('click', (e) => {
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-find-at]') : null;
    if (item) openFound(Number(item.dataset.findAt));
  });
  $('.app__keys-head button', finder).addEventListener('click', () => finder.close());
  finder.addEventListener('click', (e) => {
    if (e.target === finder) finder.close();
  });

  function bindKeys(
    chrome: { nav: HTMLElement; rows: Rows; readonly confirming: boolean; confirmEmpty(asks: boolean): void },
    { startRename, openDayPicker, openRepeat }: CardControls,
    {
      overwriteDialog,
      repeatDialog,
      select,
      openComposer,
      planForToday,
      moveToTrash,
    }: {
      overwriteDialog: HTMLDialogElement;
      repeatDialog: HTMLDialogElement;
      select(view: ViewId): void;
      openComposer(): void;
      planForToday(li: HTMLElement): Promise<void>;
      moveToTrash(li: HTMLElement): void;
    },
  ) {
    const { nav, rows, confirmEmpty } = chrome;
    document.addEventListener('keydown', (e) => {
      if (overwriteDialog.open) return;
      if (keys.open) {
        if (e.key === 'Escape') {
          e.preventDefault();
          keys.close();
        }
        return;
      }
      if (finder.open) {
        if (e.key === 'Escape') {
          e.preventDefault();
          finder.close();
        }
        return;
      }
      if (repeatDialog.open) return;
      if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openFind();
        return;
      }
      if (e.key === '?' && !(e.target instanceof HTMLInputElement) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        openKeys();
        return;
      }
      if (
        (e.key === 'f' || e.key === 'F') &&
        !(e.target instanceof HTMLInputElement) &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault();
        openFind();
        return;
      }
      if (e.key === 'Escape' && state.session.composer === 'open') {
        e.preventDefault();
        closeComposer();
        return;
      }
      if (e.key === 'Escape' && chrome.confirming) {
        e.preventDefault();
        confirmEmpty(false);
        return;
      }
      if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        const view = VIEWS[Number(e.key) - 1];
        if (view) {
          e.preventDefault();
          if (e.target instanceof HTMLInputElement) e.target.blur();
          select(view);
        }
        return;
      }
      if (
        e.target instanceof HTMLInputElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        state.session.view !== 'inbox' ||
        state.session.composer === 'open'
      )
        return;
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        openComposer();
        return;
      }
      const focused = rowOf(e.target, '.pt-check');
      if (e.key === 'Enter' && focused) {
        e.preventDefault();
        startRename(focused);
        return;
      }
      if ((e.key === 't' || e.key === 'T') && focused) {
        e.preventDefault();
        void planForToday(focused);
        return;
      }
      if ((e.key === 'p' || e.key === 'P') && focused) {
        e.preventDefault();
        openDayPicker(focused, 'when');
        return;
      }
      if ((e.key === 'd' || e.key === 'D') && focused) {
        e.preventDefault();
        openDayPicker(focused, 'due');
        return;
      }
      if ((e.key === 'r' || e.key === 'R') && focused) {
        e.preventDefault();
        openRepeat(focused);
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && focused) {
        e.preventDefault();
        moveToTrash(focused);
        return;
      }
      const down = e.key === 'j' || e.key === 'ArrowDown',
        up = e.key === 'k' || e.key === 'ArrowUp';
      const count = rows.count();
      if (!(down || up) || !count) return;
      e.preventDefault();
      const current = rowOf(document.activeElement);
      const at = current ? rows.indexOf(current) : -1;
      const next = rows.reveal(down ? Math.min(at + 1, count - 1) : Math.max(at - 1, 0));
      if (next) check(next).focus();
    });

    const hint = (e: KeyboardEvent) => {
      nav.classList.toggle('is-hinting', e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey);
    };
    document.addEventListener('keydown', hint);
    document.addEventListener('keyup', hint);
    window.addEventListener('blur', () => {
      nav.classList.remove('is-hinting');
    });
  }
  return { bindKeys, openFind };
}
