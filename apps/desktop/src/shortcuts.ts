export interface Shortcut {
  readonly keys: readonly string[];
  readonly does: string;
}

export interface ShortcutGroup {
  readonly title: string;
  readonly shortcuts: readonly Shortcut[];
}

export const GROUPS: readonly ShortcutGroup[] = [
  { title: 'General', shortcuts: [
    { keys: ['N'], does: 'New task' },
    { keys: ['?'], does: 'Show keyboard shortcuts' },
  ] },
  { title: 'Moving between tasks', shortcuts: [
    { keys: ['J', '↓'], does: 'Next task' },
    { keys: ['K', '↑'], does: 'Previous task' },
  ] },
  { title: 'On the focused task', shortcuts: [
    { keys: ['Space'], does: 'Complete the task' },
    { keys: ['Return'], does: 'Open the task to rename, plan or repeat it' },
    { keys: ['T'], does: 'Plan for Today, or take that plan away' },
    { keys: ['R'], does: 'Set how the task repeats' },
    { keys: ['Delete'], does: 'Move the task to Trash' },
  ] },
  { title: 'Lists', shortcuts: [
    { keys: ['⌘1'], does: 'Show Inbox' },
    { keys: ['⌘2'], does: 'Show Today' },
    { keys: ['⌘3'], does: 'Show Upcoming' },
    { keys: ['⌘4'], does: 'Show Anytime' },
    { keys: ['⌘5'], does: 'Show Trash' },
  ] },
];

const searchable = (group: ShortcutGroup, shortcut: Shortcut) => [group.title, ...shortcut.keys, shortcut.does].join(' ').toLowerCase();

export function matchShortcuts(query: string): readonly ShortcutGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return GROUPS
    .map(group => ({ title: group.title, shortcuts: group.shortcuts.filter(shortcut => { const text = searchable(group, shortcut); return words.every(word => text.includes(word)); }) }))
    .filter(group => group.shortcuts.length > 0);
}
