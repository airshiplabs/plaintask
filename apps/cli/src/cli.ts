// cli.ts - every `plaintask` command: reads the arguments, calls @plaintask/core, and returns what to print.
// docs/cli-principles.md holds the rules each command follows.
import { parseArgs } from 'node:util';
import {
  add, added, cleanTitle, complete, doneOf, emptyTrash, fileOf, FolderGone, isRepeatRule, LISTS, listsOf, localDate, NO_TITLE, parseAll, planForToday, readFiles,
  rename, reopen, repeatChange, repeatLabel, restore, save, TITLE, titleOf, trash,
  type Change, type Docs, type FileId, type ListId, type Storage, type Task,
} from '@plaintask/core';
import { appFolder, openInApp, rememberFolder, savedFolder, taskFolder, type Env } from './config.ts';
import { fsStorage } from './storage.ts';

/** The version in apps/cli/package.json. build.mjs writes it in when it bundles. */
declare const PLAINTASK_VERSION: string;

export interface Result { readonly code: 0 | 1 | 2; readonly out: string; readonly err: string }

export const USAGE = `plaintask: your tasks, kept as plain Markdown files in a folder you pick.

Usage:
  plaintask folder [<path>]              Set the task folder, or print the one in use
  plaintask link                         Make the desktop app and this command use one task folder
  plaintask list <list> [--json]         Print the tasks of a list
  plaintask add <title> [--to <list>]    Add a task, to the Inbox unless --to names a list
  plaintask done <text>                  Complete a task
  plaintask reopen <text>                Reopen a completed task
  plaintask rename <text> <new title>    Give a task a new title; a #tag left out of it is removed
  plaintask plan <text>                  Plan a task for today
  plaintask unplan <text>                Remove a task's plan for today
  plaintask repeat <text> <rule>         Make a task come back each time it is completed
  plaintask delete <text>                Move a task to the Trash
  plaintask restore <text>               Put a task in the Trash back in its list
  plaintask empty-trash                  Delete every task in the Trash forever

Lists: inbox, today, upcoming, anytime, trash.
Rules: daily, weekly, monthly, yearly, 2w, weekly@mon,thu, monthly@1,lastfri, yearly@may-25,
after-10d (10 days after it is completed), or never to stop.

Naming a task: <text> is any part of its title, case ignored. A task whose whole
title is <text> wins. If several tasks match, the command names them and changes nothing.

Running a command again is safe: it prints the same result and changes nothing.
Two differ: add adds another task, and done on a repeating task completes its next copy.

Options:
  --folder <path>   Use this task folder for this command
  --help            Print this text
  --version         Print the version of this command

The task folder is --folder, else $PLAINTASK_ROOT, else plaintask folder <path>, else the desktop app's

Examples:
  plaintask folder ~/Tasks
  plaintask add "Renew passport due:2027-01-15 #admin" --to today
  plaintask done tiler

Exit codes: 0 done, 1 could not do it, 2 wrong usage.
`;

const done = (line: string): Result => ({ code: 0, out: line + '\n', err: '' });
const failed = (why: string): Result => ({ code: 1, out: '', err: 'plaintask: ' + why + '\n' });
const misused = (why: string): Result => ({ code: 2, out: '', err: 'plaintask: ' + why + '\nSee every command with: plaintask --help\n' });
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isList = (name: string | undefined): name is ListId => LISTS.includes(name as ListId);
const NOT_A_LIST = (name: string) => '"' + name + '" is not a list. The lists are ' + LISTS.join(', ') + '.';
const NOT_A_RULE = (rule: string) => '"' + rule + '" is not a repeat rule. Use one such as daily, weekly, monthly, yearly, 2w, weekly@mon,thu, monthly@1,lastfri, yearly@may-25 or after-10d, or never to stop.';

/** A task a command can act on: the file it is in, and where a person sees it. */
interface Found { readonly file: FileId; readonly task: Task; readonly where: string }

/** The open tasks of every list. Trash is left out: its tasks are deleted, not open. */
function openIn(docs: Docs, today: string): Found[] {
  const found = listsOf(docs, today);
  return LISTS.filter(list => list !== 'trash').flatMap(list => found[list].map(task => ({ file: fileOf(list), task, where: TITLE[list] })));
}
const trashedIn = (docs: Docs, today: string): Found[] => listsOf(docs, today).trash.map(task => ({ file: 'trash', task, where: TITLE.trash }));
const completedIn = (docs: Docs): Found[] => doneOf(docs).map(found => ({ ...found, where: 'Completed' }));

/** The tasks `text` names: those whose whole title is the text, else those whose title contains it. Case is ignored. */
function named(tasks: readonly Found[], text: string): Found[] {
  const wanted = text.trim().toLowerCase();
  const whole = tasks.filter(found => found.task.title.toLowerCase() === wanted);
  return whole.length ? whole : tasks.filter(found => found.task.title.toLowerCase().includes(wanted));
}

function several(matches: readonly Found[], text: string): Result {
  return failed(matches.length + ' tasks match "' + text + '". Give more of the title:\n'
    + matches.map(found => '  ' + found.where + ': ' + found.task.title).join('\n'));
}

interface Action {
  /** The tasks the text names that the command would change. */
  readonly pending: readonly Found[];
  /** The tasks the text names that are already as the command would leave them. */
  readonly settled: readonly Found[];
  readonly change: (found: Found) => Change;
  readonly said: string;
  readonly noMatch: string;
}

/** Changes the one pending task. With none pending, a settled task gets the same answer and nothing is written, so
    running a command twice is the same as running it once. */
async function act(storage: Storage, text: string, action: Action): Promise<Result> {
  const { pending, settled } = action;
  if (pending.length > 1) return several(pending, text);
  if (pending[0]) {
    await save(storage, action.change(pending[0]));
    return done(action.said + pending[0].task.title);
  }
  if (new Set(settled.map(found => found.task.title)).size > 1) return several(settled, text);
  if (settled[0]) return done(action.said + settled[0].task.title);
  return failed(action.noMatch);
}

/** Makes the desktop app and the CLI use one task folder: the CLI's saved one, else the app's. */
async function link(env: Env): Promise<Result> {
  const saved = await savedFolder(env);
  if (saved !== null) {
    const folder = await rememberFolder(saved, env);
    await openInApp(folder, env);
    return done(LINKED + folder);
  }
  const fromApp = await appFolder(env);
  if (fromApp === null) return failed('no task folder is set here or in the desktop app. Set it with: plaintask folder <path>\nThen run: plaintask link');
  return done(LINKED + await rememberFolder(fromApp, env));
}
const LINKED = 'Linked. The desktop app and plaintask use: ';

const SEE_TITLES = 'See the titles with: plaintask list inbox';

function taskLine(task: Task): string {
  return '- ' + task.title + (task.when === undefined ? '' : ' when:' + task.when) + (task.due === undefined ? '' : ' due:' + task.due)
    + (task.repeat === undefined ? '' : ' repeat:' + task.repeat) + (task.deleted === undefined ? '' : ' deleted:' + task.deleted)
    + task.tags.map(tag => ' #' + tag).join('');
}
function taskData(task: Task) {
  return { title: task.title, ...(task.when !== undefined && { when: task.when }), ...(task.due !== undefined && { due: task.due }),
    ...(task.repeat !== undefined && { repeat: task.repeat }), ...(task.deleted !== undefined && { deleted: task.deleted }), tags: task.tags };
}

async function command(name: string, args: readonly string[], flags: { to?: string; json?: boolean }, storage: Storage, today: string): Promise<Result> {
  const arity: Record<string, number> = { list: 1, add: 1, done: 1, reopen: 1, rename: 2, plan: 1, unplan: 1, repeat: 2, delete: 1, restore: 1, 'empty-trash': 0 };
  if (!(name in arity)) return misused('"' + name + '" is not a command.');
  if (args.length !== arity[name] && arity[name] === 0) return misused(name + ' takes no arguments, and got ' + args.length + '.');
  if (args.length !== arity[name]) return misused(name + ' takes ' + arity[name] + (arity[name] === 1 ? ' argument' : ' arguments') + ', and got ' + args.length + '. Put a title with spaces in quotes.');
  if (flags.to !== undefined && name !== 'add') return misused('--to works only with add.');
  if (flags.json && name !== 'list') return misused('--json works only with list.');
  const first = args[0]!;

  if (name === 'empty-trash') {
    await save(storage, emptyTrash());
    return done('Trash is empty');
  }
  if (name === 'add') {
    const list = flags.to ?? 'inbox';
    if (!isList(list)) return misused(NOT_A_LIST(list));
    if (list === 'trash') return misused('a task cannot be added to trash. Add it to inbox, today, upcoming or anytime.');
    const write = add(list, first, today);
    let landed: ReturnType<typeof added> = null;
    await save(storage, docs => {
      const next = write(docs);
      landed = added(next, list, first, today);
      if (!landed) throw new Error('"' + cleanTitle(first) + '" would be saved but not read as a task. Use a title of plain words on one line.');
      return next;
    });
    return done('Added to ' + TITLE[landed!.list] + ': ' + landed!.task.title);
  }

  const texts = await readFiles(storage);
  if (texts === null) throw new FolderGone();
  const docs = parseAll(texts);

  if (name === 'list') {
    if (!isList(first)) return misused(NOT_A_LIST(first));
    const tasks = listsOf(docs, today)[first];
    if (flags.json) return done(JSON.stringify(tasks.map(taskData), null, 2));
    return { code: 0, out: tasks.map(task => taskLine(task) + '\n').join(''), err: '' };
  }

  const open = openIn(docs, today), completed = completedIn(docs), trashed = trashedIn(docs, today);
  if (name === 'delete') return act(storage, first, {
    pending: named(open, first), settled: named(trashed, first), said: 'Moved to Trash: ',
    change: found => trash(found.file, found.task, today).apply,
    noMatch: 'no open task matches "' + first + '". ' + SEE_TITLES,
  });
  if (name === 'restore') return act(storage, first, {
    pending: named(trashed, first), settled: named(open, first), said: 'Restored: ',
    change: found => restore(found.task),
    noMatch: 'no task in the Trash matches "' + first + '". See them with: plaintask list trash',
  });
  if (name === 'done') return act(storage, first, {
    pending: named(open, first), settled: named(completed, first), said: 'Completed: ',
    change: found => complete(found.file, found.task.id, today),
    noMatch: 'no open task matches "' + first + '". ' + SEE_TITLES,
  });
  if (name === 'reopen') return act(storage, first, {
    pending: named(completed, first), settled: named(open, first), said: 'Reopened: ',
    change: found => reopen(found.file, found.task.id),
    noMatch: 'no completed task matches "' + first + '". Use text from the title of a task you completed.',
  });
  if (name === 'rename') {
    const title = titleOf(args[1]!);
    if (!title) return failed(NO_TITLE);
    const renamed = await act(storage, first, {
      pending: named(open, first), settled: open.filter(found => found.task.title === title), said: 'Renamed: ',
      change: found => rename(found.file, found.task.id, args[1]!),
      noMatch: 'no open task matches "' + first + '". ' + SEE_TITLES,
    });
    return renamed.code === 0 ? done('Renamed: ' + title) : renamed;
  }
  if (name === 'repeat') {
    const rule = args[1] === 'never' ? null : args[1]!;
    if (rule !== null && !isRepeatRule(rule)) return misused(NOT_A_RULE(rule));
    const repeatsSo = (found: Found) => (found.task.repeat ?? null) === rule;
    return act(storage, first, {
      pending: named(open.filter(found => !repeatsSo(found)), first), settled: named(open.filter(repeatsSo), first),
      said: rule === null ? 'Stopped repeating: ' : 'Repeats ' + repeatLabel(rule).replace(/^[A-Z]/, c => c.toLowerCase()) + ': ',
      change: found => repeatChange(found.file, found.task, rule).apply,
      noMatch: 'no open task matches "' + first + '". ' + SEE_TITLES,
    });
  }

  const plans = open.map(found => ({ found, plan: planForToday(found.file, found.task, today) }));
  const changeOf = (found: Found) => plans.find(entry => entry.found === found)!.plan.apply;
  const plannedToday = plans.filter(entry => entry.plan.removes).map(entry => entry.found);
  if (name === 'plan') return act(storage, first, {
    pending: named(plans.filter(entry => !entry.plan.removes).map(entry => entry.found), first), settled: named(plannedToday, first), said: 'Planned for today: ',
    change: changeOf,
    noMatch: 'no open task matches "' + first + '". ' + SEE_TITLES,
  });
  return act(storage, first, {
    pending: named(plannedToday, first),
    settled: named(plans.filter(entry => !entry.plan.removes && entry.found.file === 'tasks').map(entry => entry.found), first), said: 'Plan removed: ',
    change: changeOf,
    noMatch: 'no task planned for today matches "' + first + '". See them with: plaintask list today',
  });
}

/** Runs one `plaintask` command line and resolves with its exit code and what it prints. It never rejects. */
export async function run(argv: readonly string[], env: Env, now: Date): Promise<Result> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv], allowPositionals: true, strict: true,
      options: { folder: { type: 'string' }, help: { type: 'boolean' }, version: { type: 'boolean' }, to: { type: 'string' }, json: { type: 'boolean' } },
    });
  } catch (e) { return misused(reason(e)); }
  const { values, positionals } = parsed;
  if (values.help) return { code: 0, out: USAGE, err: '' };
  if (values.version) return done(PLAINTASK_VERSION);
  const [name, ...args] = positionals;
  if (name === undefined) return { code: 2, out: '', err: USAGE };

  try {
    if (name === 'folder') {
      if (args.length > 1) return misused('folder takes one path, and got ' + args.length + '. Put a path with spaces in quotes.');
      if (args[0] !== undefined) {
        const folder = await rememberFolder(args[0], env);
        // A desktop app with no folder of its own takes this one. With no app installed there is nothing to do.
        if (await appFolder(env) === null) await openInApp(folder, env, true).catch(() => undefined);
        return done('Task folder: ' + folder);
      }
    }
    if (name === 'link') {
      if (args.length) return misused('link takes no arguments, and got ' + args.length + '.');
      if (values.folder !== undefined) return misused('--folder does not work with link, which links the folder set with: plaintask folder <path>');
      return await link(env);
    }
    const folder = await taskFolder(values.folder, env);
    if (folder === null) return failed('no task folder is set. Set it with: plaintask folder <path>\nOr choose one in the desktop app.');
    if (name === 'folder') return done(folder);
    try {
      return await command(name, args, values, fsStorage(folder), localDate(now));
    } catch (e) {
      if (e instanceof FolderGone) return failed('Your task folder cannot be found: ' + folder + '\nSet it again with: plaintask folder <path>');
      throw e;
    }
  } catch (e) { return failed(reason(e)); }
}
