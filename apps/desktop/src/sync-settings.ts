import {
  deviceRecord,
  deviceRecordText,
  newAccountKey,
  openAccountKey,
  parseSyncStatus,
  recoveryBits,
  recoveryWords,
  sealAccountKey,
  SyncRefused,
  type SyncCrypto,
  type SyncDevice,
  type SyncServer,
  type SyncStatus,
  type SyncStore,
} from '@plaintask/core';
import {
  P,
  starting,
  stopped,
  statusLine,
  devices,
  badEmail,
  badCode,
  refusalWords,
  codePaste,
  progress,
  offlineSignOut,
} from './sync-settings-view.ts';

export interface SettingsSync {
  readonly store: Pick<SyncStore, 'read'> & {
    write(name: 'device.json', text: string, current?: () => boolean): Promise<boolean>;
  };
  protectFirstKey?(): Promise<() => void>;
  readonly server: SyncServer;
  readonly crypto: SyncCrypto;
  announceAccount(): Promise<void>;
  signOut(): Promise<void>;
  status(): Promise<string | null>;
  onStatus(listener: (status: SyncStatus) => void): Promise<void>;
}

export interface SyncOptions extends SettingsSync {
  hasFolder(): string | null;
  onChooseFolder?(): Promise<void>;
  thisDevice: string;
  currentLabel: string;
}

const warning =
  'Write these 24 words down and keep them safe. You need them on another device. If you lose the words and every signed-in device, we can’t open your server copies. Your local tasks stay on your devices.';
const saveFailed = 'We couldn’t save your sign-in. Try again.';
const feedback = '<p role="status" id="sync-error" data-status></p>';
type Field = HTMLInputElement | HTMLTextAreaElement;

export function syncSettings(root: HTMLElement, sync: SyncOptions) {
  let attempt = 0;
  let line = starting;
  let timer: number | undefined;
  let pending: { device: SyncDevice; allowClose: (() => void) | undefined } | undefined;
  let saving: Promise<void> | undefined;
  const deadlines = { send: 0, check: 0 };
  const say = (text: string, neutral = false) => {
    const message = root.querySelector('[data-status]')!;
    message.toggleAttribute('data-neutral', neutral);
    if (message.textContent !== text) message.textContent = text;
  };
  function render(html: string) {
    attempt++;
    clearTimeout(timer);
    const field = root.querySelector<Field>('input,textarea');
    if (field) field.value = '';
    root.innerHTML = html;
    root.scrollTop = 0;
  }
  function loading() {
    render('<p data-value>Starting…</p>');
  }
  loading();
  function exit() {
    render('');
  }
  function hear(value: string) {
    line = value;
    const status = root.querySelector('[data-value][role=status]');
    if (status) status.textContent = value;
  }
  async function initialize() {
    const id = attempt;
    let heard = false;
    void sync
      .onStatus((status) => {
        heard = true;
        hear(statusLine(status, sync.thisDevice));
      })
      .then(async () => {
        const text = await sync.status();
        if (!heard && text) hear(statusLine(parseSyncStatus(text), sync.thisDevice));
      })
      .catch(() => {
        if (!heard) hear(stopped);
      });
    try {
      const text = await sync.store.read('device.json');
      return id === attempt && !!text && Boolean(deviceRecord(text).words);
    } catch {
      // Opening the tab reads the record again and offers a retry on failure.
      return false;
    }
  }

  function off(message = '', focus = true) {
    const folder = sync.hasFolder();
    render(
      '<h2 data-value>Off</h2><p>Your tasks stay in plain Markdown in your task folder. We encrypt your files on this device before uploading them.</p>' +
        (folder ? '' : '<p>Choose a task folder to use Pro sync.</p>') +
        feedback +
        '<div class="settings__actions">' +
        P.Button({ label: folder ? 'Sign in…' : 'Choose task folder…', variant: 'primary' }) +
        '</div>',
    );
    say(message, message === offlineSignOut);
    const button = root.querySelector('button')!;
    if (focus) button.focus();
    button.disabled = !folder && !sync.onChooseFolder;
    button.onclick = async () => {
      if (folder) return emailStep();
      const id = attempt;
      button.disabled = true;
      try {
        await sync.onChooseFolder?.();
        if (id === attempt) off();
      } catch {
        if (id === attempt) off('We couldn’t choose a task folder. Try again.');
      }
    };
  }
  function signedIn(device: SyncDevice) {
    exit();
    devices(root, sync, device, line, () => {
      const id = attempt;
      // Once revocation starts, local cleanup and notification must finish even if hidden.
      saving = (async () => {
        let kept = false;
        try {
          await sync.server.signOutDevice(device.token, device.device);
        } catch (error) {
          kept = !(error instanceof SyncRefused && (error.code === 'signed_out' || error.status === 404));
        }
        await sync.signOut();
        let message = kept ? offlineSignOut : '';
        try {
          await sync.announceAccount();
        } catch {
          message = (message ? message + ' ' : '') + 'Sign-out saved. Restart Plaintask to update sync.';
        }
        if (id === attempt) off(message);
      })().finally(() => {
        saving = undefined;
      });
      return saving;
    });
  }

  async function enter(focusAction = false) {
    loading();
    const id = attempt;
    try {
      if (saving) await saving.catch(() => undefined);
      if (id !== attempt) return;
      if (pending) return showWords(pending.device, saveFailed);
      const text = await sync.store.read('device.json');
      if (id !== attempt) return;
      if (!text) return off('', focusAction || document.activeElement === document.body);
      const device = deviceRecord(text);
      if (device.words) showWords(device);
      else signedIn(device);
    } catch {
      if (id !== attempt) return;
      render('<p>We couldn’t read your sign-in.</p>' + P.Button({ label: 'Try again' }));
      root.querySelector('button')!.onclick = () => enter(true);
    }
  }

  function commit(device: SyncDevice, failed: () => void, current?: () => boolean) {
    const id = attempt;
    if (saving) return;
    saving = sync.store
      .write('device.json', deviceRecordText(device), current)
      .then(
        async (written) => {
          if (!written) {
            if (id === attempt) failed();
            return;
          }
          pending?.allowClose?.();
          pending = undefined;
          line = starting;
          try {
            await sync.announceAccount();
          } catch {
            line = stopped;
          }
          if (id === attempt) signedIn(device);
        },
        () => {
          if (id === attempt) failed();
        },
      )
      .finally(() => {
        saving = undefined;
      });
  }
  function showWords(device: SyncDevice, message = '') {
    render(
      progress(3) +
        '<h2 tabindex="-1">Recovery key</h2><p>' +
        warning +
        '</p><ol data-words></ol>' +
        feedback +
        P.Confirm({ label: 'I wrote these words down' }),
    );
    say(message);
    const list = root.querySelector('[data-words]')!;
    device.words!.forEach((word, i) => {
      const li = document.createElement('li');
      li.textContent = word;
      li.setAttribute('aria-label', 'Word ' + (i + 1) + ' of 24, ' + word);
      list.append(li);
    });
    if (!document.activeElement?.matches('[role=tab]')) root.querySelector('h2')!.focus();
    const checkbox = root.querySelector('input')!;
    checkbox.onchange = () => {
      checkbox.disabled = true;
      const { token, device: id, accountKey, folder } = device;
      commit({ token, device: id, accountKey, folder }, () => {
        checkbox.checked = checkbox.disabled = false;
        say(saveFailed);
        checkbox.focus();
      });
    };
  }
  function consent(device: SyncDevice) {
    render(
      progress(3) +
        '<h2></h2><p></p>' +
        feedback +
        '<div class="settings__actions">' +
        P.Button({ label: 'Cancel', variant: 'ghost' }) +
        P.Button({ label: 'Start syncing', variant: 'primary' }) +
        '</div>',
    );
    root.querySelector('h2')!.textContent = 'Sync the tasks on ' + sync.thisDevice + ' with this account?';
    root.querySelector('p')!.textContent = 'Tasks from ' + sync.thisDevice + ' will be shared with your other devices.';
    const cancel = root.querySelector('button')!;
    cancel.dataset.cancel = '';
    cancel.onclick = () => off();
    cancel.focus();
    const start = root.querySelector<HTMLButtonElement>('button:last-child')!;
    start.dataset.start = '';
    start.onclick = () => {
      start.disabled = cancel.disabled = true;
      commit(
        device,
        () => {
          start.disabled = cancel.disabled = false;
          say(saveFailed);
        },
        () => sync.hasFolder() === device.folder,
      );
    };
  }

  function form(
    step: number,
    label: string,
    control: string,
    note: string,
    action: string,
    working: string,
    back?: () => void,
  ) {
    render(
      progress(step) +
        '<form novalidate><label class="pt-field"><span>' +
        label +
        '</span>' +
        control +
        '</label><p data-note></p>' +
        (step === 3 ? '<p data-count role="status"></p>' : '') +
        feedback +
        '<div class="settings__actions">' +
        P.Button({ label: 'Cancel', variant: 'ghost' }) +
        (back ? P.Button({ label: 'Change email', variant: 'ghost' }) : '') +
        (step === 2 ? P.Button({ label: 'Send another code' }) : '') +
        P.Button({ label: action, type: 'submit', variant: 'primary' }) +
        '</div></form>',
    );
    const id = attempt;
    const element = root.querySelector('form')!;
    const field = element.querySelector<Field>('input,textarea')!;
    field.onfocus = () => field.scrollIntoView({ block: 'nearest' });
    field.setAttribute('aria-describedby', 'sync-note sync-error');
    const hint = element.querySelector<HTMLElement>('[data-note]')!;
    hint.id = 'sync-note';
    hint.textContent = note;
    const cancel = element.querySelector('button')!;
    cancel.dataset.cancel = '';
    cancel.onclick = () => off();
    const change = element.querySelectorAll('button')[1]!;
    if (back) change.onclick = back;
    const submit = element.querySelector<HTMLButtonElement>('[type=submit]')!;
    const resend = step === 2 ? element.querySelectorAll('button')[2] : undefined;
    let waiting = 0;
    const words = () => field.value.split(/\s+/).filter(Boolean);
    function refresh() {
      clearTimeout(timer);
      const now = Date.now();
      const until = step === 1 ? deadlines.send : step === 2 ? deadlines.check : 0;
      submit.disabled = field.readOnly || until > now || (step === 3 && words().length !== 24);
      if (resend) resend.disabled = field.readOnly || deadlines.send > now;
      if (step === 3) element.querySelector('[data-count]')!.textContent = words().length + ' of 24 words';
      const next = Math.min(...[until, resend ? deadlines.send : 0].filter((time) => time > now));
      if (Number.isFinite(next)) {
        if (waiting !== next && !field.hasAttribute('aria-invalid')) {
          const remaining = Math.ceil((next - now) / 1000);
          const n = remaining < 60 ? remaining : Math.ceil(remaining / 60);
          say('Try again in ' + n + (remaining < 60 ? ' second' : ' minute') + (n === 1 ? '.' : 's.'));
          waiting = next;
        }
        timer = window.setTimeout(refresh, Math.min(next - now, 2147483647));
      } else if (waiting) {
        waiting = 0;
        if (!field.hasAttribute('aria-invalid')) say('You can try again now.', true);
      }
    }
    const clear = () => {
      if (field.hasAttribute('aria-invalid')) waiting = 0;
      field.removeAttribute('aria-invalid');
      if (!waiting) say('');
    };
    const invalid = (message: string) => {
      field.setAttribute('aria-invalid', 'true');
      say(message);
      field.focus();
    };
    field.oninput = () => {
      clear();
      refresh();
    };
    refresh();
    field.focus();
    function run(button: HTMLButtonElement, task: () => Promise<void>) {
      if (id !== attempt || field.readOnly || button.disabled) return;
      clear();
      if (field instanceof HTMLInputElement && field.type === 'email' && !field.validity.valid)
        return invalid(badEmail);
      field.readOnly = true;
      button.textContent = button === resend ? 'Sending code…' : working;
      refresh();
      const sending = step === 1 || button === resend;
      task()
        .catch((error: unknown) => {
          if (id !== attempt) return;
          if (error instanceof SyncRefused && error.code === 'too_many') {
            deadlines[sending ? 'send' : 'check'] =
              Date.now() + Math.max(1, Math.ceil(error.retryAfter ?? 3600)) * 1000;
          } else invalid(refusalWords(error, sending));
        })
        .finally(() => {
          if (id !== attempt) return;
          button.textContent = button === resend ? 'Send another code' : action;
          field.readOnly = false;
          refresh();
        });
    }
    return {
      id,
      field,
      words,
      cancel,
      change,
      invalid,
      submit(task: () => Promise<void>) {
        element.onsubmit = (e) => {
          e.preventDefault();
          run(submit, task);
        };
      },
      resend(task: () => Promise<void>) {
        if (resend) resend.onclick = () => run(resend, task);
      },
    };
  }
  function emailStep(email = '') {
    const f = form(
      1,
      'Email',
      '<input class="pt-input" type="email" id="sync-email" required autocomplete="email" autocapitalize="none">',
      'Enter the email you use for Plaintask Pro.',
      'Send code',
      'Sending code…',
    );
    f.field.value = email;
    f.submit(async () => {
      const address = f.field.value.trim();
      if (!/^[^@\s]+@[^@\s]+$/.test(address) || f.field.validity.typeMismatch) return f.invalid(badEmail);
      await sync.server.requestCode(address);
      if (f.id === attempt) codeStep(address);
    });
  }
  function codeStep(email: string) {
    const f = form(
      2,
      'Sign-in code',
      '<input class="pt-input" id="sync-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6">',
      'We sent a 6-digit code to ' + email + '. It expires in 10 minutes.',
      'Sign in',
      'Signing in…',
      () => emailStep(email),
    );
    codePaste(f.field as HTMLInputElement, () => f.invalid(badCode));
    f.resend(async () => {
      await sync.server.requestCode(email);
      if (f.id === attempt) codeStep(email);
    });
    f.submit(async () => {
      const code = f.field.value;
      if (!/^[0-9]{6}$/.test(code)) return f.invalid(badCode);
      const folder = sync.hasFolder();
      if (!folder) return off();
      const session = await sync.server.signIn(email, code);
      if (f.id !== attempt) return;
      if (!session.token || !session.device) throw new Error();
      f.field.value = '';
      const sealed = await sync.server.accountKey(session.token);
      if (f.id !== attempt) return;
      const account = { ...session, folder };
      if (sealed !== null) return enterWords(account, sealed, email);
      const accountKey = newAccountKey(sync.crypto);
      const words = await recoveryWords(sync.crypto, sync.crypto.getRandomValues(new Uint8Array(32)));
      if (f.id !== attempt) return;
      const box = await sealAccountKey(sync.crypto, accountKey, words);
      if (f.id !== attempt) return;
      // Once the server accepts a first key its words must survive leaving this pane.
      const allowClose = await sync.protectFirstKey?.();
      if (f.id !== attempt) {
        allowClose?.();
        return;
      }
      f.cancel.disabled = f.change.disabled = true;
      const device = { ...account, accountKey, words };
      saving = (async () => {
        const result = await sync.server.storeAccountKey(account.token, box);
        if (result === 'taken') {
          if (f.id !== attempt) return;
          const existing = await sync.server.accountKey(account.token);
          if (f.id !== attempt) return;
          if (existing === null) throw new Error();
          return enterWords(account, existing, email);
        }
        pending = { device, allowClose };
        try {
          if (!(await sync.store.write('device.json', deviceRecordText(device)))) throw new Error();
          pending = undefined;
        } catch {
          if (f.id === attempt) showWords(device, saveFailed);
          return;
        }
        if (f.id === attempt) showWords(device);
      })().finally(() => {
        if (!pending) allowClose?.();
        saving = undefined;
        if (f.id === attempt) f.cancel.disabled = f.change.disabled = false;
      });
      await saving;
    });
  }
  function enterWords(account: Omit<SyncDevice, 'accountKey'>, sealed: string, email: string) {
    const f = form(
      3,
      'Recovery key',
      '<textarea class="pt-input" id="sync-words" rows="4" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false"></textarea>',
      'Paste or type the 24 words from your first device.',
      'Open',
      'Opening…',
      () => emailStep(email),
    );
    f.submit(async () => {
      const words = f.words();
      try {
        await recoveryBits(sync.crypto, words);
      } catch {
        if (f.id === attempt) f.invalid('Check the spelling and order of the 24 words.');
        return;
      }
      if (f.id !== attempt) return;
      try {
        const accountKey = await openAccountKey(sync.crypto, sealed, words);
        if (f.id === attempt) consent({ ...account, accountKey });
      } catch {
        if (f.id === attempt) f.invalid("This recovery key doesn't match this account. Check the email and try again.");
      }
    });
  }
  return {
    initialize,
    enter,
    exit,
    escape() {
      root.querySelector<HTMLButtonElement>('[data-cancel]')?.click();
    },
  };
}
