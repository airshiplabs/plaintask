// The Settings window: the task folder with a button that changes it, the folder the `plaintask` command uses
// with a button that links the command to the task folder, the config that connects an agent app, and Pro sync with its
// sign-in. Like app.ts it knows nothing of Tauri: everything outside the page comes through the SettingsBackend it is mounted with.
import {
  AGENT_APP_CONFIG, CODEX_CONFIG, deviceRecord, deviceRecordText, INSTALL_COMMAND, newAccountKey, openAccountKey, openDeviceName, parseSyncStatus, recoveryWords, sealAccountKey, syncKeys, SyncRefused,
  syncStatusLine, type DeviceInfo, type SyncCrypto, type SyncDevice, type SyncServer, type SyncStatus, type SyncStore,
} from '@plaintask/core';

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
  readonly sync: SettingsSync;
}

/** What the Pro sync row needs: this Mac's records, the server, WebCrypto, and a way to tell the main window. */
export interface SettingsSync {
  readonly store: SyncStore;
  readonly server: SyncServer;
  readonly crypto: SyncCrypto;
  /** Tells the main window that this Mac signed in to Pro sync or out of it, so it starts or stops syncing. */
  announceAccount(): Promise<void>;
  /** Signs this Mac out: no write from the sync round now running lands, both records go, and the status says off. */
  signOut(): Promise<void>;
  /** The status file's text, or null when there is none. */
  status(): Promise<string | null>;
  /** Starts listening for each status the main window publishes. */
  onStatus(listener: (status: SyncStatus) => void): Promise<void>;
}

const P = window.Plaintask;
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

const BAD_EMAIL = 'This is not an email address. Enter the email you used to buy Plaintask Pro.';
const BAD_CODE = 'A sign-in code has 6 digits. Check the code in the email.';
const minutes = (seconds: number) => { const n = Math.max(1, Math.ceil(seconds / 60)); return n + (n === 1 ? ' minute' : ' minutes'); };

/** A sign-in refusal in plain words: what happened, and what to do next. */
function refusalWords(error: unknown): string {
  if (!(error instanceof SyncRefused)) return reason(error);
  switch (error.code) {
    case 'bad_email': return BAD_EMAIL;
    case 'no_customer': return 'No Plaintask Pro subscription uses this email. Use the email you paid with. If you paid in the last few minutes, try again in a minute.';
    case 'too_many': return 'Too many sign-in tries. Try again in ' + minutes(error.retryAfter ?? 3600) + '.';
    case 'email_failed': return 'The sign-in code email did not send. Try again in a few minutes.';
    case 'stripe_unavailable': return 'Pro sync cannot check your subscription right now. Try again in a few minutes.';
    case 'wrong_code': return error.left ? 'This code is wrong. ' + error.left + (error.left === 1 ? ' try' : ' tries') + ' left.' : 'This code is wrong, and it no longer works. Ask for a new code.';
    case 'code_expired': return 'This code has expired. Ask for a new code.';
    case 'try_again': return 'Pro sync could not finish signing in. Ask for a new code.';
    default: return error.message;
  }
}

/** True when the code can no longer work, so the person asks for a new one. */
const needsNewCode = (error: unknown) => error instanceof SyncRefused
  && (error.code === 'code_expired' || error.code === 'try_again' || (error.code === 'wrong_code' && !error.left));

const row = (key: string, name: string, button: string, note: string) =>
  '<section class="settings__row" data-row="' + key + '"><h2 class="settings__name">' + name + '</h2><p class="settings__value" data-value></p>' +
  '<div data-button>' + P.Button({ label: button }) + '</div>' + (note ? '<p class="settings__note">' + note + '</p>' : '') +
  '<p class="settings__status" role="status" aria-live="polite" data-status></p></section>';

const JSON_WHERE = 'Put this in your agent app\'s MCP config file, such as <code>.mcp.json</code> in your project for Claude Code or <code>~/.cursor/mcp.json</code> for Cursor.';
const CODEX_WHERE = 'Put this in <code>~/.codex/config.toml</code>.';
const COPY_FAILED = 'Could not copy. Select the text and press ⌘C.';

const AGENT_ROW =
  '<section class="settings__row" data-row="agent"><h2 class="settings__name">Connect an agent</h2><ol class="settings__guide">' +
  '<li><p>Install the command in a terminal. It needs Node.js 22 or later.</p><div class="settings__copy"><pre class="settings__code" data-install></pre>' +
  '<div data-copy-install>' + P.Button({ label: 'Copy command' }) + '</div></div></li>' +
  '<li><p data-where></p><div class="settings__copy"><pre class="settings__code" data-config></pre>' +
  '<div class="settings__choices"><div data-copy-config>' + P.Button({ label: 'Copy configuration' }) + '</div><div data-switch></div></div></div></li>' +
  '<li><p>Restart your agent app.</p></li></ol>' +
  '<p class="settings__status" role="status" aria-live="polite" data-status></p></section>';

const STARTING = 'Syncing…';
const STAYS_LISTED = 'This Mac stays in the Mac list until another Mac signs it out.';
const NO_NAME = 'A Mac with no name yet';
const RECOVERY_WARNING = 'Write these 24 words down and keep them safe. You need them to set up Pro sync on another Mac. ' +
  'If you lose these words and every Mac signed in to Pro sync, nobody can open the copies on our server, not even us. The tasks on your Macs stay.';

const field = (id: string, label: string, control: string) => '<label class="pt-field" for="' + id + '"><span>' + label + '</span>' + control + '</label>';
const stepForm = (fields: string, button: string, note = '') =>
  '<form class="settings__step" novalidate>' + (note ? '<p class="settings__note">' + note + '</p>' : '') + fields +
  '<div class="settings__actions">' + P.Button({ label: button, type: 'submit' }) + '</div></form>';
const escape = (s: string) => s.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

export async function mount(backend: SettingsBackend, root: HTMLElement): Promise<void> {
  root.innerHTML = row('folder', 'Task folder', 'Change…', '') +
    row('cli', 'Command line', 'Link', 'Link makes the plaintask command use the task folder.') +
    AGENT_ROW +
    row('sync', 'Pro sync', 'Sign in…', '');
  root.querySelector('[data-row="sync"] [data-status]')!.insertAdjacentHTML('beforebegin', '<div class="settings__steps" data-step></div>');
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
    taskFolder = folder;
  };

  part('folder', 'button').querySelector('.pt-btn')!.addEventListener('click', () => {
    say('folder', '');
    backend.chooseFolder().then(show, (e: unknown) => { say('folder', reason(e)); });
  });
  part('cli', 'button').querySelector('.pt-btn')!.addEventListener('click', () => {
    say('cli', '');
    backend.linkCli().then(async () => { await show(); say('cli', LINKED); }, (e: unknown) => { say('cli', reason(e)); });
  });

  let codex = false;
  const agentConfig = () => (codex ? CODEX_CONFIG : AGENT_APP_CONFIG);
  const copyOnClick = (name: string, text: () => string) => {
    part('agent', name).querySelector('.pt-btn')!.addEventListener('click', () => {
      say('agent', '');
      backend.copy(text()).then(() => { say('agent', 'Copied.'); }, () => { say('agent', COPY_FAILED); });
    });
  };
  const switchButton = part('agent', 'switch');
  switchButton.innerHTML = P.Button({ label: '', variant: 'ghost' });
  const showConfig = () => {
    part('agent', 'where').innerHTML = codex ? CODEX_WHERE : JSON_WHERE;
    part('agent', 'config').textContent = agentConfig();
    switchButton.querySelector('.pt-btn')!.textContent = codex ? 'I\'m using another app' : 'I\'m using Codex';
  };
  part('agent', 'install').textContent = INSTALL_COMMAND;
  showConfig();
  switchButton.addEventListener('click', () => { codex = !codex; say('agent', ''); showConfig(); });
  copyOnClick('copy-install', () => INSTALL_COMMAND);
  copyOnClick('copy-config', agentConfig);

  const { sync } = backend;
  const step = part('sync', 'step');
  const syncButton = part('sync', 'button');
  let taskFolder: string | null = null;
  const showStep = (html: string) => { step.innerHTML = html; step.querySelector<HTMLElement>('input, textarea')?.focus(); };
  const onSubmit = (submit: (form: HTMLFormElement) => Promise<void>) => {
    const form = step.querySelector('form')!;
    form.addEventListener('submit', e => {
      e.preventDefault();
      say('sync', '');
      submit(form).catch((error: unknown) => { say('sync', refusalWords(error)); });
    });
  };
  const inputOf = (form: HTMLFormElement, selector: string) => form.querySelector<HTMLInputElement & HTMLTextAreaElement>(selector)!.value.trim();

  let line = STARTING;
  let signedInShown = false;

  const signOutThisMac = async (device: SyncDevice) => {
    let kept = false;
    try {
      await sync.server.signOutDevice(device.token, device.device);
    } catch (error) {
      kept = !(error instanceof SyncRefused && (error.code === 'signed_out' || error.status === 404));
    }
    await sync.signOut();
    await sync.announceAccount();
    showOff();
    if (kept) say('sync', STAYS_LISTED);
  };

  const showMacs = async (device: SyncDevice) => {
    const [macs, keys] = await Promise.all([sync.server.devices(device.token), syncKeys(sync.crypto, device.accountKey)]);
    const nameOf = (mac: DeviceInfo) => (mac.name ? openDeviceName(keys, mac.id, mac.name).catch(() => NO_NAME) : Promise.resolve(NO_NAME));
    const names = await Promise.all(macs.map(nameOf));
    const list = step.querySelector<HTMLElement>('[data-macs]');
    if (!signedInShown || list === null) return;
    list.innerHTML = macs.map((mac, i) => '<li class="settings__mac"><span class="settings__mac-name">' + escape(names[i]!) + '</span>' +
      (mac.current ? '<span class="settings__mac-note">This Mac</span>' : '') +
      (mac.signedIn ? P.Button({ label: 'Sign out', variant: 'ghost' }) : '<span class="settings__mac-note">Signed out</span>') + '</li>').join('');
    list.querySelectorAll<HTMLLIElement>('li').forEach((li, i) => {
      const mac = macs[i]!;
      li.querySelector<HTMLButtonElement>('.pt-btn')?.addEventListener('click', event => {
        const button = event.currentTarget as HTMLButtonElement;
        button.disabled = true;
        say('sync', '');
        const done = mac.current ? signOutThisMac(device) : sync.server.signOutDevice(device.token, mac.id).then(() => showMacs(device));
        done.catch((error: unknown) => { button.disabled = false; say('sync', reason(error)); });
      });
    });
  };

  const showSignedIn = (device: SyncDevice) => {
    signedInShown = true;
    value('sync', line, '');
    syncButton.hidden = true;
    showStep('<ul class="settings__macs" aria-label="Macs signed in to Pro sync" data-macs></ul>');
    showMacs(device).catch((error: unknown) => { say('sync', reason(error)); });
  };
  const showOff = () => {
    signedInShown = false;
    value('sync', 'Off', '');
    syncButton.hidden = false;
    showStep('');
  };

  const showWords = (device: SyncDevice) => {
    signedInShown = true;
    value('sync', line, '');
    syncButton.hidden = true;
    showStep('<p class="settings__note">' + RECOVERY_WARNING + '</p><ol class="settings__words" data-words>' +
      device.words!.map(word => '<li>' + escape(word) + '</li>').join('') + '</ol>' +
      P.Confirm({ label: 'I wrote these words down' }));
    step.querySelector('input[type="checkbox"]')!.addEventListener('change', () => {
      const written: SyncDevice = { token: device.token, device: device.device, accountKey: device.accountKey, folder: device.folder };
      sync.store.write('device.json', deviceRecordText(written))
        .then(() => sync.announceAccount())
        .then(() => { showSignedIn(written); }, (error: unknown) => { say('sync', reason(error)); });
    }, { once: true });
  };

  const signedIn = async (device: SyncDevice) => {
    await sync.store.write('device.json', deviceRecordText(device));
    if (device.words) { showWords(device); return; }
    await sync.announceAccount();
    showSignedIn(device);
  };

  const askWords = (token: string, device: string, sealed: string) => {
    showStep(stepForm(field('sync-words', 'Recovery key', '<textarea class="pt-input settings__words-field" id="sync-words" name="words" rows="3" spellcheck="false" autocapitalize="none" autocomplete="off"></textarea>'),
      'Open', 'Type the 24 words this account\'s first Mac showed.'));
    onSubmit(async form => {
      const words = inputOf(form, 'textarea').split(/\s+/).filter(Boolean);
      const accountKey = await openAccountKey(sync.crypto, sealed, words);
      await signedIn({ token, device, accountKey, folder: taskFolder! });
    });
  };

  const openAccount = async (token: string, device: string) => {
    let sealed = await sync.server.accountKey(token);
    if (sealed === null) {
      const accountKey = newAccountKey(sync.crypto);
      const words = await recoveryWords(sync.crypto, sync.crypto.getRandomValues(new Uint8Array(32)));
      if (await sync.server.storeAccountKey(token, await sealAccountKey(sync.crypto, accountKey, words)) === 'stored') {
        await signedIn({ token, device, accountKey, folder: taskFolder!, words });
        return;
      }
      sealed = await sync.server.accountKey(token);
      if (sealed === null) throw new Error('The Pro sync server lost this account\'s key. Try again.');
    }
    askWords(token, device, sealed);
  };

  const askCode = (email: string) => {
    showStep(stepForm(field('sync-code', 'Sign-in code', '<input class="pt-input" id="sync-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6">'),
      'Sign in', 'We sent a 6-digit code to ' + escape(email) + '.'));
    onSubmit(async form => {
      const code = inputOf(form, 'input');
      if (!/^\d{6}$/.test(code)) throw new Error(BAD_CODE);
      let answer;
      try {
        answer = await sync.server.signIn(email, code);
      } catch (error) {
        if (needsNewCode(error)) askEmail();
        throw error;
      }
      await openAccount(answer.token, answer.device);
    });
  };

  const askEmail = () => {
    showStep(stepForm(field('sync-email', 'Email', '<input class="pt-input" id="sync-email" name="email" type="email" autocomplete="email">'),
      'Send code', 'Enter the email you used to buy Plaintask Pro.'));
    onSubmit(async form => {
      const email = inputOf(form, 'input');
      if (!email.includes('@')) throw new Error(BAD_EMAIL);
      await sync.server.requestCode(email);
      askCode(email);
    });
  };

  syncButton.querySelector('.pt-btn')!.addEventListener('click', () => {
    say('sync', '');
    if (taskFolder === null) { say('sync', 'Choose a task folder first.'); return; }
    syncButton.hidden = true;
    askEmail();
  });

  const hear = (status: SyncStatus | null) => {
    line = status === null ? STARTING : syncStatusLine(status);
    if (signedInShown) value('sync', line, '');
  };
  await sync.onStatus(hear);

  const showSync = async () => {
    const statusText = await sync.status();
    hear(statusText === null ? null : parseSyncStatus(statusText));
    const text = await sync.store.read('device.json');
    if (text === null) { showOff(); return; }
    const device = deviceRecord(text);
    if (device.words) showWords(device);
    else showSignedIn(device);
  };

  window.addEventListener('focus', () => { void show(); });   // `plaintask folder <path>` in a terminal changes the command's folder
  await backend.onFolderChanged(() => { void show(); });
  await show();
  await showSync().catch((error: unknown) => { say('sync', reason(error)); });
}
