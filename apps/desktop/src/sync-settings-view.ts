import {
  openDeviceName,
  syncKeys,
  SyncRefused,
  syncStatusLine,
  type SyncDevice,
  type SyncStatus,
} from '@plaintask/core';
import type { SyncOptions } from './sync-settings.ts';

export const P = window.Plaintask;
export const starting = 'Starting…';
export const stopped = 'Sync stopped. Try again in a few minutes.';
export const badEmail = 'Enter a valid email address.';
export const badCode = 'A sign-in code has 6 digits. Check the code in the email.';
export const offlineSignOut = 'This device is signed out here. Sign it out on another device to clear it from Devices.';

export function statusLine(status: SyncStatus, thisDevice: string) {
  switch (status.state) {
    case 'synced':
    case 'syncing':
      return syncStatusLine(status);
    case 'off':
      return 'Pro sync is off on ' + thisDevice + '.';
    case 'offline':
      return 'We couldn’t reach Pro sync. We’ll try again.';
    default:
      return stopped;
  }
}

export function refusalWords(error: unknown, sending: boolean) {
  if (error instanceof SyncRefused) {
    switch (error.code) {
      case 'bad_email':
        return badEmail;
      case 'no_customer':
        return "We couldn't find a Pro account for this email. Check the address and try again.";
      case 'email_failed':
        return 'The sign-in code email did not send. Try again in a few minutes.';
      case 'stripe_unavailable':
        return 'Pro sync cannot check your account right now. Try again in a few minutes.';
      case 'wrong_code':
        if (error.left && error.left > 0)
          return 'This code is wrong. Try again. ' + error.left + (error.left === 1 ? ' try left.' : ' tries left.');
        return 'This code no longer works. Ask for a new code.';
      case 'code_expired':
      case 'try_again':
        return 'This code no longer works. Ask for a new code.';
    }
  }
  return sending ? 'We couldn’t send a code. Try again.' : 'We couldn’t sign in. Try again.';
}

// Check the whole replacement before maxlength can silently discard the end.
export function codePaste(input: HTMLInputElement, invalid: () => void) {
  input.onpaste = (event) => {
    event.preventDefault();
    if (input.readOnly) return;
    const text = event.clipboardData?.getData('text/plain') ?? '';
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? start;
    const next = input.value.slice(0, start) + text + input.value.slice(end);
    if (!text || !/^[0-9]{1,6}$/.test(next)) return invalid();
    input.setRangeText(text, start, end, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
}

export function progress(step: number) {
  return (
    '<ol aria-label="Sign-in steps">' +
    ['Email', 'Code', 'Recovery key']
      .map((label, i) => '<li' + (step === i + 1 ? ' aria-current="step"' : '') + '>' + label + '</li>')
      .join('') +
    '</ol>'
  );
}

export function devices(
  root: HTMLElement,
  sync: SyncOptions,
  device: SyncDevice,
  line: string,
  signOut: () => Promise<void>,
) {
  root.innerHTML =
    '<h2>Pro sync</h2><p data-value role="status"></p><h3>Devices</h3><p data-loading role="status">Loading devices…</p>' +
    '<ul data-macs aria-label="Devices"></ul><div data-confirm hidden></div><p role="status" data-status></p>';
  root.querySelector('[data-value]')!.textContent = line;
  const list = root.querySelector('ul')!;
  const feedback = root.querySelector<HTMLElement>('[data-status]')!;
  const loading = root.querySelector<HTMLElement>('[data-loading]')!;
  const confirm = root.querySelector<HTMLElement>('[data-confirm]')!;
  let busy = false;

  function ask(opener: HTMLButtonElement, name: string, id: string) {
    if (busy) return;
    feedback.textContent = '';
    confirm.hidden = false;
    confirm.innerHTML =
      '<p id="sign-out-question"></p><div class="settings__actions">' +
      P.Button({ label: 'Cancel', variant: 'ghost' }) +
      P.Button({ label: 'Sign out' }) +
      '</div>';
    confirm.querySelector('p')!.textContent = 'Sign out ' + name + '? Tasks on that device will stay there.';
    const cancel = confirm.querySelector('button')!;
    const submit = confirm.querySelector<HTMLButtonElement>('button:last-child')!;
    submit.setAttribute('aria-describedby', 'sign-out-question');
    cancel.setAttribute('aria-describedby', 'sign-out-question');
    cancel.dataset.cancel = '';
    cancel.onclick = () => {
      confirm.hidden = true;
      confirm.replaceChildren();
      opener.focus();
    };
    cancel.focus();
    submit.onclick = async () => {
      busy = cancel.disabled = submit.disabled = true;
      feedback.textContent = '';
      try {
        if (id === device.device) {
          await signOut();
          return;
        }
        await sync.server.signOutDevice(device.token, id);
        if (root.contains(list)) void load();
      } catch {
        if (!root.contains(list)) return;
        busy = cancel.disabled = submit.disabled = false;
        feedback.textContent = "We couldn't sign out " + name + '. Try again.';
        cancel.focus();
      }
    };
  }
  function row(id: string, name: string, signedIn: boolean) {
    const li = document.createElement('li');
    const local = id === device.device;
    li.innerHTML =
      '<span class="settings__mac-name"></span>' +
      (local && name !== sync.currentLabel ? '<span class="settings__mac-note"></span>' : '') +
      (signedIn || local
        ? P.Button({ label: 'Sign out', variant: 'ghost' })
        : '<span class="settings__mac-note">Signed out</span>');
    li.firstElementChild!.textContent = name;
    if (local && name !== sync.currentLabel) li.querySelector('.settings__mac-note')!.textContent = sync.currentLabel;
    const button = li.querySelector('button');
    if (button) {
      button.setAttribute('aria-label', 'Sign out ' + name);
      button.onclick = () => ask(button, name, id);
    }
    list.append(li);
  }
  let loadId = 0;
  async function load() {
    const id = ++loadId;
    busy = false;
    confirm.hidden = true;
    confirm.replaceChildren();
    list.replaceChildren();
    loading.textContent = 'Loading devices…';
    let retry = 'Refresh';
    try {
      const [items, keys] = await Promise.all([
        sync.server.devices(device.token),
        syncKeys(sync.crypto, device.accountKey),
      ]);
      if (id !== loadId || !root.contains(list)) return;
      const names = await Promise.all(
        items.map((item) => (item.name ? openDeviceName(keys, item.id, item.name).catch(() => '') : '')),
      );
      if (id !== loadId || !root.contains(list)) return;
      loading.textContent = items.length ? '' : 'No devices found.';
      items.forEach((item, i) => row(item.id, names[i]?.trim() || 'Unnamed device', item.signedIn));
      if (items.length) {
        if (!items.some((item) => item.id === device.device)) row(device.device, sync.currentLabel, true);
        return;
      }
    } catch {
      if (id !== loadId || !root.contains(list)) return;
      loading.textContent = "We couldn't load your devices. Try again.";
      retry = 'Try again';
    }
    row(device.device, sync.currentLabel, true);
    loading.insertAdjacentHTML('beforeend', ' ' + P.Button({ label: retry }));
    loading.querySelector('button')!.onclick = () => {
      if (!busy) void load();
    };
  }
  void load();
}
