// mcp.ts - `plaintask mcp`: the CLI's jobs as Model Context Protocol tools, for an agent app that starts this process
// and speaks JSON-RPC to it over stdin and stdout, one message per line (https://modelcontextprotocol.io/specification).
// Each tool takes input, calls @plaintask/core and says the result in the CLI's words. docs/cli-principles.md holds the rules.
import { createInterface } from 'node:readline';
import {
  ACTIONS, addTask, changeTask, cleanTitle, conflictNotice, FolderGone, LISTS, listTasks, localDate, NO_TITLE, resolveTypedWhen, taskLine, titleOf, VALUE_WORDS, valueOf,
  type Action, type Among, type ListId, type OpenList, type Storage,
} from '@plaintask/core';
import { chooseFolder, linkFolders, taskFolder, type Env } from './config.ts';
import { conflictCopiesIn, FileBusy, fsStorage, keepCopies, mergeCopies } from './storage.ts';

declare const PLAINTASK_VERSION: string;

/** Where the agent app's messages come in and the answers go out. `err` is the command's own log, never mixed into `output`. */
export interface Stdio { readonly input: NodeJS.ReadableStream; readonly output: NodeJS.WritableStream; readonly err?: NodeJS.WritableStream }

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const INSTRUCTIONS = 'Plaintask keeps a person\'s tasks in Markdown files that the Plaintask app also shows. '
  + 'Name a task by any part of its title, case ignored; a task whose whole title matches wins. '
  + 'When several match, nothing changes and the matching titles are listed: pass one back. '
  + 'Running a change again is safe.';

const OPEN_LISTS = LISTS.filter(list => list !== 'trash');
const string = (description: string) => ({ type: 'string', description });

const TOOLS = [
  {
    name: 'list_tasks',
    title: 'List tasks',
    description: 'The tasks of a list, one per line, with fields and tags as in the file: "- Call the tiler when:2026-12-01 #home". Trash lines add deleted:<day>.',
    inputSchema: { type: 'object', properties: { list: { type: 'string', enum: LISTS } }, required: ['list'], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'add_task',
    title: 'Add a task',
    description: 'Add a task. The title may hold fields and tags: "Renew passport due:2027-01-15 #admin". when:today, when:tomorrow, when:mon and when:monday are that day and leave the title.',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, list: { type: 'string', enum: OPEN_LISTS, default: 'inbox' } },
      required: ['title'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'change_task',
    title: 'Change a task',
    description: 'Change one task: done completes it (a repeat writes the next), plan sets today, unplan clears it, when sets a day (Inbox leaves the Inbox), due sets a date, delete moves it to Trash, restore brings it back, claim takes it, release gives it back. Another action undoes it.',
    inputSchema: {
      type: 'object',
      properties: {
        task: string('Any part of the task\'s title.'),
        action: { type: 'string', enum: ACTIONS },
        title: string('rename only: the new title. A #tag left out of it is removed.'),
        date: string('when and due only: the day, ' + VALUE_WORDS.when + '.'),
        rule: string('repeat only: daily, weekly, monthly, yearly, 2w, weekly@mon,thu, monthly@1,lastfri, yearly@may-25, after-10d (10 days after completion), or never to stop. '
          + 'A rule may end: weekly/until-2027-06-30 (last day), daily/5x (5 times, this one included).'),
      },
      required: ['task', 'action'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'task_folder',
    title: 'Task folder',
    description: 'The folder that holds the task files. show prints it, set uses path from now on, link makes the Plaintask app and the plaintask command use one folder.',
    inputSchema: {
      type: 'object',
      properties: { action: { type: 'string', enum: ['show', 'set', 'link'] }, path: string('set only: an existing folder.') },
      required: ['action'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'merge_conflict',
    title: 'Merge a conflict copy',
    description: 'Merge a sync conflict copy into its file, or keep it separate.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['merge', 'keep'] },
        name: string('One copy. Omit to do every copy.'),
      },
      required: ['action'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

const EMPTY: Readonly<Record<ListId, string>> = {
  inbox: 'Inbox zero', today: 'All clear for today', upcoming: 'Nothing coming up', anytime: 'Nothing waiting', trash: 'Trash is empty',
};

const NO_MATCH: Readonly<Record<Among, (text: string) => string>> = {
  open: text => 'No open task matches "' + text + '". See the titles with list_tasks.',
  completed: text => 'No completed task matches "' + text + '". Use text from the title of a task that was completed.',
  trash: text => 'No task in the Trash matches "' + text + '". See them with list_tasks, list "trash".',
  planned: text => 'No task planned for today matches "' + text + '". See them with list_tasks, list "today".',
};

const NO_FOLDER = 'No task folder is set. Set one with task_folder, action "set", or choose one in the Plaintask app.';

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

/** The same warning the CLI prints, on the tool's text, so an agent sees the copy. `list_tasks` names each one. */
async function noted(result: ToolResult, folder: string, nameThem: boolean): Promise<ToolResult> {
  let copies;
  try {
    copies = await conflictCopiesIn(folder);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    console.error('plaintask: could not look for a sync conflict copy: ' + reason);
    return result;
  }
  if (!copies.length) return result;
  const line = conflictNotice(copies, { nameThem, see: 'list_tasks', merge: 'merge_conflict, action "merge"' });
  const text = result.content[0]?.text ?? '';
  const joined = text ? text + '\n' + line : line;
  return result.isError ? refused(joined) : said(joined);
}

async function withFolder(flag: string | undefined, env: Env, nameThem: boolean, job: (storage: Storage, today: string) => Promise<ToolResult>): Promise<ToolResult> {
  const folder = await taskFolder(flag, env);
  if (folder === null) return refused(NO_FOLDER);
  try {
    return noted(await job(fsStorage(folder, { agent: agentOf(env) }), localDate(new Date())), folder, nameThem);
  } catch (e) {
    if (e instanceof FileBusy) return refused('file busy: ' + e.message);
    if (!(e instanceof FolderGone)) throw e;
    const fixed = fixedBy(flag, env);
    return refused('The task folder cannot be found: ' + folder + '. '
      + (fixed ? 'Change ' + fixed + ' in this server\'s config.' : 'Set it again with task_folder, action "set".'));
  }
}

async function folderTool(args: Args, flag: string | undefined, env: Env): Promise<ToolResult> {
  const action = field(args, 'action'), path = field(args, 'path'), fixed = fixedBy(flag, env);
  if (action === 'set' && !path) return refused('set needs path: the task folder to use.');
  if ((action === 'set' || action === 'link') && fixed) {
    return refused('This server was started with ' + fixed + ', so it uses that folder whatever is saved, and cannot ' + action
      + ' one. Change ' + fixed + ' in its config, or use the plaintask command.');
  }
  if (action === 'set') {
    const chosen = await chooseFolder(path!, env);
    return noted(said('Task folder: ' + chosen), chosen, false);
  }
  if (action === 'link') {
    const folder = await linkFolders(env).catch(() => { throw new Error('The Plaintask app could not be opened. Install it, then call task_folder, action "link".'); });
    return folder === null ? refused(NO_FOLDER) : noted(said('Linked. The desktop app and plaintask use: ' + folder), folder, false);
  }
  if (action !== 'show') return refused(named('action', ['show', 'set', 'link']));
  const folder = await taskFolder(flag, env);
  return folder === null ? refused(NO_FOLDER) : noted(said(folder), folder, false);
}

async function changeTool(args: Args, storage: Storage, today: string, env: Env): Promise<ToolResult> {
  const task = field(args, 'task'), action = field(args, 'action');
  if (!task?.trim()) return refused('task must be text from the title of the task to change.');
  if (!oneOf<Action>(action, ACTIONS)) return refused(named('action', ACTIONS));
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
      : outcome.title + ' is claimed by ' + outcome.holder + '. Try again later with change_task, action "claim".');
  }
  if (outcome.kind === 'none') return refused(NO_MATCH[outcome.among](task));
  return refused(outcome.matches.length + ' tasks match "' + task + '". Nothing changed. Pass one of these titles as task:\n'
    + outcome.matches.map(match => '  ' + match.where + ': ' + match.title).join('\n'));
}

async function mergeTool(args: Args, flag: string | undefined, env: Env): Promise<ToolResult> {
  const action = field(args, 'action'), copy = field(args, 'name');
  if (action !== 'merge' && action !== 'keep') return refused(named('action', ['merge', 'keep']));
  const folder = await taskFolder(flag, env);
  if (folder === null) return refused(NO_FOLDER);
  try {
    const line = action === 'merge'
      ? await mergeCopies(folder, copy, new Date(), { agent: agentOf(env) })
      : await keepCopies(folder, copy, { agent: agentOf(env) });
    return noted(said(line), folder, false);
  } catch (e) {
    if (e instanceof FileBusy) return refused('file busy: ' + e.message);
    if (e instanceof FolderGone) {
      const fixed = fixedBy(flag, env);
      return refused('The task folder cannot be found: ' + folder + '. '
        + (fixed ? 'Change ' + fixed + ' in this server\'s config.' : 'Set it again with task_folder, action "set".'));
    }
    return refused(e instanceof Error ? e.message : String(e));
  }
}

async function callTool(name: unknown, args: Args, flag: string | undefined, env: Env): Promise<ToolResult> {
  if (name === 'task_folder') return folderTool(args, flag, env);
  if (name === 'merge_conflict') return mergeTool(args, flag, env);
  if (name === 'list_tasks') {
    const list = field(args, 'list');
    if (!oneOf<ListId>(list, LISTS)) return refused(named('list', LISTS));
    return withFolder(flag, env, true, async (storage, today) => {
      const tasks = await listTasks(storage, list, today);
      return said(tasks.length ? tasks.map(taskLine).join('\n') : EMPTY[list]);
    });
  }
  if (name === 'add_task') {
    const title = field(args, 'title'), list = field(args, 'list') ?? 'inbox';
    if (!oneOf<OpenList>(list, OPEN_LISTS)) return refused(named('list', OPEN_LISTS));
    if (!title || !titleOf(title)) return refused('title: ' + NO_TITLE);
    return withFolder(flag, env, false, async (storage, today) => {
      if (!titleOf(resolveTypedWhen(cleanTitle(title), today))) return refused('title: ' + NO_TITLE);
      return said(await addTask(storage, list, title, today));
    });
  }
  if (name === 'change_task') return withFolder(flag, env, false, (storage, today) => changeTool(args, storage, today, env));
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
