// ref.ts - a new task id that is not already in the folder. folder.ts and trash.ts both mint ids.
import { tasks } from './inbox.ts';
import type { Docs, FileId } from './folder.ts';

const FILES: readonly FileId[] = ['inbox', 'tasks', 'trash'];
const REF_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Six letters or digits, not used as an id in Inbox.md, Tasks.md, Trash.md, or `also`. */
export function newRef(docs: Docs, also: Iterable<string | undefined> = []): string {
  const used = new Set<string | undefined>(FILES.flatMap(file => tasks(docs[file], file === 'trash').map(task => task.ref)));
  for (const ref of also) used.add(ref);
  for (;;) {
    const ref = Array.from({ length: 6 }, () => REF_CHARS[Math.floor(Math.random() * REF_CHARS.length)]).join('');
    if (!used.has(ref)) return ref;
  }
}
