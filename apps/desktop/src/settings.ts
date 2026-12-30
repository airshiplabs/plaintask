import { AGENT_APP_CONFIG, CODEX_CONFIG, INSTALL_COMMAND } from '@plaintask/core';
import { syncSettings, type SettingsSync } from './sync-settings.ts';

export interface SettingsBackend {
  /** The app's task folder, or null when the person has not chosen one. */
  folder(): Promise<string | null>;
  /** The `plaintask` command's saved folder, or null when it has none. */
  cliFolder(): Promise<string | null>;
  /** Asks the person for a folder, which becomes the task folder. Null when they cancel. */
  chooseFolder(): Promise<string | null>;
  /** Makes the task folder the `plaintask` command's saved folder too, and resolves with the folder's path. */
  linkCli(): Promise<string>;
  /** Starts listening for a task folder changed from outside this window, such as a folder opened with the app. */
  onFolderChanged(listener: () => void): Promise<void>;
  /** Puts `text` on the clipboard. Rejects when the system refuses. */
  copy(text: string): Promise<void>;
  setTitle?(title: string): Promise<void>;
  readonly sync: SettingsSync;
}

const P = window.Plaintask;
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

const JSON_WHERE =
  "Put this in your agent app's MCP config file, such as <code>.mcp.json</code> in your project for Claude Code or <code>~/.cursor/mcp.json</code> for Cursor.";
const CODEX_WHERE = 'Put this in <code>~/.codex/config.toml</code>.';
const COPY_FAILED = 'Could not copy. Select the text and press ⌘C.';

function agents(root: HTMLElement, backend: SettingsBackend) {
  const part = (name: string) => root.querySelector<HTMLElement>('[data-' + name + ']')!;
  let version = 0;
  const clear = () => {
    version++;
    part('install-status').textContent = '';
    part('config-status').textContent = '';
  };
  const show = () => {
    clear();
    const codex = root.querySelector<HTMLInputElement>('input[value=toml]')!.checked;
    part('where').innerHTML = codex ? CODEX_WHERE : JSON_WHERE;
    part('config').textContent = codex ? CODEX_CONFIG : AGENT_APP_CONFIG;
  };
  part('install').textContent = INSTALL_COMMAND;
  root.addEventListener('change', show);
  show();
  function copy(name: string, label: string, success: string) {
    const holder = part('copy-' + name);
    const status = part(name + '-status');
    holder.innerHTML = P.Button({ label });
    let request = 0;
    holder.querySelector('button')!.onclick = async () => {
      const active = version;
      const id = ++request;
      status.textContent = '';
      const result = await backend.copy(part(name).textContent!).then(
        () => success,
        () => COPY_FAILED,
      );
      if (active === version && id === request) status.textContent = result;
    };
  }
  copy('install', 'Copy command', 'Command copied.');
  copy('config', 'Copy configuration', 'Configuration copied.');
  return clear;
}

export async function mount(backend: SettingsBackend, root: HTMLElement): Promise<void> {
  const general = root.querySelector<HTMLElement>('#general')!;
  const clearCopies = agents(root.querySelector<HTMLElement>('#agents')!, backend);
  function row(key: string, label: string, action: string) {
    const section = document.createElement('section');
    section.dataset.row = key;
    section.innerHTML =
      '<h2>' + label + '</h2><p data-value></p>' + P.Button({ label: action }) + '<p role="status" data-status></p>';
    general.append(section);
    return {
      value: section.querySelector('p')!,
      button: section.querySelector('button')!,
      status: section.querySelector<HTMLElement>('[data-status]')!,
    };
  }
  const folder = row('folder', 'Task folder', 'Change…');
  const cli = row('cli', 'Command line', 'Link');
  const note = document.createElement('p');
  note.textContent = 'Link makes the plaintask command use the task folder.';
  cli.status.before(note);
  let path: string | null = null;
  let reading = 0;
  let linking = false;
  cli.button.disabled = true;
  const sync = syncSettings(root.querySelector<HTMLElement>('#sync')!, {
    ...backend.sync,
    hasFolder: () => path,
    onChooseFolder: choose,
    thisDevice: 'this Mac',
    currentLabel: 'This Mac',
  });
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  let current = 0;
  let titles = Promise.resolve();
  function select(index: number) {
    const selected = tabs[index]!;
    selected.focus();
    if (index === current) return;
    if (current === 1) sync.exit();
    if (current === 2) clearCopies();
    current = index;
    tabs.forEach((tab, i) => {
      tab.tabIndex = i === index ? 0 : -1;
      tab.setAttribute('aria-selected', String(index === i));
      root.querySelector<HTMLElement>('#' + tab.getAttribute('aria-controls'))!.hidden = i !== index;
    });
    const title = selected.textContent!.trim();
    document.title = title;
    titles = titles
      .then(() => backend.setTitle?.(title))
      .catch(() => {
        console.warn('Could not set the Settings window title.');
      });
    if (index === 1) void sync.enter();
  }
  tabs.forEach((tab, i) => {
    tab.onclick = () => select(i);
    tab.onkeydown = (event) => {
      const keys: Record<string, number> = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 };
      const index = keys[event.key];
      if (index === undefined) return;
      event.preventDefault();
      select(index);
    };
  });
  window.addEventListener('keydown', (event) => {
    if (event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey && /^[123]$/.test(event.key)) {
      event.preventDefault();
      select(Number(event.key) - 1);
    } else if (current === 1 && event.key === 'Escape') sync.escape();
  });

  function resetFolder() {
    if (current === 1) sync.exit();
    path = null;
    cli.button.disabled = true;
  }
  async function refresh(changed = false) {
    const id = ++reading;
    if (changed) resetFolder();
    const [task, command] = await Promise.allSettled([backend.folder(), backend.cliFolder()]);
    if (id !== reading) return;
    const next = task.status === 'fulfilled' ? task.value : null;
    const reset = changed || next !== path;
    if (reset && !changed) resetFolder();
    path = next;
    const linked = path !== null && command.status === 'fulfilled' && command.value === path;
    folder.value.textContent = path ?? 'No folder chosen yet.';
    folder.status.textContent = task.status === 'rejected' ? reason(task.reason) : '';
    cli.value.textContent =
      command.status === 'fulfilled' ? (command.value ?? 'The plaintask command has no folder yet.') : '';
    cli.status.textContent =
      command.status === 'rejected'
        ? reason(command.reason)
        : linked
          ? 'Linked. The plaintask command uses the task folder.'
          : '';
    note.hidden = linked;
    cli.button.disabled = !path || linking;
    if (reset && current === 1) void sync.enter(changed);
  }
  async function choose() {
    const picked = await backend.chooseFolder();
    if (picked !== null) await refresh(true);
  }
  folder.button.onclick = () => {
    void choose().catch((error: unknown) => {
      folder.status.textContent = reason(error);
    });
  };
  cli.button.onclick = async () => {
    linking = cli.button.disabled = true;
    const before = path;
    try {
      await backend.linkCli();
      await refresh();
    } catch (error) {
      if (before === path) cli.status.textContent = reason(error);
    } finally {
      linking = false;
      cli.button.disabled = !path;
    }
  };
  await backend.onFolderChanged(() => {
    void refresh(true);
  });
  window.addEventListener('focus', () => {
    void refresh();
  });
  await refresh();
  if ((await sync.initialize()) && current === 0) select(1);
}
