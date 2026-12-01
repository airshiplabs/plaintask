// The Settings window: the task folder with a button that changes it, and the folder the `plaintask` command uses
// with a button that links the command to the task folder. Like app.ts it knows nothing of Tauri: everything outside
// the page comes through the SettingsBackend it is mounted with.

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
}

const P = window.Plaintask;
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

const row = (key: string, name: string, button: string, note: string) =>
  '<section class="settings__row" data-row="' + key + '"><h2 class="settings__name">' + name + '</h2><p class="settings__value" data-value></p>' +
  '<div data-button>' + P.Button({ label: button }) + '</div>' + (note ? '<p class="settings__note">' + note + '</p>' : '') +
  '<p class="settings__status" role="status" aria-live="polite" data-status></p></section>';

export async function mount(backend: SettingsBackend, root: HTMLElement): Promise<void> {
  root.innerHTML = row('folder', 'Task folder', 'Change…', '') +
    row('cli', 'Command line', 'Link', 'Link makes the plaintask command use the task folder.');
  const part = (key: string, name: string) => root.querySelector<HTMLElement>('[data-row="' + key + '"] [data-' + name + ']')!;
  const value = (key: string, path: string | null, unset: string) => {
    const el = part(key, 'value');
    el.textContent = path ?? unset;
    el.classList.toggle('is-unset', path === null);
  };
  const say = (key: string, text: string) => { part(key, 'status').textContent = text; };

  const LINKED = 'Linked. The plaintask command uses the task folder.';

  /** Reads both folders again. Each row shows its own failure, so one unreadable file leaves the other row right.
      "Linked." goes once it is no longer so: the task folder or the command's folder has changed since. */
  const show = async () => {
    const [folder, cli] = await Promise.all([
      backend.folder().then(path => { value('folder', path, 'No folder chosen yet.'); return path; }, (e: unknown) => { say('folder', reason(e)); return null; }),
      backend.cliFolder().then(path => { value('cli', path, 'The plaintask command has no folder yet.'); return path; }, (e: unknown) => { say('cli', reason(e)); return null; }),
    ]);
    if (part('cli', 'status').textContent === LINKED && (folder === null || folder !== cli)) say('cli', '');
  };

  part('folder', 'button').querySelector('.pt-btn')!.addEventListener('click', () => {
    say('folder', '');
    backend.chooseFolder().then(show, (e: unknown) => { say('folder', reason(e)); });
  });
  part('cli', 'button').querySelector('.pt-btn')!.addEventListener('click', () => {
    say('cli', '');
    backend.linkCli().then(async () => { await show(); say('cli', LINKED); }, (e: unknown) => { say('cli', reason(e)); });
  });
  window.addEventListener('focus', () => { void show(); });   // `plaintask folder <path>` in a terminal changes the command's folder
  await backend.onFolderChanged(() => { void show(); });
  await show();
}
