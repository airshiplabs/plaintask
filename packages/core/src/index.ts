// index.ts - what @plaintask/core gives the desktop app and the CLI.
export { cleanTitle, NO_TITLE, titleOf, type Task, type TaskId } from './inbox.ts';
export { dueLabel, dueSoon, localDate, shortDate, untilMidnight, whenLabel } from './dates.ts';
export {
  add, added, complete, doneOf, FILE_NAME, fileOf, FOLDER_GONE, FolderGone, LISTS, listsOf, parseAll, planForToday, readFiles, rename, reopen,
  sameTexts, save, TITLE, Unreadable,
  type Change, type Docs, type FileId, type ListId, type Plan, type Storage, type Texts,
} from './folder.ts';
