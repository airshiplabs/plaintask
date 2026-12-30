import { TITLE, type ViewId } from '@plaintask/core';
import type { Rows } from './rows.ts';
import { type PhoneShell, P, $, rowOf, type AppState } from './app-dom.ts';

const TABS = [
  { id: 'inbox', label: 'Inbox', icon: 'inbox' },
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'upcoming', label: 'Upcoming', icon: 'upcoming' },
  { id: 'browse', label: 'Browse', icon: 'folder' },
] as const;
/** The views Browse opens. Each shows a "‹ Browse" back button over its title. */
const BROWSED: readonly ViewId[] = ['anytime', 'trash'];

export function createPhoneShell(
  state: AppState,
  phone: PhoneShell | undefined,
  scroll: HTMLElement,
  head: HTMLElement,
  narrow: () => boolean,
) {
  const shell =
    phone &&
    (() => {
      const app = $('.app');
      app.insertAdjacentHTML(
        'beforeend',
        '<div class="app__tabs" role="navigation" aria-label="Lists" data-tabs>' +
          P.Fab({}) +
          P.TabBar({
            tabs: TABS.map((tab) => ({ ...tab, ...((tab.id === 'inbox' || tab.id === 'today') && { count: 0 }) })),
          }) +
          '</div>' +
          '<div class="pt-sheet-host app__sheet" data-sheet>' +
          P.Sheet({ title: 'New task', body: '' }) +
          '</div>',
      );
      $('main', app).insertAdjacentHTML(
        'beforeend',
        '<div class="app__browse" data-browse hidden>' +
          P.Sidebar({ items: BROWSED.map((id) => ({ id, label: TITLE[id], icon: id })) }) +
          '</div>',
      );
      const browse = $('[data-browse]', app);
      return {
        tabs: $('[data-tabs] .pt-tabbar', app),
        fab: $('[data-tabs] .pt-fab', app),
        sheet: $('[data-sheet]', app),
        browse,
        behindSheet: [$('main', app), $('[data-tabs]', app)],
      };
    })();
  /** Shows which tab is current, Browse or the list, and the add button where something can be added. */
  function showShell() {
    if (!shell) return;
    const tab = state.browsing || BROWSED.includes(state.shown) ? 'browse' : state.shown;
    for (const item of shell.tabs.querySelectorAll<HTMLElement>('[data-view]'))
      item.setAttribute('aria-selected', String(item.dataset.view === tab));
    shell.browse.hidden = !state.browsing;
    scroll.hidden = state.browsing;
    shell.fab.hidden = state.browsing || state.shown === 'trash' || state.text === null;
  }

  function listen(
    { rows, nav, showHeader }: { rows: Rows; nav: HTMLElement; showHeader(canAdd: boolean): void },
    moveComposerToLayout: () => void,
    moveToTrash: (li: HTMLElement) => void,
  ) {
    let scrolledToEnd = false,
      scrollerHeight = scroll.clientHeight;
    let sidebarSettingsHidden = false;
    if (phone) {
      nav.insertAdjacentHTML(
        'afterend',
        '<button type="button" class="pt-nav-item" data-open-settings aria-haspopup="dialog" aria-keyshortcuts="Meta+,">' +
          P.icon('settings') +
          '<span>Settings</span><kbd class="pt-kbd pt-nav-kbd" aria-hidden="true">' +
          P.shortcut(',') +
          '</kbd></button>',
      );
      // Hiding the sidebar can blur Settings before the width change event.
      $('[data-side] [data-open-settings]').addEventListener('blur', () => {
        sidebarSettingsHidden = narrow();
      });
      scroll.addEventListener(
        'scroll',
        () => {
          const atEnd = scroll.scrollTop >= scroll.scrollHeight - scroll.clientHeight - 1;
          if (atEnd || scroll.clientHeight === scrollerHeight) scrolledToEnd = atEnd;
        },
        { passive: true },
      );
      const keepEnd = () => {
        scrollerHeight = scroll.clientHeight;
        if (scrolledToEnd) scroll.scrollTop = scroll.scrollHeight;
      };
      new ResizeObserver(keepEnd).observe(scroll);
      addEventListener('resize', keepEnd);
    }
    if (phone) {
      const SWIPE_START_PX = 10,
        SWIPE_TRASH_SHARE = 0.35;
      let swipe: {
        li: HTMLElement;
        task: HTMLElement;
        pointer: number;
        x: number;
        y: number;
        dx: number;
        moving: boolean;
      } | null = null;
      let swiped: HTMLElement | null = null;
      const settleSwipe = (trashIt: boolean) => {
        if (!swipe) return;
        const { li, task } = swipe;
        swipe = null;
        if (trashIt) {
          moveToTrash(li);
          return;
        }
        task.style.transition = 'transform var(--d-2) var(--ease-out)';
        task.style.transform = '';
        task.addEventListener(
          'transitionend',
          () => {
            task.style.transition = '';
            delete li.dataset.swipe;
            li.querySelector('.app__swipe-trash')?.remove();
          },
          { once: true },
        );
      };
      document.addEventListener('pointerdown', (e) => {
        swiped = null;
        if (
          e.pointerType !== 'touch' ||
          !e.isPrimary ||
          swipe ||
          state.shown === 'trash' ||
          !(e.target instanceof Element) ||
          e.target.closest('input')
        )
          return;
        const li = rowOf(e.target);
        if (
          !li ||
          !rows.taskOf(li) ||
          li.dataset.leaving !== undefined ||
          (state.session.rename !== 'none' && li === state.renamed)
        )
          return;
        swipe = { li, task: $('.pt-task', li), pointer: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, moving: false };
      });
      document.addEventListener('pointermove', (e) => {
        if (!swipe || e.pointerId !== swipe.pointer) return;
        const dx = e.clientX - swipe.x,
          dy = e.clientY - swipe.y;
        if (!swipe.moving) {
          if (Math.abs(dy) > SWIPE_START_PX && Math.abs(dy) >= Math.abs(dx)) {
            swipe = null;
            return;
          }
          if (dx > -SWIPE_START_PX || Math.abs(dx) < Math.abs(dy)) return;
          swipe.moving = true;
          swipe.li.dataset.swipe = '';
          swipe.task.before(
            Object.assign(document.createElement('span'), {
              className: 'app__swipe-trash',
              ariaHidden: 'true',
              innerHTML: P.icon('trash'),
            }),
          );
        }
        swipe.dx = Math.min(0, dx);
        swipe.task.style.transform = 'translateX(' + swipe.dx + 'px)';
      });
      document.addEventListener('pointerup', (e) => {
        if (!swipe || e.pointerId !== swipe.pointer) return;
        if (!swipe.moving) {
          swipe = null;
          return;
        }
        swiped = swipe.li;
        settleSwipe(-swipe.dx > swipe.task.getBoundingClientRect().width * SWIPE_TRASH_SHARE);
      });
      document.addEventListener('pointercancel', (e) => {
        if (swipe?.pointer === e.pointerId) settleSwipe(false);
      });
      document.addEventListener(
        'click',
        (e) => {
          if (!swiped || rowOf(e.target) !== swiped) return;
          swiped = null;
          e.preventDefault();
          e.stopImmediatePropagation();
        },
        true,
      );
    }
    phone?.narrow.addEventListener('change', () => {
      const settingsFocused = sidebarSettingsHidden || document.activeElement?.matches('[data-open-settings]');
      const focusedInHeader = head.contains(document.activeElement) ? document.activeElement?.textContent : null;
      if (state.session.composer === 'open') moveComposerToLayout();
      state.browsing &&= narrow();
      P.moveIndicator(nav);
      showHeader(state.text !== null);
      rows.fit();
      if (settingsFocused) {
        const container = narrow() ? head : $('[data-side]');
        $('[data-open-settings]', container).focus();
        sidebarSettingsHidden = false;
      } else if (focusedInHeader !== null)
        [...head.querySelectorAll<HTMLElement>('.pt-btn')]
          .find((button) => button.textContent === focusedInHeader)
          ?.focus({ preventScroll: true });
    });
  }
  return { shell, showShell, listen, hasBackButton: () => BROWSED.includes(state.shown) };
}
