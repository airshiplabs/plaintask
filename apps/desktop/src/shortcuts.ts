export interface Shortcut {
  readonly keys: readonly string[];
  readonly does: string;
  /** The control that does the same with a pointer, as a selector the app test finds in a list or an open task card, so
      nothing is keyboard-only. null only for a key that moves the keyboard itself (KEYBOARD_ONLY in tests/desktop-app.test.mjs). */
  readonly click: string | null;
  /** The word in `does` that the key's letter stands for. The shortcuts list underlines its first letter. */
  readonly hint?: string;
}

export interface ShortcutGroup {
  readonly title: string;
  readonly shortcuts: readonly Shortcut[];
}

export const GROUPS: readonly ShortcutGroup[] = [
  { title: 'General', shortcuts: [
    { keys: ['N'], does: 'New task', hint: 'New', click: '[data-head] .pt-btn' },
    { keys: ['?'], does: 'Show keyboard shortcuts', click: null },
  ] },
  { title: 'Moving between tasks', shortcuts: [
    { keys: ['J', '↓'], does: 'Next task', click: null },
    { keys: ['K', '↑'], does: 'Previous task', click: null },
  ] },
  { title: 'On the focused task', shortcuts: [
    { keys: ['Space'], does: 'Complete the task', click: '[data-list] .pt-check' },
    { keys: ['Return'], does: 'Open the task to rename, plan or repeat it', click: '[data-list] .pt-task__title' },
    { keys: ['T'], does: 'Plan for Today, or take that plan away', hint: 'Today', click: '.app__card [data-card-open="when"]' },
    { keys: ['P'], does: 'Plan the task for a day (When)', hint: 'Plan', click: '.app__card [data-card-open="when"]' },
    { keys: ['D'], does: 'Pick the day the task is due', hint: 'due', click: '.app__card [data-card-open="due"]' },
    { keys: ['R'], does: 'Set how the task repeats', hint: 'repeats', click: '.app__card [data-card-open="repeat"]' },
    { keys: ['Delete'], does: 'Move the task to Trash', click: '.app__card [data-card-trash]' },
  ] },
  { title: 'Lists', shortcuts: [
    { keys: ['⌘1'], does: 'Show Inbox', click: '[data-view="inbox"]' },
    { keys: ['⌘2'], does: 'Show Today', click: '[data-view="today"]' },
    { keys: ['⌘3'], does: 'Show Upcoming', click: '[data-view="upcoming"]' },
    { keys: ['⌘4'], does: 'Show Anytime', click: '[data-view="anytime"]' },
    { keys: ['⌘5'], does: 'Show Trash', click: '[data-view="trash"]' },
  ] },
];

const searchable = (group: ShortcutGroup, shortcut: Shortcut) => [group.title, ...shortcut.keys, shortcut.does].join(' ').toLowerCase();

export function matchShortcuts(query: string): readonly ShortcutGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return GROUPS
    .map(group => ({ title: group.title, shortcuts: group.shortcuts.filter(shortcut => { const text = searchable(group, shortcut); return words.every(word => text.includes(word)); }) }))
    .filter(group => group.shortcuts.length > 0);
}
