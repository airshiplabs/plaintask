// index.ts - what @plaintask/core gives the desktop app and the CLI.
export { cleanTitle, NO_TITLE, titleOf, type Task, type TaskId } from './inbox.ts';
export {
  dueLabel, dueSoon, isRepeatRule, localDate, ordinal, pastDayLabel, repeatChoice, repeatLabel, repeatPreview, repeatRule, shortDate, untilMidnight, whenLabel,
  type RepeatMode, type RepeatUnit,
} from './dates.ts';
export {
  add, added, complete, completion, doneOf, emptyTrash, FILE_NAME, fileOf, FOLDER_GONE, FolderGone, LISTS, listsOf, parseAll, planForToday, readFiles, rename, reopen,
  repeatChange, restore, sameTexts, save, TITLE, trash, Unreadable,
  type Change, type Completion, type Deletion, type Docs, type FileId, type ListId, type OpenList, type Plan, type Storage, type Texts,
} from './folder.ts';
