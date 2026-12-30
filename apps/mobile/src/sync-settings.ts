import {
  BoxRefused,
  RecoveryWordsRefused,
  SyncRefused,
  deviceRecord,
  deviceRecordText,
  newAccountKey,
  openAccountKey,
  openDeviceName,
  recoveryWords,
  sealAccountKey,
  syncKeys,
  type SyncDevice,
  type SyncStatus,
} from '@plaintask/core';
import type { SyncBackend } from '../../desktop/src/app.ts';

const stopped = 'Sync stopped. Try again in a few minutes.';
const revoked = 'This device was signed out of Sync. Sign in again.';
const offline = 'Offline. Edits sync when you’re back online.';
const unreachable = 'We couldn’t reach Sync. We’ll try again.';
const wordsOf = (text: string) => text.trim().toLowerCase().split(/\s+/u).filter(Boolean);
const date = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
const failure = (e: unknown) => {
  if (e instanceof RecoveryWordsRefused) return 'Check the spelling and order of the 24 words.';
  if (e instanceof BoxRefused) return 'This recovery key doesn’t match this account. Check the email and try again.';
  if (e instanceof SyncRefused) {
    if (e.retryAfter) return 'Try again in ' + e.retryAfter + ' seconds.';
    if (e.code === 'no_customer') return 'We couldn’t find an account for this email. Check the address and try again.';
    if (e.code === 'wrong_code' && e.left !== 0) return 'This code is wrong. Try again.';
    if (e.code === 'wrong_code' || e.code === 'expired' || e.code === 'no_code')
      return 'This code no longer works. Ask for a new code.';
  }
  return stopped;
};

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};

export function syncSettings(
  sync: SyncBackend,
  folder: () => Promise<string>,
  restart: () => void,
  signOut: () => Promise<void>,
) {
  const { server, crypto } = sync;
  const sheet = document.querySelector<HTMLDialogElement>('[data-settings-sheet]')!;
  const lineLabel = sheet.querySelector<HTMLElement>('[data-sync-line]')!;
  const step = sheet.querySelector<HTMLElement>('[data-sync-step]')!;
  const error = sheet.querySelector<HTMLElement>('[data-sync-error]')!;
  const access = sheet.querySelector<HTMLElement>('[data-sync-access]')!;
  const done = sheet.querySelector<HTMLButtonElement>('[data-sync-done]')!;
  const banner = document.querySelector<HTMLButtonElement>('[data-sync-banner]')!;
  const announce = document.querySelector<HTMLElement>('[data-sync-announce]')!;
  let epoch = 0,
    busy = false;
  let status: SyncStatus | undefined;
  let signedIn = false,
    signedOutElsewhere = false;
  let grace = '',
    unavailable = '';
  let deviceName = 'iPhone';

  function update() {
    const failed = signedOutElsewhere
      ? revoked
      : unavailable || status?.state !== 'error'
        ? ''
        : status.message.includes("couldn't reach")
          ? unreachable
          : stopped;
    const disconnected =
      !unavailable && status?.state === 'offline' ? (navigator.onLine === false ? offline : unreachable) : '';
    const line =
      failed ||
      (unavailable && 'Off') ||
      disconnected ||
      (!signedIn
        ? 'Off'
        : status?.state === 'synced'
          ? 'Synced at ' + new Date(status.synced).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.'
          : status?.state === 'syncing'
            ? 'Syncing…'
            : 'Starting…');
    if (lineLabel.textContent !== line) lineLabel.textContent = line;
    access.textContent = unavailable || grace;
    access.hidden = !access.textContent;
    const message = failed || unavailable || disconnected || grace;
    banner.hidden = !message;
    banner.classList.toggle('is-error', !!failed || !!unavailable || disconnected === unreachable);
    if (banner.textContent !== message) {
      banner.textContent = message;
      announce.textContent = message;
    }
  }

  function reset() {
    epoch++;
    busy = false;
    step.replaceChildren();
    error.textContent = '';
    sheet.scrollTop = 0;
  }
  function invalid(message: string) {
    error.textContent = message;
    const input = step.querySelector<HTMLElement>('#sync-input');
    input?.setAttribute('aria-invalid', 'true');
    input?.focus();
  }

  function run(action: () => Promise<void>, button?: HTMLButtonElement, pending?: string) {
    if (busy) return;
    const current = epoch;
    busy = true;
    error.textContent = '';
    const label = button?.textContent ?? '';
    if (button) {
      button.disabled = true;
      if (pending) button.textContent = pending;
    }
    void action()
      .catch((e: unknown) => {
        if (epoch !== current) return;
        if (
          e instanceof RecoveryWordsRefused ||
          e instanceof BoxRefused ||
          (e instanceof SyncRefused && ['wrong_code', 'expired', 'no_code', 'no_customer'].includes(e.code))
        ) {
          invalid(failure(e));
        } else error.textContent = failure(e);
      })
      .finally(() => {
        if (epoch !== current) return;
        busy = false;
        if (button) {
          button.disabled = false;
          button.textContent = label;
        }
      });
  }

  function button(label: string, action: () => Promise<void>, parent: HTMLElement = step, pending?: string) {
    const item = element('button', label);
    item.type = 'button';
    item.className = 'pt-btn pt-btn--ghost';
    item.onclick = () => run(action, item, pending);
    parent.append(item);
    return item;
  }
  function field(
    title: string,
    note: string,
    input: HTMLInputElement | HTMLTextAreaElement,
    submit: string,
    pending: string,
    action: (value: string) => Promise<void>,
  ) {
    reset();
    const form = element('form');
    form.noValidate = true;
    const label = element('label', title);
    input.className = 'pt-input';
    input.id = 'sync-input';
    input.autocapitalize = 'none';
    input.setAttribute('autocorrect', 'off');
    input.spellcheck = false;
    label.htmlFor = input.id;
    const hint = element('p', note);
    hint.id = 'sync-note';
    input.setAttribute('aria-describedby', 'sync-note sync-error');
    input.addEventListener('input', () => {
      input.removeAttribute('aria-invalid');
      error.textContent = '';
    });
    const send = element('button', submit);
    send.className = 'pt-btn pt-btn--primary';
    form.append(label, hint, input, send);
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!send.disabled) run(() => action(input.value.trim()), send, pending);
    };
    step.append(form);
    input.focus();
    return send;
  }

  function off() {
    reset();
    signedIn = false;
    status = undefined;
    grace = unavailable = '';
    update();
    button('Sign in…', async () => emailStep()).className = 'pt-btn pt-btn--primary';
  }

  function devices(device: SyncDevice) {
    reset();
    signedIn = true;
    signedOutElsewhere = false;
    update();
    const current = epoch;
    const list = element('ul');
    const heading = element('h4', 'Devices');
    heading.tabIndex = -1;
    step.append(heading, list);
    if (document.activeElement === sheet || !sheet.contains(document.activeElement)) heading.focus();
    const row = (id: string, name: string, local: boolean) => {
      const item = element('li');
      item.append(element('span', name));
      button(
        'Sign out',
        async () => {
          reset();
          step.append(element('p', 'Sign out ' + name + '? Tasks on that device will stay there.'));
          button('Cancel', async () => devices(device));
          button('Sign out', async () => {
            let listed = false;
            if (local) {
              await signOut();
              restart();
              off();
            }
            const confirmation = epoch;
            try {
              await server.signOutDevice(device.token, id);
            } catch (e) {
              if (!local) throw e;
              listed = !(e instanceof SyncRefused && (e.code === 'signed_out' || e.status === 404));
            }
            if (local) {
              if (listed && sheet.open && epoch === confirmation)
                error.textContent =
                  'Signed out here. Sign this device out on another device to remove it from Devices.';
            } else if (confirmation === epoch && sheet.open) devices(device);
          });
        },
        item,
      ).setAttribute('aria-label', 'Sign out ' + name);
      list.append(item);
    };
    row(device.device, 'This ' + deviceName, true);
    const loading = element('p', 'Loading devices…');
    step.append(loading);
    void Promise.all([server.devices(device.token), syncKeys(crypto, device.accountKey)])
      .then(async ([all, keys]) => {
        if (!all.length) throw new Error();
        for (const other of all) {
          if (other.current || !other.signedIn) continue;
          const name = other.name ? await openDeviceName(keys, other.id, other.name).catch(() => '') : '';
          if (current !== epoch) return;
          row(other.id, name || 'Unnamed device', false);
        }
        loading.remove();
      })
      .catch(() => {
        if (current !== epoch) return;
        loading.textContent = 'We couldn’t load your devices.';
        button('Try again', async () => devices(device));
      });
  }

  async function save(device: SyncDevice, generation: number) {
    const current = epoch;
    done.disabled = true;
    try {
      await sync.session(generation).store.write('device.json', deviceRecordText(device));
      pendingSession = undefined;
    } finally {
      done.disabled = false;
    }
    if (!device.words) restart();
    if (current === epoch) showDevice(device, generation);
  }

  function showDevice(device: SyncDevice, generation: number) {
    if (!device.words) return devices(device);
    reset();
    const words = element('ol');
    const heading = element('h4', 'Recovery key');
    heading.tabIndex = -1;
    for (const [index, word] of device.words.entries()) {
      const item = element('li', word);
      const position = element('span', 'Word ' + (index + 1) + ' of 24, ');
      position.className = 'mobile-sync-announce';
      item.prepend(position);
      words.append(item);
    }
    step.append(
      heading,
      element(
        'p',
        'Write these 24 words down and keep them safe. You need them on another device. If you lose the words and every signed-in device, we can’t open your server copies. Your local tasks stay on your devices.',
      ),
      words,
    );
    heading.focus({ preventScroll: true });
    button('I wrote these words down', () =>
      save(
        {
          token: device.token,
          device: device.device,
          accountKey: device.accountKey,
          folder: device.folder,
        },
        generation,
      ),
    ).className = 'pt-btn pt-btn--primary';
  }

  let pendingSession: { token: string; device: string } | undefined;
  async function discardSession() {
    const session = pendingSession;
    pendingSession = undefined;
    if (session) await server.signOutDevice(session.token, session.device).catch(() => {});
  }

  function recovery(token: string, device: string, sealed: string, generation: number) {
    pendingSession = { token, device };
    const input = element('textarea');
    input.rows = 4;
    input.autocomplete = 'off';
    const open = field(
      'Recovery key',
      'Paste or type the 24 words from your first device.',
      input,
      'Open',
      'Opening…',
      async (text) => {
        const current = epoch;
        const accountKey = await openAccountKey(crypto, sealed, wordsOf(text));
        const record = { token, device, accountKey, folder: await folder() };
        const entries = await sync.session(generation).folder.scan();
        if (current !== epoch) return;
        if (!entries) throw new Error();
        if (!entries.some((file) => file.size > 0)) return save(record, generation);
        reset();
        step.append(
          element(
            'p',
            'Sync the tasks on this ' +
              deviceName +
              ' with this account? Tasks from this ' +
              deviceName +
              ' will be shared with your other devices.',
          ),
        );
        button('Start syncing', () => save(record, generation)).className = 'pt-btn pt-btn--primary';
        button('Cancel', async () => {
          const confirmation = epoch;
          await discardSession();
          if (confirmation === epoch) sheet.close();
        });
      },
    );
    const count = element('span');
    count.setAttribute('role', 'status');
    open.before(count);
    input.oninput = () => {
      const n = wordsOf(input.value).length;
      count.textContent = n + ' of 24 words';
      open.disabled = n !== 24 || busy;
    };
    input.dispatchEvent(new Event('input'));
  }

  function codeStep(email: string) {
    const code = element('input');
    code.inputMode = 'numeric';
    code.autocomplete = 'one-time-code';
    code.maxLength = 6;
    code.onpaste = (event) => {
      const pasted = event.clipboardData?.getData('text').trim() ?? '';
      if (pasted.length > 6) {
        event.preventDefault();
        invalid('Enter the 6-digit code.');
      }
    };
    field(
      'Sign-in code',
      'We sent a 6-digit code to ' + email + '. It expires in 10 minutes.',
      code,
      'Sign in',
      'Signing in…',
      async (value) => {
        if (!/^\d{6}$/.test(value)) {
          invalid('Enter the 6-digit code.');
          return;
        }
        const current = epoch;
        const generation = await sync.generation();
        const { token, device } = await server.signIn(email, value);
        let retained = false;
        try {
          if (current !== epoch) return;
          let sealed = await server.accountKey(token);
          if (current !== epoch) return;
          if (sealed === null) {
            const accountKey = newAccountKey(crypto);
            const words = await recoveryWords(crypto, crypto.getRandomValues(new Uint8Array(32)));
            const box = await sealAccountKey(crypto, accountKey, words);
            const path = await folder();
            if (current !== epoch) return;
            // Once the server accepts the key, its words must survive dismissal and relaunch.
            done.disabled = true;
            try {
              if ((await server.storeAccountKey(token, box)) === 'stored') {
                await save({ token, device, accountKey, folder: path, words }, generation);
                retained = true;
                return;
              }
              sealed = await server.accountKey(token);
            } finally {
              done.disabled = false;
            }
          }
          if (!sealed) throw new Error();
          if (current !== epoch) return;
          recovery(token, device, sealed, generation);
          retained = true;
        } finally {
          if (!retained) await server.signOutDevice(token, device).catch(() => {});
        }
      },
    );
    button('Send another code', () => request(email), step, 'Sending code…');
    button('Change email', async () => emailStep());
  }
  async function request(email: string) {
    const current = epoch;
    await server.requestCode(email);
    if (current === epoch) codeStep(email);
  }
  function emailStep() {
    const email = element('input');
    email.type = 'email';
    email.autocomplete = 'email';
    field(
      'Email',
      'Enter the email you use for Plaintask Sync.',
      email,
      'Send code',
      'Sending code…',
      async (value) => {
        if (!value || !email.validity.valid) {
          invalid('Enter a valid email address.');
          return;
        }
        await request(value);
      },
    );
  }

  return {
    mount() {
      sheet.oncancel = (e) => {
        if (done.disabled) e.preventDefault();
      };
      done.onclick = () => sheet.close();
      const visibleSettings = () =>
        [...document.querySelectorAll<HTMLButtonElement>('[data-open-settings]')].find(
          (item) => item.getClientRects().length,
        );
      let fromBanner = false;
      sheet.onclose = () => {
        reset();
        void discardSession();
        const target = fromBanner ? banner : visibleSettings();
        if (target?.getClientRects().length) target.focus();
        else {
          const heading = document.querySelector<HTMLElement>('[data-head] h2');
          if (heading) {
            heading.tabIndex = -1;
            heading.focus();
          }
        }
      };
      sheet.addEventListener('keydown', (event) => event.stopPropagation());
      function open(entry: HTMLButtonElement) {
        if (document.querySelector('dialog[open], .app__sheet.is-open')) return false;
        fromBanner = entry === banner;
        reset();
        sheet.showModal();
        if (fromBanner) sheet.querySelector<HTMLElement>('#sync-title')!.focus();
        run(async () => {
          const current = epoch;
          const generation = await sync.generation();
          const record = await sync.readRecord('device.json');
          deviceName = await sync.deviceName();
          if (epoch !== current) return;
          if (record) showDevice(deviceRecord(record), generation);
          else off();
        });
        return true;
      }
      document.addEventListener('click', (event) => {
        if (!(event.target instanceof Element)) return;
        const entry = event.target.closest<HTMLButtonElement>('[data-open-settings], [data-sync-banner]');
        if (entry) open(entry);
      });
      document.addEventListener('keydown', (event) => {
        if (
          event.key !== ',' ||
          !event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.shiftKey ||
          event.defaultPrevented
        )
          return;
        const sidebar = document.querySelector<HTMLButtonElement>('[data-side] [data-open-settings]')!;
        if (sidebar.getClientRects().length && open(sidebar)) event.preventDefault();
      });
      window.addEventListener('online', update);
      update();
    },
    status(next: SyncStatus) {
      signedIn = true;
      status = next;
      update();
    },
    revoked() {
      signedOutElsewhere = true;
      off();
      restart();
    },
    access(token: string, value: unknown) {
      if (!value || typeof value !== 'object') return;
      const { state, graceEndsAt, purgeAt } = value as Record<string, unknown>;
      void sync.readRecord('device.json').then((raw) => {
        if (!raw || deviceRecord(raw).token !== token) return;
        grace = state === 'grace' && typeof graceEndsAt === 'number' ? 'Sync ends on ' + date(graceEndsAt) + '.' : '';
        unavailable =
          state === 'off' && typeof purgeAt === 'number' && purgeAt > Date.now()
            ? 'Sync is off. You can download your files until ' + date(purgeAt) + '. Changes stay on this device.'
            : state === 'deleted' || state === 'off'
              ? 'Sync is off. Your local files are still here.'
              : '';
        update();
      });
    },
  };
}
