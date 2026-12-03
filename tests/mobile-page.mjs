// mobile-page.mjs - builds and opens the mobile app's page (apps/mobile) for a test, on a stand-in for the commands
// apps/mobile/src-tauri/src/lib.rs answers, with a finger for a pointer and no motion.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openSite } from './browser.mjs';

/** Builds a page of `app` ('mobile' or 'desktop') for one test file and returns the folder to open, from the repo root.
    Each test file builds into its own folder, so files that run at the same time do not rebuild a page another is loading. */
export function buildPage(app, testFile) {
  const site = 'tests/dist/' + testFile + '-' + app;
  execFileSync(process.execPath, [fileURLToPath(new URL('../apps/' + app + '/build.mjs', import.meta.url)), fileURLToPath(new URL('../' + site, import.meta.url))], { stdio: 'inherit' });
  return site;
}

export const IPHONE = [393, 852], IPHONE_DUO_CLOSED = [466, 678], IPAD = [834, 1194];

/** The body text size iOS reports at each Dynamic Type setting, in px. `large` is the default. */
export const TEXT_SIZES = { 'extra-small': 14, small: 15, medium: 16, large: 17, 'extra-large': 19, 'extra-extra-large': 21, 'extra-extra-extra-large': 23,
  'accessibility-medium': 28, 'accessibility-large': 33, 'accessibility-extra-large': 40, 'accessibility-extra-extra-large': 47, 'accessibility-extra-extra-extra-large': 53 };
export const SMALLEST = 'extra-small', DEFAULT = 'large', LARGEST = 'accessibility-extra-extra-extra-large';

/** JavaScript for the page: reports this system text size, as a WebView with no Dynamic Type keyword of its own does. */
export const setTextSize = name => `document.documentElement.style.setProperty('--system-text-size', '${TEXT_SIZES[name]}px')`;

const TOAST_LIFETIME_MS = 5000;

/** Opens the mobile page built into `site` on a folder holding these file texts. `textSize` is a name from TEXT_SIZES. A toast stays up until the test ends. */
export function openMobile(t, site, [width, height], { inbox = '', tasks = '', trash = '', textSize = DEFAULT } = {}) {
  const standIn = `window.__disk = ${JSON.stringify({ inbox, tasks, trash })};
    const setTimer = window.setTimeout;
    window.setTimeout = (callback, ms, ...args) => ms === ${TOAST_LIFETIME_MS} ? 0 : setTimer(callback, ms, ...args);
    const reportTextSize = () => { if (!document.documentElement) return false; ${setTextSize(textSize)}; return true; };
    if (!reportTextSize()) new MutationObserver((_, observer) => { if (reportTextSize()) observer.disconnect(); }).observe(document, { childList: true });
    window.__TAURI_INTERNALS__ = { transformCallback: () => 0, invoke: async (command, args) => {
      const disk = window.__disk;
      if (command === 'folder') return '/private/var/mobile/Tasks';
      if (command === 'read_inbox') return disk.inbox;
      if (command === 'read_tasks') return disk.tasks;
      if (command === 'read_trash') return disk.trash;
      if (command === 'write_inbox') { disk.inbox = args.text; return null; }
      if (command === 'write_tasks') { disk.tasks = args.text; return null; }
      if (command === 'write_trash') { disk.trash = args.text; return null; }
      throw new Error('the page asked for a command the app does not have: ' + command);
    } };`;
  return openSite(t, site, width, height, { before: standIn, touch: true, motion: 'reduce' });
}

export const ROOT_PX = 'parseFloat(getComputedStyle(document.documentElement).fontSize)';
export const ROWS = '[...document.querySelectorAll("[data-list] .pt-task__title")].map(e => e.textContent)';
const shownOne = selector => `[...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.getClientRects().length > 0 && !e.closest('[inert]'))`;
/** A click on the one element of these that shows. */
export async function tap(page, selector) {
  if (!await page.poll('!!' + shownOne(selector))) throw new Error('precondition: the page shows no ' + selector);
  await page.evaluate(shownOne(selector) + '.click()');
}
/** A key pressed with the keyboard on the element that has it. */
export const press = (page, key) => page.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);
