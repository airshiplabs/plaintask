// mcp.ts - `plaintask mcp`: the CLI's jobs as Model Context Protocol tools, for an agent app that starts this process
// and speaks JSON-RPC to it over stdin and stdout, one message per line (https://modelcontextprotocol.io/specification).
// Each tool takes input, calls @plaintask/core and says the result in the CLI's words. docs/cli-principles/ holds the rules.
import { createInterface } from 'node:readline';
import {
  ACTIONS, addTask, changeTask, cleanTitle, conflictCopiesIn, conflictCopyWarning, findLines, FolderGone, VIEWS, viewTasks, localDate, NO_TITLE, openProjectTasks, projectLines, projectMatch,
  resolveTypedWhen, SyncStatusUnreadable, taskLine, titleOf, VALUE_WORDS, valueOf, viewConflictCopies,
  type Action, type Among, type ConflictCopy, type ViewId, type OpenView, type Storage,
} from '@plaintask/core';
import { syncStatusSaid, taskFolder, type Env } from './config.ts';
import { FileBusy, fsStorage, readTree } from './storage.ts';

declare const PLAINTASK_VERSION: string;

/** Where the agent app's messages come in and the answers go out. `err` is the command's own log, never mixed into `output`. */
export interface Stdio { readonly input: NodeJS.ReadableStream; readonly output: NodeJS.WritableStream; readonly err?: NodeJS.WritableStream }

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const INSTRUCTIONS = 'Plaintask keeps a person\'s tasks in Markdown files that the Plaintask app also shows. '
  + 'Name a task by any part of its title, case ignored; a task whose whole title matches wins. '
  + 'When several match, nothing changes and the matching titles are listed: pass one back. '
  + 'Running a change again is safe.';

const OPEN_VIEWS = VIEWS.filter(view => view !== 'trash');
const PLAN_ACTIONS = ACTIONS.filter(action => action !== 'done');
const string = (description: string) => ({ type: 'string', description });
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const TOOLS = [
  {
    name: 'view',
    title: 'View tasks',
    description: 'Use to read the tasks in a view (inbox, today, upcoming, anytime, trash) or in a project. Read-only. One task per line, with its fields and tags.',
    inputSchema: {
      type: 'object',
      properties: { view: string('A view, or a project\'s name.') },
      required: ['view'], additionalProperties: false,
    },
    annotations: readOnly,
  },
  {
    name: 'capture',
    title: 'Capture a task',
    description: 'Use to capture a new task. It goes to the Inbox unless view names inbox, today, upcoming or anytime. when:today, when:tomorrow and when:monday (or when:mon) are that day and leave the title; due: takes the same words.',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, view: { type: 'string', enum: OPEN_VIEWS, default: 'inbox' } },
      required: ['title'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'plan',
    title: 'Plan a task',
    description: 'Use to change a task without ticking it off: plan, unplan, when, due, rename, repeat, delete, restore, claim or release. Tick a task off with done. Each action can be undone with another.',
    inputSchema: {
      type: 'object',
      properties: {
        task: string('Any part of the task\'s title.'),
        action: { type: 'string', enum: PLAN_ACTIONS },
        title: string('rename only: the new title. A #tag left out of it is removed.'),
        date: string('when and due only: the day, ' + VALUE_WORDS.when + '.'),
        rule: string('repeat only: daily, weekly, monthly, yearly, 2w, weekly@mon,thu, monthly@1,lastfri, yearly@may-25, after-10d, or never. A rule may end /until-2027-06-30 or /5x.'),
      },
      required: ['task', 'action'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'done',
    title: 'Tick a task off',
    description: 'Use to tick a task off. A repeating task writes its next copy. To change anything else, use plan.',
    inputSchema: { type: 'object', properties: { task: string('Any part of the task\'s title.') }, required: ['task'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'projects',
    title: 'Projects',
    description: 'Use to read the areas and projects, with their deadlines. Read-only.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnly,
  },
  {
    name: 'find',
    title: 'Find tasks',
    description: 'Use to find tasks by words in the task line or the lines under it, #tag, or when:/due: day. Read-only.',
    inputSchema: { type: 'object', properties: { words: string('The words to find. Every word must match.') }, required: ['words'], additionalProperties: false },
    annotations: readOnly,
  },
  {
    name: 'sync_status',
    title: 'Pro sync status',
    description: 'Use first to see if Pro sync is current. Read-only.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnly,
  },
];

const EMPTY: Readonly<Record<ViewId, string>> = {
  inbox: 'Inbox zero', today: 'All clear for today', upcoming: 'Nothing coming up', anytime: 'Nothing waiting', trash: 'Trash is empty',
};

const NO_MATCH: Readonly<Record<Among, (text: string) => string>> = {
  open: text => 'No open task matches "' + text + '". See the titles with find "' + text + '".',
  completed: text => 'No completed task matches "' + text + '". Use text from the title of a task that was completed.',
  trash: text => 'No task in the Trash matches "' + text + '". See them with view "trash".',
  planned: text => 'No task planned for today matches "' + text + '". See them with view "today".',
};

const NO_FOLDER = 'No task folder is set. Set one with: plaintask folder <path>, or choose one in the Plaintask app.';

interface ToolResult { readonly content: readonly { type: 'text'; text: string }[]; readonly isError?: true }
const said = (text: string): ToolResult => ({ content: [{ type: 'text', text }] });
const refused = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true });

type Args = Readonly<Record<string, unknown>>;
const field = (args: Args, key: string): string | undefined => (typeof args[key] === 'string' ? args[key] as string : undefined);
const oneOf = <T extends string>(value: string | undefined, allowed: readonly T[]): value is T => allowed.includes(value as T);
const named = (key: string, allowed: readonly string[]) => key + ' must be one of: ' + allowed.join(', ') + '.';

/** What fixes this server's folder whatever is saved: `--folder` in its config, else $PLAINTASK_ROOT, else null. */
const fixedBy = (flag: string | undefined, env: Env): string | null => (flag !== undefined ? '--folder' : env.PLAINTASK_ROOT ? '$PLAINTASK_ROOT' : null);

const agentOf = (env: Env) => env.PLAINTASK_AGENT?.trim() || 'mcp';

async function withFolder(flag: string | undefined, env: Env, job: (folder: string, storage: Storage, today: string) => Promise<ToolResult>): Promise<ToolResult> {
  const folder = await taskFolder(flag, env);
  if (folder === null) return refused(NO_FOLDER);
  try {
    return await job(folder, fsStorage(folder, { agent: agentOf(env) }), localDate(new Date()));
  } catch (e) {
    if (e instanceof FileBusy) return refused('file busy: ' + e.message);
    if (!(e instanceof FolderGone)) throw e;
    const fixed = fixedBy(flag, env);
    return refused('The task folder cannot be found: ' + folder + '. '
      + (fixed ? 'Change ' + fixed + ' in this server\'s config.' : 'Set it again with: plaintask folder <path>.'));
  }
}

/** The answer, then a warning for each conflict copy of a list it was read from. */
const saidWith = (text: string, copies: readonly ConflictCopy[]) =>
  said([text, copies.map(copy => 'Warning: ' + conflictCopyWarning(copy)).join('\n')].filter(Boolean).join('\n\n'));

async function treeIn(folder: string) {
  const tree = await readTree(folder);
  if (tree === null) throw new FolderGone();
  return tree;
}

async function changeTool(args: Args, storage: Storage, today: string, env: Env, action: Action): Promise<ToolResult> {
  const task = field(args, 'task');
  if (!task?.trim()) return refused('task must be text from the title of the task to change.');
  let value: string | null = null;
  if (action === 'rename') {
    value = field(args, 'title') ?? '';
    if (!titleOf(value)) return refused('rename needs title: ' + NO_TITLE);
  }
  if (action === 'repeat') {
    const rule = field(args, 'rule');
    if (rule === undefined) return refused('repeat needs rule, such as weekly, or never to stop.');
    const read = valueOf('repeat', rule);
    if ('refused' in read) return refused(read.refused);
    value = read.value;
  }
  if (action === 'when' || action === 'due') {
    const date = field(args, 'date');
    if (date === undefined) return refused(action + ' needs date: ' + VALUE_WORDS[action] + '.');
    const read = valueOf(action, date);
    if ('refused' in read) return refused(read.refused);
    value = read.value;
  }
  const outcome = await changeTask(storage, action, task, today, value, { agent: agentOf(env) });
  if (outcome.kind === 'done') return said(outcome.line);
  if (outcome.kind === 'held') {
    return refused(action === 'release'
      ? outcome.title + ' is claimed by ' + outcome.holder + ', so it was not released.'
      : outcome.title + ' is claimed by ' + outcome.holder + '. Try again later with plan, action "claim".');
  }
  if (outcome.kind === 'kept') return refused(outcome.path + ' is not there, so "' + outcome.title + '" stays in the Trash.');
  if (outcome.kind === 'none') return refused(NO_MATCH[outcome.among](task));
  return refused(outcome.matches.length + ' tasks match "' + task + '". Nothing changed. Pass one of these titles as task:\n'
    + outcome.matches.map(match => '  ' + match.where + ': ' + match.title).join('\n'));
}

async function callTool(name: unknown, args: Args, flag: string | undefined, env: Env): Promise<ToolResult> {
  if (name === 'view') {
    const view = field(args, 'view');
    if (oneOf<ViewId>(view, VIEWS)) {
      return withFolder(flag, env, async (_folder, storage, today) => {
        const tasks = await viewTasks(storage, view, today);
        return saidWith(tasks.length ? tasks.map(taskLine).join('\n') : EMPTY[view], await viewConflictCopies(storage));
      });
    }
    return withFolder(flag, env, async (folder) => {
      const tree = await treeIn(folder), match = projectMatch(tree, view ?? '');
      if (match.kind === 'none') return refused(named('view', VIEWS));
      if (match.kind === 'several') {
        return refused(match.projects.length + ' projects match "' + view + '". Nothing changed. Pass one of these names as view:\n'
          + match.names.map(name => '  ' + name).join('\n'));
      }
      const tasks = openProjectTasks(match.project);
      return saidWith(tasks.map(taskLine).join('\n'), conflictCopiesIn(tree).filter(copy => copy.original === match.project.path));
    });
  }
  if (name === 'capture') {
    const title = field(args, 'title'), view = field(args, 'view') ?? 'inbox';
    if (!oneOf<OpenView>(view, OPEN_VIEWS)) return refused(named('view', OPEN_VIEWS));
    if (!title || !titleOf(title)) return refused('title: ' + NO_TITLE);
    return withFolder(flag, env, async (_folder, storage, today) => {
      if (!titleOf(resolveTypedWhen(cleanTitle(title), today))) return refused('title: ' + NO_TITLE);
      return said(await addTask(storage, view, title, today));
    });
  }
  if (name === 'plan') {
    const action = field(args, 'action');
    if (action === 'done') return refused('Tick a task off with done.');
    if (!oneOf<Action>(action, PLAN_ACTIONS)) return refused(named('action', PLAN_ACTIONS));
    return withFolder(flag, env, (_folder, storage, today) => changeTool(args, storage, today, env, action));
  }
  if (name === 'done') return withFolder(flag, env, (_folder, storage, today) => changeTool({ ...args, action: 'done' }, storage, today, env, 'done'));
  if (name === 'projects') {
    return withFolder(flag, env, async folder => {
      const tree = await treeIn(folder);
      return saidWith(projectLines(tree).join('\n'), conflictCopiesIn(tree));
    });
  }
  if (name === 'find') {
    const words = field(args, 'words');
    if (!words?.trim()) return refused('words must be the text to find.');
    return withFolder(flag, env, async (folder, _storage, today) => {
      const tree = await treeIn(folder);
      return saidWith(findLines(tree, words, today).join('\n'), conflictCopiesIn(tree));
    });
  }
  if (name === 'sync_status') {
    try {
      return said(await syncStatusSaid(env, new Date(), await taskFolder(flag, env)));
    } catch (e) {
      if (e instanceof SyncStatusUnreadable) return refused(e.message);
      throw e;
    }
  }
  return refused('There is no tool "' + String(name) + '". The tools are ' + TOOLS.map(tool => tool.name).join(', ') + '.');
}

type Id = string | number;
interface Message { readonly jsonrpc?: unknown; readonly id?: Id; readonly method?: unknown; readonly params?: Readonly<Record<string, unknown>> }

const METHOD_NOT_FOUND = -32601, INVALID_PARAMS = -32602, PARSE_ERROR = -32700, INVALID_REQUEST = -32600, INTERNAL_ERROR = -32603;

/** The answer to one request, or null for a notification. A tool that fails says why in its result, never as a
    protocol error, so the agent reads the reason and can correct its call. */
async function answer(message: Message, flag: string | undefined, env: Env): Promise<unknown> {
  const { id, method, params } = message;
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  const error = (code: number, text: string) => ({ jsonrpc: '2.0', id, error: { code, message: text } });
  if (id === undefined) return null;
  if (message.jsonrpc !== '2.0' || typeof method !== 'string') return error(INVALID_REQUEST, 'Not a JSON-RPC 2.0 request.');
  if (method === 'initialize') {
    const asked = params?.protocolVersion;
    return reply({
      protocolVersion: VERSIONS.includes(asked as string) ? asked : VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'plaintask', title: 'Plaintask', version: PLAINTASK_VERSION },
      instructions: INSTRUCTIONS,
    });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: TOOLS });
  if (method === 'tools/call') {
    if (typeof params?.name !== 'string') return error(INVALID_PARAMS, 'tools/call needs params.name.');
    const args = (params.arguments ?? {}) as Args;
    try {
      return reply(await callTool(params.name, args, flag, env));
    } catch (e) {
      if (e instanceof FileBusy) return reply(refused('file busy: ' + e.message));
      return reply(refused(e instanceof Error ? e.message : String(e)));
    }
  }
  return error(METHOD_NOT_FOUND, 'Plaintask has no method "' + method + '".');
}

/** Answers requests from stdin on stdout until stdin closes. Calls run one at a time, in the order they came, so two
    changes sent at once never save over each other. Nothing but JSON-RPC is written to stdout. */
export async function serve(flag: string | undefined, env: Env, stdio: Stdio): Promise<void> {
  const { input, output } = stdio;
  const send = (message: unknown) => { output.write(JSON.stringify(message) + '\n'); };
  let queue = Promise.resolve();
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let message: Message;
    try { message = JSON.parse(line); }
    catch { send({ jsonrpc: '2.0', id: null, error: { code: PARSE_ERROR, message: 'Not JSON.' } }); continue; }
    if (message === null || typeof message !== 'object' || Array.isArray(message)) {
      send({ jsonrpc: '2.0', id: null, error: { code: INVALID_REQUEST, message: 'Send one JSON-RPC object per line.' } });
      continue;
    }
    queue = queue
      .then(() => answer(message, flag, env))
      .then(reply => { if (reply !== null) send(reply); })
      .catch(e => send({ jsonrpc: '2.0', id: message.id ?? null, error: { code: INTERNAL_ERROR, message: e instanceof Error ? e.message : String(e) } }));
  }
  await queue;
}
