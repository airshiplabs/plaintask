// index.ts - what @plaintask/core gives the desktop app, the CLI and the MCP server.
export {
  cleanTitle, metadataEditOverwrites, metadataOverwrites, NO_TITLE, resolveTypedWhen, titleOf,
  type MetadataChange, type MetadataEdit, type MetaField, type Task, type TaskId, type TaskMetadata,
} from './inbox.ts';
export {
  dueLabel, dueSoon, isDate, isRepeatRule, localDate, movedDay, ordinal, pastDayLabel, repeatChoice, repeatLabel, repeatPreview, repeatRule, shortDate, untilMidnight, whenLabel,
  type RepeatMode, type RepeatUnit,
} from './dates.ts';
export {
  add, added, complete, completion, doneOf, emptyTrash, FILE_NAME, fileOf, FOLDER_GONE, FolderGone, LISTS, listsOf, movedToast, parseAll, planForToday, readFiles, rename, reopen,
  repeatChange, restore, sameTexts, save, schedule, TITLE, trash, Unreadable,
  type Change, type Completion, type Dates, type Deletion, type Docs, type FileId, type ListId, type OpenList, type Plan, type Schedule, type Storage, type Texts,
} from './folder.ts';
export { AGENT, agentId, claimLive, earlierClaim, formatClaim, hybridClock, isClaim, LEASE_MS, parseClaim, RENEW_WITHIN_MS, winningClaim, type Claim, type HybridClock, type HybridStamp } from './claim.ts';
export { mergeTexts } from './merge.ts';
export {
  conflictArchiveName, conflictCopies, conflictNotice, conflictOf, keptLine, keptPaths, mergeConflictText, mergedLine, taskLineBytes, withKeep,
  type ConflictCopy, type SyncTool,
} from './conflicts.ts';
export { ACTIONS, addTask, changeTask, emptyTrashIn, listTasks, scheduledLine, taskLine, VALUE_WORDS, valueOf, type Action, type Among, type ClaimOptions, type ClaimSync, type Match, type Outcome } from './commands.ts';
