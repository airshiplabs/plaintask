import {
  dueLabel,
  dueSoon,
  VIEWS,
  viewsOf,
  pastDayLabel,
  repeatLabel,
  shortDate,
  TITLE,
  upcomingGroup,
  whenLabel,
  type Docs,
  type OpenView,
  type Task,
} from '@plaintask/core';
import { rowList } from './rows.ts';
import {
  type Backend,
  P,
  $,
  esc,
  reason,
  rowKey,
  FIND_OPENER,
  SETTINGS_OPENER,
  EMPTY,
  type AppState,
} from './app-dom.ts';

export function createViewChrome(
  state: AppState,
  backend: Backend,
  {
    list,
    scroll,
    head,
    toasts,
    narrow,
    showShell,
    hasBackButton,
    toast,
  }: {
    list: HTMLElement;
    scroll: HTMLElement;
    head: HTMLElement;
    toasts: HTMLElement;
    narrow(): boolean;
    showShell(): void;
    hasBackButton(): boolean;
    toast(message: string): void;
  },
) {
  /** In Trash and Upcoming: the heading over the first row of each group, by that row's key. */
  let headings = new Map<string, string>();
  const withHeading = (html: string, id: string) => html.replace(/^<li[^>]*>/, (li) => li + (headings.get(id) ?? ''));
  const rowHTML = (task: Task) => {
    const row = {
      id: rowKey(task),
      title: task.title,
      tags: [...task.tags],
      ...(task.repeat !== undefined && { repeat: repeatLabel(task.repeat) }),
    };
    if (state.shown === 'trash') return withHeading(P.TaskRow({ ...row, trashed: true }), row.id);
    const html = P.TaskRow(
      {
        ...row,
        ...(task.when !== undefined && { when: whenLabel(task.when, state.day) }),
        ...(task.due !== undefined && { due: dueLabel(task.due, state.day), dueSoon: dueSoon(task.due, state.day) }),
      },
      {
        showWhen:
          state.shown !== 'today' &&
          !(state.shown === 'upcoming' && task.when!.length === 10 && upcomingGroup(task.when!, state.day).note),
      },
    );
    return state.shown === 'upcoming' ? withHeading(html, row.id) : html;
  };
  /** One heading per day deleted, over that day's first row: "Yesterday Mon 30 Nov". */
  function trashHeadingsOf(trashed: readonly Task[]): Map<string, string> {
    const found = new Map<string, string>();
    let last: string | undefined | null = null;
    for (const task of trashed) {
      if (task.deleted === last) continue;
      last = task.deleted;
      const short = last === undefined ? '' : shortDate(last, state.day),
        label = last === undefined ? 'Unknown day' : pastDayLabel(last, state.day);
      found.set(rowKey(task), P.GroupHeader({ label, ...(short && short !== label && { note: short }) }));
    }
    return found;
  }
  /** One heading per group of days, over that group's first row: "Tomorrow 11 Dec", "January 2027", "2028". */
  function upcomingHeadingsOf(upcoming: readonly Task[]): Map<string, string> {
    const found = new Map<string, string>();
    let last: string | null = null;
    for (const task of upcoming) {
      const group = upcomingGroup(task.when!.slice(0, 10), state.day);
      if (group.key === last) continue;
      last = group.key;
      found.set(rowKey(task), P.GroupHeader({ label: group.label, ...(group.note && { note: group.note }) }));
    }
    return found;
  }
  const rows = rowList(list, $('[data-scroll]'), rowHTML, rowKey, () => EMPTY[state.shown]);
  $('[data-side]').innerHTML =
    P.Sidebar({
      items: VIEWS.map((id, at) => ({
        id,
        label: TITLE[id],
        icon: id,
        current: id === state.shown,
        kbd: P.shortcut(String(at + 1)),
      })),
    }) + (backend.sync ? '<p class="app__sync" role="status" data-sync-status></p>' : '');
  scroll.insertAdjacentHTML('afterbegin', '<div class="app__copies" role="status" data-copies></div>');
  const copies = $('[data-copies]', scroll);
  const nav = $('.pt-nav');
  P.moveIndicator(nav);
  const badgesOf = (counted: string) => [...document.querySelectorAll<HTMLElement>('[data-badge="' + counted + '"]')];
  const badges = { inbox: badgesOf('inbox'), today: badgesOf('today') };
  type Counted = keyof typeof badges; // the views the sidebar counts
  const NONE: Record<OpenView, number> = { inbox: 0, today: 0, upcoming: 0, anytime: 0 }; // Trash has no count
  let counts = NONE;

  let trashed = 0; // the number of tasks in Trash, as last drawn
  let confirming = false; // Trash's header asks "Delete N tasks forever?" in place of its Empty Trash button
  let savingShown = false; // a save has been waiting, so the header says Saving…
  /** Puts Saving… back after the header is drawn again, beside the title. */
  function paintSaving() {
    head.querySelector('[data-saving]')?.remove();
    if (!savingShown) return;
    const slot = head.querySelector('.pt-view-h:not(.pt-view-h--large) > div') ?? head.querySelector('.pt-view-h');
    slot?.insertAdjacentHTML('beforeend', '<p class="app__saving" role="status" data-saving>Saving\u2026</p>');
  }
  function showHeader(canAdd: boolean) {
    showShell();
    const inTrash = state.shown === 'trash',
      asks = inTrash && canAdd && trashed > 0;
    confirming &&= asks;
    if (narrow()) {
      head.innerHTML = state.browsing
        ? P.ViewHeader({ title: 'Browse', large: true })
        : P.ViewHeader({
            title: TITLE[state.shown],
            large: true,
            ...(state.shown === 'today' && { subtitle: shortDate(state.day, state.day) }),
            ...(hasBackButton() && { back: 'Browse' }),
          });
      const find = canAdd && !state.browsing && !inTrash ? FIND_OPENER : '';
      $('header', head).insertAdjacentHTML(
        'beforeend',
        '<span class="app__tools">' + find + SETTINGS_OPENER + '</span>',
      );
      if (state.browsing || !asks) {
        paintSaving();
        return;
      }
      if (!confirming) {
        $('header', head).insertAdjacentHTML('beforeend', P.Button({ label: 'Empty Trash', variant: 'ghost' }));
        paintSaving();
        return;
      }
    } else {
      head.innerHTML = P.ViewHeader({
        title: TITLE[state.shown],
        ...(state.shown === 'today' && { subtitle: shortDate(state.day, state.day) }),
        ...(canAdd && !inTrash && { action: { label: 'New task', variant: 'primary', icon: 'plus', kbd: 'N' } }),
        ...(asks && !confirming && { action: { label: 'Empty Trash', variant: 'ghost' } }),
      });
      const action = head.querySelector<HTMLElement>('.pt-view-h > .pt-btn'),
        width = action?.getBoundingClientRect().width;
      if (action && width) action.style.width = Math.ceil(width) + 'px';
      if (canAdd && !inTrash) $('header', head).insertAdjacentHTML('beforeend', FIND_OPENER);
    }
    if (!confirming) {
      paintSaving();
      return;
    }
    const confirm = document.createElement('div');
    confirm.className = 'app__confirm';
    confirm.setAttribute('role', 'group');
    confirm.setAttribute('aria-label', 'Empty Trash');
    confirm.dataset.confirm = '';
    confirm.innerHTML =
      '<span></span>' +
      P.Button({ label: 'Cancel', variant: 'ghost' }) +
      P.Button({ label: 'Delete forever', variant: 'danger' });
    $('span', confirm).textContent = 'Delete ' + trashed + (trashed === 1 ? ' task' : ' tasks') + ' forever?';
    $('header', head).append(confirm);
    paintSaving();
  }
  /** Shows or takes away the question Empty Trash asks, and puts the keyboard on Cancel or back on Empty Trash. */
  function confirmEmpty(asks: boolean) {
    confirming = asks;
    showHeader(state.text !== null);
    const target = confirming ? '[data-confirm] .pt-btn--ghost' : '.pt-view-h > .pt-btn:not([data-find-open])';
    head.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
  }

  const showDockCount = (count: number) => {
    backend.badge(count).catch((e: unknown) => console.error('Dock badge:', reason(e)));
  };
  function showBadge(view: Counted, count: number, animate: boolean): boolean {
    const label = count ? String(count) : '',
      stale = badges[view].filter((badge) => badge.textContent !== label);
    for (const badge of stale) {
      badge.textContent = label;
      if (animate) P.bump(badge);
    }
    return stale.length > 0;
  }
  /** The Dock icon counts the Inbox and Today together. */
  function showCounts(next: Record<OpenView, number>, animate: boolean) {
    const total = next.inbox + next.today;
    if (total !== counts.inbox + counts.today) showDockCount(total);
    counts = next;
    showBadge('inbox', next.inbox, animate);
    showBadge('today', next.today, animate);
  }

  /** Draws the shown view from the files and counts the views. Returns the tasks it draws. */
  function showTasks(docs: Docs, animate = true): Task[] {
    const views = viewsOf(docs, state.day),
      listed = views[state.shown];
    if (state.shown === 'trash') {
      headings = trashHeadingsOf(listed);
      rows.clear('');
    } // a heading belongs to its day's first row, so every row is drawn again
    if (state.shown === 'upcoming') {
      const next = upcomingHeadingsOf(listed);
      if (next.size !== headings.size || [...next].some(([id, html]) => headings.get(id) !== html)) {
        headings = next;
        rows.clear('');
      }
    }
    const count = views.trash.length,
      changed = count !== trashed;
    trashed = count;
    if (state.shown === 'trash' && changed) showHeader(true); // Empty Trash shows only while Trash holds a task, and its question names how many
    rows.show(listed);
    showCounts(
      {
        inbox: views.inbox.length,
        today: views.today.length,
        upcoming: views.upcoming.length,
        anytime: views.anytime.length,
      },
      animate,
    );
    if (state.session.rename === 'editing' && !state.renamed?.isConnected) state.field?.keep(); // drawn again without the row being renamed
    return listed;
  }
  let warnings = '';
  /** Names each conflict copy of Inbox.md, Tasks.md and Trash.md above the list, in every view. */
  function showCopies(said: readonly string[]) {
    const html = said.map((warning) => '<p>' + esc(warning) + '</p>').join('');
    if (html === warnings) return;
    warnings = html;
    copies.innerHTML = html;
    rows.fit();
  }

  /** The toast offering an update. Unlike other toasts it stays until it is clicked or closed; a closed one comes
      back with the next check that finds the update. */
  let offered: { version: string; toast: HTMLElement } | null = null;
  function offerUpdate(version: string) {
    if (
      offered &&
      offered.version === version &&
      offered.toast.isConnected &&
      !offered.toast.classList.contains('is-leaving')
    )
      return;
    if (offered) dismiss(offered.toast);
    const wrap = document.createElement('div');
    wrap.innerHTML = P.Toast({ message: 'Plaintask ' + version + ' is available', action: 'Update' });
    const el = wrap.firstElementChild as HTMLElement;
    el.dataset.update = version;
    el.insertAdjacentHTML(
      'beforeend',
      '<button type="button" class="app__toast-close" aria-label="Close">' + P.icon('close') + '</button>',
    );
    el.addEventListener('click', (e) => {
      const button = e.target instanceof Element ? e.target.closest('button') : null;
      if (!button) return;
      dismiss(el);
      if (button.classList.contains('app__toast-close')) return;
      backend.installUpdate().catch((error: unknown) => {
        toast(reason(error));
      });
    });
    toasts.appendChild(el);
    offered = { version, toast: el };
  }
  function dismiss(el: HTMLElement) {
    if (el.classList.contains('is-leaving')) return;
    el.classList.add('is-leaving');
    setTimeout(() => {
      el.remove();
    }, 220);
  }
  /** An installed update restarts the app, but not while the new-task form is open: then it waits for the form to close. */
  let restartWaits = false;
  function restartForUpdate() {
    restartWaits = state.session.composer === 'open';
    if (!restartWaits)
      backend.restartForUpdate().catch((e: unknown) => {
        toast(reason(e));
      });
  }

  return {
    rows,
    nav,
    showTasks,
    showHeader,
    showCopies,
    showCounts,
    NONE,
    confirmEmpty,
    dismiss,
    offerUpdate,
    restartForUpdate,
    get counts() {
      return counts;
    },
    get confirming() {
      return confirming;
    },
    cancelConfirmation() {
      confirming = false;
    },
    get restartWaits() {
      return restartWaits;
    },
    showSaving(show: boolean) {
      if (!show && !savingShown) return;
      savingShown = show;
      paintSaving();
    },
  };
}
export type ViewChrome = ReturnType<typeof createViewChrome>;
