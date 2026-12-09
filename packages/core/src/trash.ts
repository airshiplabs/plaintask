// trash.ts - deleting a task, putting it back, and emptying the Trash. The rules are docs/file-format.md 7.
import { fromTrash, put, setRef, take, tasks, toTrash, withoutTasks, type Place, type Task } from './inbox.ts';
import { newRef } from './ref.ts';
import { FILE_NAME, type Change, type Docs, type FileId } from './folder.ts';

type LiveFile = Exclude<FileId, 'trash'>;
const LIVE: readonly LiveFile[] = ['inbox', 'tasks'];

export interface Deletion {
  /** The task's lines move to the end of Trash.md with `from`, `deleted:<today>` and an id. */
  readonly apply: Change;
  /** The task returns to the lines it left, without `from` and `deleted`. Use it only after `apply` has run. */
  readonly undo: Change;
}

/** Deleting a task of Inbox.md or Tasks.md, as the task is now, and taking that back (docs/file-format.md 7). */
export function trash(file: FileId, task: Task, today: string): Deletion {
  let ref = task.ref, place: Place | null = null;
  const apply: Change = docs => {
    ref ??= newRef(docs);
    const taken = take(setRef(docs[file], task.id, ref), task.id);
    place = taken.place;
    return { ...docs, [file]: taken.doc, trash: put(docs.trash, toTrash(taken.lines, FILE_NAME[file], today), null) };
  };
  const undo: Change = docs => {
    const moved = tasks(docs.trash, true).find(other => other.ref === ref);
    if (!moved) throw new Error('"' + task.title + '" is no longer in ' + FILE_NAME.trash + '.');
    const taken = take(docs.trash, moved.id, true);
    return { ...docs, [file]: put(docs[file], fromTrash(taken.lines), place), trash: taken.doc };
  };
  return { apply, undo };
}

/** The file a restored task goes to: the one its `from` names, or Inbox.md when that is no list the app has. */
function homeOf(task: Task): LiveFile {
  return LIVE.find(file => FILE_NAME[file].toLowerCase() === task.from?.toLowerCase()) ?? 'inbox';
}

/** Restores a task of Trash.md: its lines move to the end of the list it was deleted from, without `from` and `deleted`. */
export function restore(task: Task): Change {
  return docs => {
    const taken = take(docs.trash, task.id, true), home = homeOf(task);
    return { ...docs, [home]: put(docs[home], fromTrash(taken.lines), null), trash: taken.doc };
  };
}

/** Empties the Trash: every task of Trash.md goes, with the lines that belong to it. Every other line of the file stays
    (docs/file-format.md 7). Nothing brings the tasks back. */
export function emptyTrash(): Change {
  return docs => ({ ...docs, trash: withoutTasks(docs.trash, true) });
}
