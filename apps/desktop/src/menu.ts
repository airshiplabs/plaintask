const P = window.Plaintask;

export type MenuOptions = readonly (readonly [string, string])[];

const listOf = (button: HTMLButtonElement) => button.nextElementSibling as HTMLElement;
const itemsOf = (list: HTMLElement) => [...list.querySelectorAll<HTMLButtonElement>('.pt-menu__item')];
const token = (name: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));

/** Shows the button's `value` as its words and as the list's chosen item, first filling the list with `options` when given.
    A value the list does not hold becomes its first. */
export function drawMenu(button: HTMLButtonElement, options?: MenuOptions): void {
  const list = listOf(button), label = list.getAttribute('aria-label')!;
  if (options) {
    const fresh = document.createElement('div');
    fresh.innerHTML = P.Menu({ label, options, value: button.value });
    list.replaceChildren(...fresh.lastElementChild!.children);
  }
  const items = itemsOf(list), chosen = items.find(item => item.dataset.value === button.value) ?? items[0]!;
  for (const item of items) {
    const on = item === chosen;
    if ((item.getAttribute('aria-selected') === 'true') === on) continue;
    item.setAttribute('aria-selected', String(on));
    item.innerHTML = '<span>' + item.textContent + '</span>' + (on ? P.icon('tick') : '');
  }
  const words = chosen.textContent!;
  button.value = chosen.dataset.value!;
  button.textContent = words;
  button.setAttribute('aria-label', label + ': ' + words);
}

/** Opens and closes the menus inside `root`. A click or Return, Space or an arrow key on a button opens its list on the chosen
    item; the arrow keys move, Return, Space or a click picks, and Escape, Tab or a press elsewhere closes it. A pick sets the
    button's value and sends `change` from it. */
export function listenToMenus(root: HTMLElement): void {
  let open: HTMLButtonElement | null = null;
  function place(list: HTMLElement, button: HTMLButtonElement) {
    const at = button.getBoundingClientRect(), keep = getComputedStyle(list), gap = token('--space-1');
    const edge = (margin: string) => token('--space-2') + parseFloat(margin);
    const below = innerHeight - edge(keep.scrollMarginBottom) - at.bottom - gap, above = at.top - gap - edge(keep.scrollMarginTop);
    list.style.minWidth = at.width + 'px';
    list.style.maxHeight = '';
    const under = list.offsetHeight <= below || below >= above;
    list.style.maxHeight = Math.floor(under ? below : above) + 'px';
    list.style.top = Math.round(under ? at.bottom + gap : at.top - gap - list.offsetHeight) + 'px';
    list.style.left = Math.round(Math.max(edge(keep.scrollMarginLeft), Math.min(at.left, innerWidth - list.offsetWidth - edge(keep.scrollMarginRight)))) + 'px';
  }
  function show(button: HTMLButtonElement) {
    close();
    const list = listOf(button);
    open = button;
    list.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    place(list, button);
    (itemsOf(list).find(item => item.getAttribute('aria-selected') === 'true') ?? itemsOf(list)[0])?.focus();
  }
  function close(back = false) {
    const button = open;
    if (!button) return;
    open = null;
    button.setAttribute('aria-expanded', 'false');
    listOf(button).hidden = true;
    if (back) button.focus();
  }
  function pick(item: HTMLButtonElement) {
    const button = open!;
    close(true);
    if (button.value === item.dataset.value) return;
    button.value = item.dataset.value!;
    drawMenu(button);
    button.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const buttonOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLButtonElement>('.pt-menu-button') : null);
  const itemOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLButtonElement>('.pt-menu__item') : null);
  root.addEventListener('click', e => {
    const item = itemOf(e.target), button = buttonOf(e.target);
    if (item && open) pick(item);
    else if (button && button === open) close(true);
    else if (button) show(button);
  });
  root.addEventListener('keydown', e => {
    const item = itemOf(e.target), button = buttonOf(e.target);
    if (button && !open && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      show(button);
    } else if (item && open) {
      const items = itemsOf(listOf(open)), at = items.indexOf(item);
      const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
      if (to !== undefined) { e.preventDefault(); items[Math.min(Math.max(to, 0), items.length - 1)]!.focus(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(item); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === 'Tab') close(true);
    }
  }, true);
  document.addEventListener('mousedown', e => {
    if (open && e.target instanceof Node && !listOf(open).contains(e.target) && !open.contains(e.target)) close();
  }, true);
  root.addEventListener('focusout', e => {
    const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (open && to && !listOf(open).contains(to) && to !== open) close();
  });
  addEventListener('resize', () => close());
  document.addEventListener('scroll', e => { if (open && e.target instanceof Node && e.target.contains(open)) close(); }, true);
}
