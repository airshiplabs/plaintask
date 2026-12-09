// cli.ts - every `plaintask` command: reads the arguments, calls @plaintask/core, and returns what to print.
// docs/cli-principles.md holds the rules each command follows.
import { parseArgs } from 'node:util';
import {
  ACTIONS, addTask, changeTask, conflictNotice, emptyTrashIn, FolderGone, LISTS, listTasks, localDate, NO_TITLE, taskLine, titleOf, valueOf,
  type Action, type Among, type ListId, type Match, type Storage, type Task,
} from '@plaintask/core';
import { chooseFolder, linkFolders, taskFolder, type Env } from './config.ts';
import type { Stdio } from './mcp.ts';
import { conflictCopiesIn, FileBusy, fsStorage, keepCopies, mergeCopies } from './storage.ts';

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
  plaintask when <text> <date>           Plan a task for a day, YYYY-MM-DD, or none to remove the plan
  plaintask due <text> <date>            Give a task a due date, YYYY-MM-DD, or none to remove it
  plaintask repeat <text> <rule>         Make a task come back each time it is completed
  plaintask delete <text>                Move a task to the Trash
  plaintask restore <text>               Put a task in the Trash back in its list
  plaintask claim <text>                 Claim a task, then sync and re-read before working
  plaintask release <text>               Give up a claim this command holds
  plaintask empty-trash                  Delete every task in the Trash forever
  plaintask merge [<name>]               Merge a sync conflict copy into its file
  plaintask keep [<name>]                Keep a sync conflict copy as its own file
  plaintask mcp                          Serve these commands to an agent app over MCP (stdio)

Lists: inbox, today, upcoming, anytime, trash.
Rules: daily, weekly, monthly, yearly, 2w, weekly@mon,thu, after-10d, or never. End with /until-2027-06-30 or /5x.

Naming a task: <text> is any part of its title, case ignored. A task whose whole
title is <text> wins. If several tasks match, the command names them and changes nothing.

Running a command again is safe: it prints the same result and changes nothing. Two differ: add adds another task, and done on a repeating task completes its next copy.

Options:
  --folder <path>   Use this task folder for this command
  --help            Print this text
  --version         Print the version of this command

The task folder is --folder, else $PLAINTASK_ROOT, else plaintask folder <path>, else the desktop app's

Exit codes: 0 done, 1 could not do it, 2 wrong usage.
`;

const done = (line: string): Result => ({ code: 0, out: line + '\n', err: '' });
const failed = (why: string): Result => ({ code: 1, out: '', err: 'plaintask: ' + why + '\n' });
const misused = (why: string): Result => ({ code: 2, out: '', err: 'plaintask: ' + why + '\nSee every command with: plaintask --help\n' });
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isList = (name: string | undefined): name is ListId => LISTS.includes(name as ListId);
const NOT_A_LIST = (name: string) => '"' + name + '" is not a list. The lists are ' + LISTS.join(', ') + '.';

function several(matches: readonly Match[], text: string): Result {
  return failed(matches.length + ' tasks match "' + text + '". Give more of the title:\n'
    + matches.map(match => '  ' + match.where + ': ' + match.title).join('\n'));
}

async function link(env: Env): Promise<Result> {
  const folder = await linkFolders(env);
  if (folder === null) return failed('no task folder is set here or in the desktop app. Set it with: plaintask folder <path>\nThen run: plaintask link');
  return done(LINKED + folder);
}
const LINKED = 'Linked. The desktop app and plaintask use: ';

const SEE_TITLES = 'See the titles with: plaintask list inbox';
const NO_MATCH: Readonly<Record<Among, (text: string) => string>> = {
  open: text => 'no open task matches "' + text + '". ' + SEE_TITLES,
  completed: text => 'no completed task matches "' + text + '". Use text from the title of a task you completed.',
  trash: text => 'no task in the Trash matches "' + text + '". See them with: plaintask list trash',
  planned: text => 'no task planned for today matches "' + text + '". See them with: plaintask list today',
};

function taskData(task: Task) {
  return { title: task.title, ...(task.when !== undefined && { when: task.when }), ...(task.due !== undefined && { due: task.due }),
    ...(task.repeat !== undefined && { repeat: task.repeat }), ...(task.claimed !== undefined && { claimed: task.claimed }),
    ...(task.deleted !== undefined && { deleted: task.deleted }), tags: task.tags };
}

const agentOf = (env: Env) => env.PLAINTASK_AGENT?.trim() || 'cli';
const quote = (part: string) => /\s/.test(part) ? '"' + part + '"' : part;
const again = (name: string, args: readonly string[]) => 'plaintask ' + [name, ...args].map(quote).join(' ');

const isAction = (name: string): name is Action => ACTIONS.includes(name as Action);

async function command(name: string, args: readonly string[], flags: { to?: string; json?: boolean }, storage: Storage, today: string, env: Env): Promise<Result> {
  const arity: Record<string, number> = { list: 1, add: 1, done: 1, reopen: 1, rename: 2, plan: 1, unplan: 1, when: 2, due: 2, repeat: 2, delete: 1, restore: 1, claim: 1, release: 1, 'empty-trash': 0 };
  if (!(name in arity)) return misused('"' + name + '" is not a command.');
  if (args.length !== arity[name] && arity[name] === 0) return misused(name + ' takes no arguments, and got ' + args.length + '.');
  if (args.length !== arity[name]) return misused(name + ' takes ' + arity[name] + (arity[name] === 1 ? ' argument' : ' arguments') + ', and got ' + args.length + '. Put a title with spaces in quotes.');
  if (flags.to !== undefined && name !== 'add') return misused('--to works only with add.');
  if (flags.json && name !== 'list') return misused('--json works only with list.');
  const first = args[0]!;

  if (name === 'empty-trash') return done(await emptyTrashIn(storage));
  if (name === 'add') {
    const list = flags.to ?? 'inbox';
    if (!isList(list)) return misused(NOT_A_LIST(list));
    if (list === 'trash') return misused('a task cannot be added to trash. Add it to inbox, today, upcoming or anytime.');
    return done(await addTask(storage, list, first, today));
  }
  if (name === 'list') {
    if (!isList(first)) return misused(NOT_A_LIST(first));
    const tasks = await listTasks(storage, first, today);
    if (flags.json) return done(JSON.stringify(tasks.map(taskData), null, 2));
    return { code: 0, out: tasks.map(task => taskLine(task) + '\n').join(''), err: '' };
  }
  if (!isAction(name)) return misused('"' + name + '" is not a command.');
  if (name === 'rename' && !titleOf(args[1]!)) return failed(NO_TITLE);
  let value: string | null = name === 'rename' ? args[1]! : null;
  if (name === 'when' || name === 'due' || name === 'repeat') {
    const read = valueOf(name, args[1]!);
    if ('refused' in read) return misused(read.refused);
    value = read.value;
  }
  const outcome = await changeTask(storage, name, first, today, value, { agent: agentOf(env) });
  if (outcome.kind === 'done') return done(outcome.line);
  if (outcome.kind === 'several') return several(outcome.matches, first);
  if (outcome.kind === 'held') {
    return failed(name === 'release'
      ? outcome.title + ' is claimed by ' + outcome.holder + ', so it was not released.'
      : outcome.title + ' is claimed by ' + outcome.holder + '. Try again later: plaintask claim "' + outcome.title + '"');
  }
  return failed(NO_MATCH[outcome.among](first));
}

const SEE_COPIES = 'plaintask list inbox';
const MERGE_COPIES = 'plaintask merge';

/** The one-line warning while a conflict copy is in the folder, or '' when there is none. `list` names each copy. */
async function warningLine(folder: string, nameThem: boolean): Promise<string> {
  let copies;
  try {
    copies = await conflictCopiesIn(folder);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return 'plaintask: could not look for a sync conflict copy: ' + reason + '\n';
  }
  if (!copies.length) return '';
  return 'plaintask: ' + conflictNotice(copies, { nameThem, see: SEE_COPIES, merge: MERGE_COPIES }) + '\n';
}

async function warn(folder: string, commandName: string, result: Result): Promise<Result> {
  const line = await warningLine(folder, commandName === 'list');
  return line ? { ...result, err: line + result.err } : result;
}

/** Runs one `plaintask` command line and resolves with its exit code and what it prints. It never rejects.
    `plaintask mcp` answers on `stdio` until its input closes. A conflict copy adds one warning line on stderr. */
export async function run(argv: readonly string[], env: Env, now: Date, stdio?: Stdio): Promise<Result> {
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
        const chosen = await chooseFolder(args[0], env);
        return warn(chosen, name, done('Task folder: ' + chosen));
      }
    }
    if (name === 'link') {
      if (args.length) return misused('link takes no arguments, and got ' + args.length + '.');
      if (values.folder !== undefined) return misused('--folder does not work with link, which links the folder set with: plaintask folder <path>');
      const linked = await link(env);
      if (linked.code !== 0) return linked;
      return warn(linked.out.slice(LINKED.length).trim(), name, linked);
    }
    if (name === 'mcp') {
      if (args.length) return misused('mcp takes no arguments, and got ' + args.length + '.');
      if (values.to !== undefined || values.json) return misused('mcp takes only --folder.');
      if (!stdio) return failed('mcp needs stdin and stdout.');
      const serving = await taskFolder(values.folder, env);
      if (serving) {
        const line = await warningLine(serving, false);
        if (line) stdio.err?.write(line);
      }
      await (await import('./mcp.ts')).serve(values.folder, env, stdio);
      return { code: 0, out: '', err: '' };
    }
    const folder = await taskFolder(values.folder, env);
    if (folder === null) return failed('no task folder is set. Set it with: plaintask folder <path>\nOr choose one in the desktop app.');
    if (name === 'folder') return warn(folder, name, done(folder));
    try {
      const agent = agentOf(env);
      const notice = { agent, onBusy: (holder: string) => stdio?.err?.write('tasks.md is busy (held by ' + holder + '), retrying\u2026\n') };
      if (name === 'merge' || name === 'keep') {
        if (args.length > 1) return warn(folder, name, misused(name + ' takes one name, or none to do every copy, and got ' + args.length + '. Put a name with spaces in quotes.'));
        if (values.to !== undefined || values.json) return warn(folder, name, misused((values.to !== undefined ? '--to' : '--json') + ' does not work with ' + name + '.'));
        const line = name === 'merge' ? await mergeCopies(folder, args[0], now, notice) : await keepCopies(folder, args[0], notice);
        return warn(folder, name, done(line));
      }
      const storage = fsStorage(folder, notice);
      return warn(folder, name, await command(name, args, values, storage, localDate(now), env));
    } catch (e) {
      if (e instanceof FolderGone) return warn(folder, name, failed('Your task folder cannot be found: ' + folder + '\nSet it again with: plaintask folder <path>'));
      if (e instanceof FileBusy) return warn(folder, name, failed(e.message.replace(/\.$/, ': ' + again(name, args))));
      return warn(folder, name, failed(reason(e)));
    }
  } catch (e) { return failed(reason(e)); }
}
