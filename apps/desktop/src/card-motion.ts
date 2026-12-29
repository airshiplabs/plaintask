import { $ } from './app-dom.ts';

export function createCardMotion(list: HTMLElement) {
  /** Opening grows the shell out of the row (240ms, a slight settle); closing folds it back (160ms). The layout takes its
      final size in the same turn, and the inverse transform hides that jump, so height is never animated. A second open
      or close starts again from what is on screen: Escape in the middle does not leave the card half open. */
  const CARD_OPEN_MS = 240,
    CARD_CLOSE_MS = 160;
  const CARD_OPEN_EASE = 'cubic-bezier(.22, 1.08, .36, 1)'; // a slight settle; the design system's spring bounces too far
  const CARD_CLOSE_EASE = 'cubic-bezier(.2, .8, .2, 1)'; // the same curve as --ease-out
  const RISE_MS = 24;
  let motionFrame = 0,
    motionGen = 0,
    motionPending = false;
  let cardAnims: Animation[] = [];
  const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function clearMoveMarks(): void {
    for (const el of list.querySelectorAll<HTMLElement>('[data-card-move]')) {
      el.style.transform = '';
      el.style.pointerEvents = '';
      delete el.dataset.cardMove;
    }
  }
  function haltMotion(): void {
    if (motionFrame) cancelAnimationFrame(motionFrame);
    motionFrame = 0;
    motionGen += 1;
    motionPending = false;
    for (const anim of cardAnims) anim.cancel();
    cardAnims = [];
    clearMoveMarks();
  }
  /** Drops a shell that has finished shrinking. An open card's shell stays: it is the card's surface. */
  function stripClosing(): void {
    for (const task of list.querySelectorAll<HTMLElement>('.pt-task.is-card-closing')) {
      task.classList.remove('is-card-closing');
      task.style.transform = '';
      task.querySelector('.app__card-shell')?.remove();
    }
    const app = $('.app');
    app.classList.remove('is-card-closing');
    if (!document.querySelector('.pt-task.is-card')) app.classList.remove('is-card-open');
  }
  function ensureShell(task: HTMLElement): void {
    if (task.querySelector('.app__card-shell')) return;
    const shell = document.createElement('div');
    shell.className = 'app__card-shell';
    shell.setAttribute('aria-hidden', 'true');
    task.prepend(shell);
  }
  /** The title, then When, Due day and Repeat, each a step after the shell starts growing.
      Reduced motion leaves them where they are: the card appears whole. */
  function riseIn(field: HTMLElement, card: HTMLElement): void {
    if (prefersReducedMotion()) return;
    const parts: HTMLElement[] = [field];
    for (const kind of ['when', 'due', 'repeat'] as const) {
      const part =
        card.querySelector<HTMLElement>('[data-chip="' + kind + '"]') ??
        card.querySelector<HTMLElement>('[data-card-open="' + kind + '"]');
      if (part) parts.push(part);
    }
    parts.forEach((el, i) => {
      el.classList.add('app__card-rise');
      el.style.animationDelay = RISE_MS + i * RISE_MS + 'ms';
    });
  }
  /** Plays `mutate` (the card appearing or disappearing) and moves the shell and the other rows from where they were. */
  function playCardMotion(ms: number, ease: string, mutate: () => void, tasks: readonly HTMLElement[]): void {
    const app = $('.app');
    app.style.setProperty('--card-ms', ms + 'ms');
    app.style.setProperty('--card-ease', ease);
    if (prefersReducedMotion()) {
      haltMotion();
      mutate();
      stripClosing();
      return;
    }
    const rowsBefore = new Map<HTMLElement, { top: number }>();
    for (const li of list.querySelectorAll<HTMLElement>('li[data-row]'))
      rowsBefore.set(li, { top: li.getBoundingClientRect().top });
    const shellsBefore = new Map<HTMLElement, { top: number; height: number }>();
    const seen = new Set<HTMLElement>(tasks);
    for (const task of list.querySelectorAll<HTMLElement>('.pt-task.is-card, .pt-task.is-card-closing')) seen.add(task);
    for (const task of seen) {
      if (!task.isConnected) continue;
      const shell = task.querySelector<HTMLElement>('.app__card-shell');
      const rect = task.getBoundingClientRect();
      shellsBefore.set(task, { top: rect.top, height: shell ? shell.getBoundingClientRect().height : rect.height });
    }
    haltMotion();
    const gen = motionGen;
    mutate();
    const moves: { el: HTMLElement; transform: string }[] = [];
    for (const li of list.querySelectorAll<HTMLElement>('li[data-row]')) {
      const before = rowsBefore.get(li);
      if (!before) continue;
      const dy = before.top - li.getBoundingClientRect().top;
      if (Math.abs(dy) >= 0.5) moves.push({ el: li, transform: 'translateY(' + dy + 'px)' });
    }
    for (const [task, before] of shellsBefore) {
      if (!task.isConnected) continue;
      const dy = before.top - task.getBoundingClientRect().top;
      if (Math.abs(dy) >= 0.5) moves.push({ el: task, transform: 'translateY(' + dy + 'px)' });
      const shell = task.querySelector<HTMLElement>('.app__card-shell');
      if (!shell) continue;
      const height = shell.getBoundingClientRect().height;
      const scale = height > 0 ? before.height / height : 1;
      if (Number.isFinite(scale) && Math.abs(scale - 1) >= 0.012)
        moves.push({ el: shell, transform: 'scaleY(' + scale + ')' });
      else if (!task.classList.contains('is-card')) {
        shell.remove();
        task.classList.remove('is-card-closing');
      }
    }
    for (const move of moves) {
      move.el.style.transform = move.transform;
      move.el.dataset.cardMove = '';
      if (move.el.tagName === 'LI') move.el.style.pointerEvents = 'none'; // a sliding row is not where the pointer sees it
    }
    motionPending = true;
    const stillMoving = (anim: Animation) => {
      const target = anim.effect instanceof KeyframeEffect ? anim.effect.target : null;
      const state = anim.playState as string; // 'pending' until the first frame; the DOM lib here does not name it
      return target instanceof HTMLElement && target.isConnected && (state === 'running' || state === 'pending');
    };
    const clean = () => {
      if (gen !== motionGen || motionPending) return;
      if (cardAnims.some(stillMoving)) return;
      clearMoveMarks();
      stripClosing();
    };
    // The inverse transform is already on the element, so the first paint shows the row where it was. The animation
    // plays on top of that inline transform; clearing the inline style is what the finish does, once the animation
    // has arrived, so the row does not snap back to the start.
    motionFrame = requestAnimationFrame(() => {
      if (gen !== motionGen) return;
      motionFrame = 0;
      motionPending = false;
      for (const move of moves) {
        if (!move.el.isConnected || !move.el.style.transform) continue;
        const from = move.el.style.transform;
        const anim = move.el.animate([{ transform: from }, { transform: 'none' }], {
          duration: ms,
          easing: ease,
          fill: 'forwards',
        });
        anim.addEventListener('finish', () => {
          const target = anim.effect instanceof KeyframeEffect ? anim.effect.target : null;
          if (target instanceof HTMLElement) target.style.transform = '';
          anim.cancel();
          clean();
        });
        cardAnims.push(anim);
      }
      clean();
    });
    window.setTimeout(clean, ms + 100);
  }

  return { playCardMotion, CARD_OPEN_MS, CARD_OPEN_EASE, ensureShell, riseIn, CARD_CLOSE_MS, CARD_CLOSE_EASE };
}
