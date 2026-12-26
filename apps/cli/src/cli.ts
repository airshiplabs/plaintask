// cli.ts - every `plaintask` command: reads the arguments, calls @plaintask/core, and returns what to print.
// docs/cli-principles/ holds the rules each command follows.
import { parseArgs } from 'node:util';
import {
  ACTIONS, addTask, AGENT_APP_CONFIG, changeTask, CODEX_CONFIG, conflictCopiesIn, conflictCopyWarning, emptyTrashIn, findLines, FolderGone, VIEWS, viewTasks, localDate, NO_TITLE, openProjectTasks, projectLines, projectMatch,
  taskLine, titleOf, valueOf, viewConflictCopies,
  type Action, type Among, type ConflictCopy, type ViewId, type Match, type Storage, type Task,
} from '@plaintask/core';
import { chooseFolder, linkFolders, syncStatusSaid, taskFolder, type Env } from './config.ts';
import type { Stdio } from './mcp.ts';
import { FileBusy, fsStorage, readTree } from './storage.ts';

/** The version in apps/cli/package.json. build.mjs writes it in when it bundles. */
declare const PLAINTASK_VERSION: string;

export interface Result { readonly code: 0 | 1 | 2; readonly out: string; readonly err: string }

export const USAGE = `plaintask: your tasks, kept as plain Markdown files in a folder you pick.

Usage:
  plaintask folder [<path>]                Set the task folder, or print the one in use
  plaintask link                           Make the desktop app and this command use one task folder
  plaintask view <view> [--json]           Print the tasks in a view, or in a project
  plaintask capture <title> [--to <view>]  Capture a task, to the Inbox unless --to names a view
  plaintask done <text>                    Tick a task off
  plaintask reopen <text>                  Reopen a completed task
  plaintask rename <text> <new title>      Give a task a new title; a #tag left out of it is removed
  plaintask plan <text>                    Plan a task for today
  plaintask unplan <text>                  Remove a task's plan for today
  plaintask when <text> <date>             Plan a task for a day, YYYY-MM-DD, or none to remove the plan
  plaintask due <text> <date>              Give a task a due date, YYYY-MM-DD, or none to remove it
  plaintask repeat <text> <rule>           Make a task come back each time it is completed
  plaintask delete <text>                  Move a task to the Trash
  plaintask restore <text>                 Put a task in the Trash back where it came from
  plaintask claim <text>                   Claim a task, then sync and re-read before working
  plaintask release <text>                 Give up a claim this command holds
  plaintask empty-trash                    Delete every task in the Trash forever
  plaintask projects                       Show the areas and projects, with their deadlines
  plaintask find <words>                   Find tasks by words in the task line or notes, #tags, when: and due:
  plaintask sync-status                    Print where Pro sync stands, as the app shows it
  plaintask connect [codex]                Print the MCP config that connects an agent app, or Codex

Views: inbox, today, upcoming, anytime, trash.
Rules: daily, weekly, monthly, yearly, 2w, weekly@mon,thu, monthly@1,lastfri, yearly@may-25, after-10d
(10 days after it is completed), or never to stop. End a rule with /until-2027-06-30 or /5x (5 times).

Naming a task: <text> is any part of its title, case ignored. A whole title wins; several matches change nothing.

Running a command again is safe: same result, nothing written. capture writes another task; done on a repeating task completes its next copy.

Options:
  --folder <path>   Use this task folder for this command
  --help            Print this text
  --version         Print the version of this command

The task folder is --folder, else $PLAINTASK_ROOT, else plaintask folder <path>, else the desktop app's folder.
Exit codes: 0 done, 1 could not do it, 2 wrong usage.
`;

const done = (line: string): Result => ({ code: 0, out: line + '\n', err: '' });
const failed = (why: string): Result => ({ code: 1, out: '', err: 'plaintask: ' + why + '\n' });
const misused = (why: string): Result => ({ code: 2, out: '', err: 'plaintask: ' + why + '\nSee every command with: plaintask --help\n' });
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isView = (name: string | undefined): name is ViewId => VIEWS.includes(name as ViewId);
const NOT_A_VIEW = (name: string) => '"' + name + '" is not a view. The views are ' + VIEWS.join(', ') + '.';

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

const quote = (part: string) => /\s/.test(part) ? '"' + part + '"' : part;
const NO_MATCH: Readonly<Record<Among, (text: string) => string>> = {
  open: text => 'no open task matches "' + text + '". See the titles with: plaintask find ' + quote(text),
  completed: text => 'no completed task matches "' + text + '". Use text from the title of a task you completed.',
  trash: text => 'no task in the Trash matches "' + text + '". See them with: plaintask view trash',
  planned: text => 'no task planned for today matches "' + text + '". See them with: plaintask view today',
};

function taskData(task: Task) {
  return { title: task.title, ...(task.when !== undefined && { when: task.when }), ...(task.due !== undefined && { due: task.due }),
    ...(task.repeat !== undefined && { repeat: task.repeat }), ...(task.claimed !== undefined && { claimed: task.claimed }),
    ...(task.deleted !== undefined && { deleted: task.deleted }), tags: task.tags };
}

const agentOf = (env: Env) => env.PLAINTASK_AGENT?.trim() || 'cli';
const again = (name: string, args: readonly string[]) => 'plaintask ' + [name, ...args].map(quote).join(' ');

const isAction = (name: string): name is Action => ACTIONS.includes(name as Action);

const linesOf = (lines: readonly string[]): Result => ({ code: 0, out: lines.length ? lines.join('\n') + '\n' : '', err: '' });
const tasksOut = (tasks: readonly Task[], json: boolean | undefined): Result => json
  ? done(JSON.stringify(tasks.map(taskData), null, 2))
  : { code: 0, out: tasks.map(task => taskLine(task) + '\n').join(''), err: '' };

/** The result, with each conflict copy of a list it was read from named on stderr, so stdout still holds only the result. */
const warned = (result: Result, copies: readonly ConflictCopy[]): Result =>
  ({ ...result, err: result.err + copies.map(copy => 'plaintask: ' + conflictCopyWarning(copy) + '\n').join('') });

async function treeOf(folder: string) {
  const tree = await readTree(folder);
  if (tree === null) throw new FolderGone();
  return tree;
}

function severalProjects(names: readonly string[], text: string): Result {
  return failed(names.length + ' projects match "' + text + '". Give more of the name:\n'
    + names.map(name => '  ' + name).join('\n'));
}

async function command(name: string, args: readonly string[], flags: { to?: string; json?: boolean }, storage: Storage, today: string, env: Env, folder: string): Promise<Result> {
  const arity: Record<string, number> = { view: 1, capture: 1, done: 1, reopen: 1, rename: 2, plan: 1, unplan: 1, when: 2, due: 2, repeat: 2, delete: 1, restore: 1, claim: 1, release: 1, 'empty-trash': 0, projects: 0, find: 1 };
  if (!Object.hasOwn(arity, name)) return misused('"' + name + '" is not a command.');
  if (args.length !== arity[name] && arity[name] === 0) return misused(name + ' takes no arguments, and got ' + args.length + '.');
  if (args.length !== arity[name]) return misused(name + ' takes ' + arity[name] + (arity[name] === 1 ? ' argument' : ' arguments') + ', and got ' + args.length + '. Put a title with spaces in quotes.');
  if (flags.to !== undefined && name !== 'capture') return misused('--to works only with capture.');
  if (flags.json && name !== 'view') return misused('--json works only with view.');
  const first = args[0]!;

  if (name === 'empty-trash') return done(await emptyTrashIn(storage));
  if (name === 'projects') {
    const tree = await treeOf(folder);
    return warned(linesOf(projectLines(tree)), conflictCopiesIn(tree));
  }
  if (name === 'find') {
    if (!first.trim()) return misused('find needs the words to look for.');
    const tree = await treeOf(folder);
    return warned(linesOf(findLines(tree, first, today)), conflictCopiesIn(tree));
  }
  if (name === 'capture') {
    const view = flags.to ?? 'inbox';
    if (!isView(view)) return misused(NOT_A_VIEW(view));
    if (view === 'trash') return misused('a task cannot be captured to trash. Capture it to inbox, today, upcoming or anytime.');
    return done(await addTask(storage, view, first, today));
  }
  if (name === 'view') {
    if (isView(first)) return warned(tasksOut(await viewTasks(storage, first, today), flags.json), await viewConflictCopies(storage));
    const tree = await treeOf(folder), match = projectMatch(tree, first);
    if (match.kind === 'none') return misused(NOT_A_VIEW(first));
    if (match.kind === 'several') return severalProjects(match.names, first);
    return warned(tasksOut(openProjectTasks(match.project), flags.json), conflictCopiesIn(tree).filter(copy => copy.original === match.project.path));
  }
  if (!isAction(name)) return misused('"' + name + '" is not a command.');
  if (!first.trim()) return misused(name + ' needs text from the title of the task to change.');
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
  if (outcome.kind === 'kept') return failed(outcome.path + ' is not there, so "' + outcome.title + '" stays in the Trash.');
  if (outcome.kind === 'held') {
    return failed(name === 'release'
      ? outcome.title + ' is claimed by ' + outcome.holder + ', so it was not released.'
      : outcome.title + ' is claimed by ' + outcome.holder + '. Try again later: plaintask claim "' + outcome.title + '"');
  }
  return failed(NO_MATCH[outcome.among](first));
}

/** Runs one `plaintask` command line and resolves with its exit code and what it prints. It never rejects.
    `plaintask mcp` answers on `stdio` until its input closes. */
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
  if (name === 'list') return misused('"list" is not a command. Use view.');
  if (name === 'add') return misused('"add" is not a command. Use capture.');

  try {
    if (name === 'folder') {
      if (args.length > 1) return misused('folder takes one path, and got ' + args.length + '. Put a path with spaces in quotes.');
      if (args[0] !== undefined) return done('Task folder: ' + await chooseFolder(args[0], env));
    }
    if (name === 'link') {
      if (args.length) return misused('link takes no arguments, and got ' + args.length + '.');
      if (values.folder !== undefined) return misused('--folder does not work with link, which links the folder set with: plaintask folder <path>');
      return await link(env);
    }
    if (name === 'connect') {
      if (values.folder !== undefined || values.to !== undefined || values.json) return misused('connect takes no flags.');
      if (args.length > 1 || (args.length === 1 && args[0] !== 'codex')) return misused('connect takes nothing, or codex for a Codex config.');
      return done(args[0] === 'codex' ? CODEX_CONFIG : AGENT_APP_CONFIG);
    }
    if (name === 'mcp') {
      if (args.length) return misused('mcp takes no arguments, and got ' + args.length + '.');
      if (values.to !== undefined || values.json) return misused('mcp takes only --folder.');
      if (!stdio) return failed('mcp needs stdin and stdout.');
      await (await import('./mcp.ts')).serve(values.folder, env, stdio);
      return { code: 0, out: '', err: '' };
    }
    const folder = await taskFolder(values.folder, env);
    if (name === 'sync-status') {
      if (args.length) return misused('sync-status takes no arguments, and got ' + args.length + '.');
      if (values.to !== undefined || values.json) return misused('sync-status takes only --folder.');
      return done(await syncStatusSaid(env, now, folder));
    }
    if (folder === null) return failed('no task folder is set. Set it with: plaintask folder <path>\nOr choose one in the desktop app.');
    if (name === 'folder') return done(folder);
    try {
      const agent = agentOf(env);
      const storage = fsStorage(folder, {
        agent,
        onBusy: holder => stdio?.err?.write('tasks.md is busy (held by ' + holder + '), retrying\u2026\n'),
      });
      return await command(name, args, values, storage, localDate(now), env, folder);
    } catch (e) {
      if (e instanceof FolderGone) return failed('Your task folder cannot be found: ' + folder + '\nSet it again with: plaintask folder <path>');
      if (e instanceof FileBusy) return failed(e.message.replace(/\.$/, ': ' + again(name!, args)));
      throw e;
    }
  } catch (e) { return failed(reason(e)); }
}
