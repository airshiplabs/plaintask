import { accept, suggestions, typedTokens, type Suggestions } from '@plaintask/core';

/** What a rich input reads as the person types: today's date, for day words, and the folder's tags, without `#`. */
export interface RichSource {
  today(): string;
  tags(): readonly string[];
}

export interface RichInput {
  /** The box that holds the field, its marks and its suggestions. Put it on the page, or take it away, in place of the field. */
  readonly box: HTMLElement;
  /** Draws the marks again, after the field's value is set from code. */
  refresh(): void;
  /** Takes the box, with the field, off the page, and stops listening to the page. */
  remove(): void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
let made = 0;

/** Marks each field and tag typed into `input` behind its text, and offers field names, days, repeat rules and tags under it.
    ArrowDown and ArrowUp move through the suggestions, Tab or Return takes the one chosen (Tab the first when none is),
    and Escape closes them. A Return with no suggestion chosen, and every other key, does what it did before. */
export function attachRich(input: HTMLInputElement, source: RichSource): RichInput {
  const box = document.createElement('span');
  box.className = 'pt-rich';
  const marks = document.createElement('span');
  marks.className = 'pt-rich__marks';
  marks.setAttribute('aria-hidden', 'true');
  const line = document.createElement('span');
  line.className = 'pt-rich__line';
  marks.append(line);
  const offers = document.createElement('ul');
  offers.className = 'pt-rich__offers';
  offers.id = (input.id || 'rich-' + ++made) + '-offers';
  offers.setAttribute('role', 'listbox');
  offers.setAttribute('aria-label', 'Suggestions');
  offers.hidden = true;
  input.before(box);
  box.append(marks, input, offers);
  input.classList.add('pt-rich__input');
  input.spellcheck = false;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', offers.id);
  input.setAttribute('aria-expanded', 'false');

  let shown: Suggestions | null = null;
  let chosen = -1;

  const matchLook = () => {
    const style = getComputedStyle(input);
    marks.style.font = style.font;
    marks.style.letterSpacing = style.letterSpacing;
    marks.style.paddingLeft = `calc(${style.paddingLeft} + ${style.borderLeftWidth})`;
    marks.style.paddingRight = `calc(${style.paddingRight} + ${style.borderRightWidth})`;
  };
  const drawMarks = () => {
    const text = input.value;
    let html = '', at = 0;
    for (const token of typedTokens(text, source.today())) {
      if (token.kind === 'word') continue;
      html += esc(text.slice(at, token.start)) +
        '<span class="pt-rich__mark' + (token.kind === 'invalid' ? ' pt-rich__mark--invalid' : '') + '">' + esc(text.slice(token.start, token.end)) + '</span>';
      at = token.end;
    }
    line.innerHTML = html + esc(text.slice(at));
    line.scrollLeft = input.scrollLeft;
  };
  const choose = (at: number) => {
    chosen = at;
    const items = offers.querySelectorAll<HTMLElement>('[role="option"]');
    items.forEach((item, i) => item.setAttribute('aria-selected', String(i === at)));
    const active = items[at];
    if (active) { input.setAttribute('aria-activedescendant', active.id); active.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };
  const close = () => {
    shown = null;
    offers.hidden = true;
    offers.innerHTML = '';
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const offer = () => {
    const caret = input.selectionStart ?? input.value.length;
    if (document.activeElement !== input || caret !== input.selectionEnd) { close(); return; }
    const next = suggestions(input.value, caret, source.today(), source.tags());
    if (!next.items.length) { close(); return; }
    const same = shown && shown.start === next.start && shown.items.length === next.items.length && shown.items.every((item, i) => item.insert === next.items[i]!.insert);
    shown = next;
    if (same) return;
    offers.innerHTML = next.items.map((item, i) =>
      '<li class="pt-rich__offer" role="option" id="' + offers.id + '-' + i + '" aria-selected="false" data-offer="' + i + '"><span>' + esc(item.label) + '</span>' +
      (item.note ? '<small>' + esc(item.note) + '</small>' : '') + '</li>').join('');
    offers.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    choose(-1);
  };
  const take = (at: number) => {
    const item = shown?.items[at];
    if (!shown || !item) return;
    const next = accept(input.value, shown, item);
    input.value = next.text;
    input.setSelectionRange(next.caret, next.caret);
    close();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const refresh = () => { drawMarks(); offer(); };

  input.addEventListener('input', refresh);
  input.addEventListener('focus', () => { matchLook(); refresh(); });
  input.addEventListener('blur', close);
  input.addEventListener('scroll', drawMarks);
  const listening = new AbortController();
  document.addEventListener('selectionchange', () => { if (document.activeElement === input) { drawMarks(); offer(); } }, { signal: listening.signal });
  input.addEventListener('keydown', e => {
    if (!shown || e.isComposing) return;
    const count = shown.items.length;
    const consume = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 'ArrowDown') { consume(); choose((chosen + 1) % count); }
    else if (e.key === 'ArrowUp') { consume(); choose(chosen <= 0 ? count - 1 : chosen - 1); }
    else if (e.key === 'Escape') { consume(); close(); }
    else if (e.key === 'Tab' && !e.shiftKey) { consume(); take(Math.max(chosen, 0)); }
    else if (e.key === 'Enter' && chosen >= 0) { consume(); take(chosen); }
  });
  offers.addEventListener('pointerdown', e => {
    e.preventDefault();
    const item = (e.target as Element).closest<HTMLElement>('[data-offer]');
    if (item) take(Number(item.dataset.offer));
  });
  matchLook();
  drawMarks();
  return { box, refresh, remove: () => { listening.abort(); box.remove(); } };
}
