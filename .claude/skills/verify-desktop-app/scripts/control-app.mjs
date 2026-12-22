#!/usr/bin/env node
// control-app.mjs - drives the built, sandboxed desktop app (apps/desktop) through its verification channel, one shell
// command per step: the real WKWebView page, the Rust commands and the files they write, with no screen control.
// The channel is src-tauri/src/verify.rs, compiled only with the cargo feature `verify`; no release build has it.
//   node .claude/skills/verify-desktop-app/scripts/control-app.mjs <command> [--run <id>]   run id default "app" or $VERIFY_RUN
//
//   build                     builds the app with the channel under com.airshiplabs.plaintask.verify-<id>; takes minutes
//   launch [--inbox <file>] [--tasks <file>] [--trash <file>]
//                             copies the build out of the repo and opens it on a task folder in its own sandbox container
//   doctor                    read-only health check; exit 0 when the run is worth driving
//   cleanup                   quits the copy, deletes it, its container and the scratch state; keeps the evidence
//
//   click  <target> [--double]     pointer and mouse events at the centre of the element; refused when another element covers it
//   fill   <target> --value <text> click the field, select all, insert the text
//   type   <text>                  a key press per character into whatever has the keyboard
//   press  <key> [--mod meta,ctrl,alt,shift]
//                                  Enter Escape Space Tab Backspace Delete ArrowUp ArrowDown ArrowLeft ArrowRight Home End, or one character
//   wait   <target> [--gone] [--timeout <ms>]   until the target is there (or gone); default 10000 ms
//   text   <target>                the text of each visible element the target matches, one per line; a field gives its value
//   menu   settings|about          opens that window through the handler the app menu calls
//   refocus                        a blur and a focus event, as switching back to the app gives: the page reads its files again
//   windows                        each open window: label, title, size, visible, focused
//   snapshot [--save <name>]       state lines and the page's outline; --save writes evidence/<name>.snapshot.txt
//   screenshot <name>              WKWebView's own picture of the page, written to evidence/<name>.png
//   file [--tasks | --trash | --name <path>] [--save <name>] [--path]
//                                  the bytes the app wrote in its container; --path prints the file's path, for xattr or stat
//
//   <target> is one of:  --role <role> [--name <accessible name>]  |  --selector <css>  |  --text <exact text>
//   add --nth <n> (from 1) when several elements match. --window settings|about acts on that window once `menu` opened it.
//
// Input is made inside the page, not by macOS: see the skill for what that leaves unproven.
// Exit 0: done. 1: the check failed. 2: usage error. 3: `file` named a file that is absent.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layout } from '../../checking-desktop-app/scripts/test-copy.mjs';
import { BUNDLE_ID, plistString, VERIFY_CHANNEL_MARK } from '../../release/scripts/artifact.mjs';

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), '../../../..');
const VERIFY = join(ROOT, '.verify');
const TEST_COPY = join(ROOT, '.claude/skills/checking-desktop-app/scripts/test-copy.mjs');
const BUILT_APP = join(ROOT, 'apps/desktop/src-tauri/target/release/bundle/macos/Plaintask.app');
const HEADLESS_PLIST = join(dirname(SELF), 'Headless.plist');
const SEED = '# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler\n- [x] Water the plants\n';
const ANSWER_MS = 10000, START_MS = 30000;
const WINDOWS = ['main', 'settings', 'about'];
const KEYS = { Enter: 'Enter', Escape: 'Escape', Space: 'Space', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Home: 'Home', End: 'End' };

class Refusal extends Error { constructor(message, code = 1) { super(message); this.code = code; } }
const usage = message => new Refusal(message + '\n\n' + fs.readFileSync(SELF, 'utf8').split('\n').slice(4, 31).map(line => line.replace(/^\/\/ ?/, '')).join('\n'), 2);
const sleep = ms => new Promise(done => setTimeout(done, ms));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const identifierOf = run => BUNDLE_ID + '.verify-' + run;

function paths(run) {
  const dir = join(VERIFY, run), scratch = join(dir, 'scratch'), evidence = join(dir, 'evidence'), copy = layout(homedir(), identifierOf(run));
  return { scratch, evidence, seed: join(scratch, 'seed'), launch: join(scratch, 'app.json'), transcript: join(evidence, 'transcript.log'), copy,
    channel: join(copy.containerData, 'tmp', 'verify'), tasks: copy.folder };
}

const PAGE = String.raw`
const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[hidden], [inert]'); };
const IMPLICIT = { BUTTON: 'button', TEXTAREA: 'textbox', SELECT: 'combobox', H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading', LI: 'listitem', UL: 'list', OL: 'list', NAV: 'navigation', MAIN: 'main', DIALOG: 'dialog', FORM: 'form', P: 'paragraph', IMG: 'img' };
const INPUTS = { checkbox: 'checkbox', radio: 'radio', button: 'button', submit: 'button', range: 'slider' };
const NAMED_BY_TEXT = ['button', 'link', 'heading', 'checkbox', 'radio', 'tab', 'menuitem', 'option', 'switch'];
const roleOf = el => el.getAttribute('role') || (el.tagName === 'INPUT' ? INPUTS[el.type] || (el.getAttribute('list') ? 'combobox' : 'textbox') : el.tagName === 'A' ? (el.hasAttribute('href') ? 'link' : null) : IMPLICIT[el.tagName] || null);
const textOf = el => (el.innerText ?? el.textContent ?? '').trim().replace(/\s+/g, ' ');
const nameOf = el => {
  const by = el.getAttribute('aria-labelledby');
  if (by) return by.split(/\s+/).map(id => document.getElementById(id)).filter(Boolean).map(textOf).join(' ').trim();
  if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').trim();
  if (el.labels && el.labels.length) return [...el.labels].map(textOf).join(' ');
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return el.getAttribute('placeholder') || el.getAttribute('title') || '';
  return NAMED_BY_TEXT.includes(roleOf(el)) ? textOf(el) || el.getAttribute('title') || '' : '';
};
const editable = el => Boolean(el) && ((el.tagName === 'INPUT' && !INPUTS[el.type]) || el.tagName === 'TEXTAREA' || el.isContentEditable);
const say = el => (roleOf(el) || el.tagName.toLowerCase()) + (nameOf(el) ? ' ' + JSON.stringify(nameOf(el)) : '');
const find = t => {
  const all = t.selector !== undefined ? [...document.querySelectorAll(t.selector)]
    : t.text !== undefined ? [...document.querySelectorAll('body *')].filter(el => textOf(el) === t.text && ![...el.children].some(child => textOf(child) === t.text))
    : [...document.querySelectorAll('body *')].filter(el => roleOf(el) === t.role && (t.name === undefined || nameOf(el) === t.name));
  return all.filter(visible);
};
const one = t => {
  const found = find(t);
  if (!found.length) throw new Error('REFUSED nothing visible matches the target');
  if (t.nth === undefined && found.length > 1) throw new Error('REFUSED ' + found.length + ' elements match the target: add --nth <n>');
  const el = found[(t.nth ?? 1) - 1];
  if (!el) throw new Error('REFUSED --nth ' + t.nth + ' is past the ' + found.length + ' element(s) that match');
  return el;
};
const press = (el, times) => {
  el.scrollIntoView({ block: 'nearest' });
  const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y);
  if (!top || !(el.contains(top) || top.contains(el))) throw new Error('REFUSED ' + say(el) + ' is covered at its centre by ' + (top ? say(top) : 'nothing in the page') + ', so a click would not reach it');
  const target = el.contains(top) ? top : el;
  for (let n = 1; n <= times; n++) {
    const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: 1, detail: n };
    target.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    const down = target.dispatchEvent(new MouseEvent('mousedown', init));
    const takes = target.closest('input, textarea, select, button, a[href], [tabindex], [contenteditable=""], [contenteditable="true"]');
    if (down) { if (takes) takes.focus(); else if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); }
    target.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    target.dispatchEvent(new MouseEvent('mouseup', { ...init, buttons: 0 }));
    target.dispatchEvent(new MouseEvent('click', { ...init, buttons: 0 }));
    if (n === 2) target.dispatchEvent(new MouseEvent('dblclick', { ...init, buttons: 0 }));
  }
  return Math.round(x) + ',' + Math.round(y);
};
const key = (name, mods) => {
  const target = document.activeElement || document.body;
  const init = { key: name === 'Space' ? ' ' : name, code: name.length === 1 ? (/[a-z]/i.test(name) ? 'Key' + name.toUpperCase() : '') : name, bubbles: true, cancelable: true, composed: true,
    metaKey: mods.includes('meta'), ctrlKey: mods.includes('ctrl'), altKey: mods.includes('alt'), shiftKey: mods.includes('shift') };
  const went = target.dispatchEvent(new KeyboardEvent('keydown', init)), now = document.activeElement || document.body, chord = init.metaKey || init.ctrlKey || init.altKey;
  if (went) {
    if (name.length === 1 && !chord && editable(now)) document.execCommand('insertText', false, name);
    else if (name === 'a' && init.metaKey && editable(now)) document.execCommand('selectAll');
    else if (name === 'Space' && editable(now)) document.execCommand('insertText', false, ' ');
    else if (name === 'Backspace' && editable(now)) document.execCommand('delete');
    else if (name === 'Delete' && editable(now)) document.execCommand('forwardDelete');
    else if (name === 'Enter' && now.tagName === 'TEXTAREA' && !chord) document.execCommand('insertLineBreak');
    else if (name === 'Enter' && now.tagName === 'INPUT' && !INPUTS[now.type] && now.form) now.form.requestSubmit();
    else if ((name === 'Enter' || name === 'Space') && ['button', 'link', 'checkbox', 'radio'].includes(roleOf(now)) && !chord) now.click();
    else if (name === 'Tab') {
      const stops = [...document.querySelectorAll('input, textarea, select, button, a[href], [tabindex]')].filter(el => visible(el) && !el.disabled && el.tabIndex >= 0);
      const next = stops[(stops.indexOf(now) + (init.shiftKey ? -1 : 1) + stops.length) % stops.length];
      if (next) next.focus();
    }
  }
  (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keyup', init));
  return say(target);
};
const outline = () => {
  const lines = [];
  const walk = (el, depth, named) => {
    for (const child of el.children) {
      if (!visible(child)) continue;
      const role = roleOf(child), name = role ? nameOf(child) : '';
      if (role) {
        const marks = [editable(child) || child.tagName === 'SELECT' ? 'value=' + JSON.stringify(child.value ?? child.innerText) : null, child.type === 'checkbox' || child.type === 'radio' ? 'checked=' + child.checked : null,
          child.getAttribute('aria-checked') ? 'checked=' + child.getAttribute('aria-checked') : null, child === document.activeElement ? 'focused' : null, child.disabled ? 'disabled' : null].filter(Boolean);
        lines.push('  '.repeat(depth) + role + (name ? ' ' + JSON.stringify(name) : '') + (marks.length ? ' [' + marks.join(', ') + ']' : ''));
      }
      const own = [...child.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent.trim()).filter(Boolean).join(' ');
      const said = name || named;
      if (own && !said.includes(own)) lines.push('  '.repeat(role ? depth + 1 : depth) + 'text ' + JSON.stringify(own));
      walk(child, role ? depth + 1 : depth, said);
    }
  };
  walk(document.body, 0, '');
  return { title: document.title, focus: document.activeElement && document.activeElement !== document.body ? say(document.activeElement) : null, lines };
};
`;

const FLAGS = { run: 'value', window: 'value', role: 'value', name: 'value', selector: 'value', text: 'value', nth: 'value', value: 'value', mod: 'value', timeout: 'value', save: 'value',
  inbox: 'value', tasks: 'bool-or-value', trash: 'bool-or-value', double: 'bool', gone: 'bool', path: 'bool' };
const ARGS = { build: 0, launch: 0, doctor: 0, cleanup: 0, click: 0, fill: 0, type: 1, press: 1, wait: 0, text: 0, menu: 1, refocus: 0, windows: 0, snapshot: 0, screenshot: 1, file: 0 };

function parse(argv) {
  const [command, ...rest] = argv, flags = {}, args = [];
  if (!command || command === 'help' || command === '--help') { console.log(usage('').message.trim()); process.exit(0); }
  if (!(command in ARGS)) throw usage('unknown command "' + command + '"');
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i];
    if (!word.startsWith('--')) { args.push(word); continue; }
    const name = word.slice(2), kind = FLAGS[name];
    if (!kind) throw usage(command + ' has no flag ' + word);
    const takesValue = kind === 'value' || (kind === 'bool-or-value' && command === 'launch');
    if (!takesValue) flags[name] = true;
    else if (++i < rest.length) flags[name] = rest[i];
    else throw usage(word + ' needs a value');
  }
  if (args.length !== ARGS[command]) throw usage(command + ' takes ' + ARGS[command] + ' argument(s), got ' + args.length + '. Quote text that has spaces.');
  const run = flags.run ?? process.env.VERIFY_RUN ?? 'app';
  if (!/^[A-Za-z0-9-]{1,30}$/.test(run)) throw usage('run id "' + run + '" must be 1 to 30 letters, digits or -: it becomes part of the app\'s identifier');
  if (flags.window !== undefined && !WINDOWS.includes(flags.window)) throw usage('--window is ' + WINDOWS.join(', '));
  if (flags.nth !== undefined && !(Number.isInteger(Number(flags.nth)) && Number(flags.nth) >= 1)) throw usage('--nth is a whole number from 1');
  if (['click', 'fill', 'wait', 'text'].includes(command)) targetOf(flags);
  return { command, run, flags, args };
}

function targetOf(flags) {
  const kinds = ['role', 'selector', 'text'].filter(kind => flags[kind] !== undefined);
  if (kinds.length !== 1) throw usage('name the target with exactly one of --role [--name], --selector or --text');
  if (flags.name !== undefined && !flags.role) throw usage('--name needs --role');
  return { role: flags.role, name: flags.name, selector: flags.selector, text: flags.text, ...(flags.nth !== undefined && { nth: Number(flags.nth) }) };
}
const describe = t => (t.role ? t.role + (t.name !== undefined ? ' "' + t.name + '"' : '') : t.selector ?? 'text "' + t.text + '"');

function launched(p, run) {
  if (!fs.existsSync(p.launch)) throw new Refusal('run "' + run + '" is not launched. Run `build --run ' + run + '` once, then `launch --run ' + run + '`.');
  return JSON.parse(fs.readFileSync(p.launch, 'utf8'));
}

let asked = 0;
async function channel(p, request, limit = ANSWER_MS) {
  const id = String(Date.now()).padStart(14, '0') + '-' + process.pid + '-' + (asked += 1);
  const waiting = join(p.channel, 'in', id + '.json'), answer = join(p.channel, 'out', id + '.json');
  if (!fs.existsSync(join(p.channel, 'in'))) throw new Refusal('the app has opened no verification channel at ' + p.channel + '. It was built without `--features verify`, or it is not running: run `doctor`.');
  fs.writeFileSync(join(p.channel, 'in', '.' + id + '.tmp'), JSON.stringify({ id, ...request }));
  fs.renameSync(join(p.channel, 'in', '.' + id + '.tmp'), waiting);
  for (const end = Date.now() + limit; !fs.existsSync(answer); await sleep(15)) {
    if (Date.now() > end) { fs.rmSync(waiting, { force: true }); throw new Refusal('the app did not answer `' + request.op + '` within ' + limit + ' ms. Run `doctor`.'); }
  }
  const read = JSON.parse(fs.readFileSync(answer, 'utf8'));
  fs.rmSync(answer, { force: true });
  if (read.ok) return read.value;
  const refused = String(read.error).match(/REFUSED (.*?)(?: \| |$)/);
  if (refused) throw new Refusal(refused[1]);
  throw new Refusal(/no window named/.test(read.error) ? read.error + '. Open it with `menu ' + (request.window ?? 'settings') + '` first.' : 'in the app: ' + read.error);
}
const page = (p, flags, body) => channel(p, { op: 'eval', window: flags.window ?? 'main', script: PAGE + body });
// The driver sets the deadline, 1 s before it stops waiting for the answer. A step that gets the keyboard, or starts,
// after that does nothing: the driver may already have reported it as failed.
const KEY_WAIT_MS = ANSWER_MS - 1000;
const WAIT_FOR_KEY = `const waitForKey = async until => {
  for (;;) {
    if (Date.now() >= until) throw new Error('REFUSED the window did not take the keyboard in time, so the step did nothing');
    if (document.hasFocus()) return;
    await new Promise(done => setTimeout(done, 5));
  }
};
`;
const input = (p, flags, body) => channel(p, { op: 'eval', takes_key: true, window: flags.window ?? 'main', script: PAGE + WAIT_FOR_KEY + 'await waitForKey(' + (Date.now() + KEY_WAIT_MS) + '); ' + body });
const DRAWN = 'return document.querySelectorAll("body *").length;';
const windowWord = flags => (flags.window && flags.window !== 'main' ? ' in the ' + flags.window + ' window' : '');

function fileOf(p, flags) {
  const given = ['tasks', 'trash', 'name'].filter(flag => flags[flag] !== undefined);
  if (given.length > 1) throw usage('file takes one of --tasks, --trash or --name <path>');
  const name = flags.name ?? (flags.tasks ? 'Tasks.md' : flags.trash ? 'Trash.md' : 'Inbox.md'), source = resolve(p.tasks, name);
  if (!source.startsWith(p.tasks + '/')) throw usage('--name is a path inside the task folder, such as Work/Acme.md');
  return { name, source };
}
function evidence(p, name, suffix) {
  if (!/^[A-Za-z0-9._-]+$/.test(name ?? '')) throw usage('an evidence name is letters, digits, ".", "-" and "_"; got "' + name + '"');
  const file = join(p.evidence, name + suffix);
  if (fs.existsSync(file)) throw new Refusal(file + ' already exists. Evidence is never overwritten: use another name.');
  return file;
}
const fileLine = (p, name) => { const file = join(p.tasks, name); return name + ': ' + (fs.existsSync(file) ? fs.statSync(file).size + ' bytes, sha256 ' + sha(fs.readFileSync(file)).slice(0, 12) : 'absent'); };
const windowLine = w => w.label + ' "' + w.title + '" ' + Math.round(w.width / w.scale) + ' x ' + Math.round(w.height / w.scale) + ' pt' + (w.visible ? '' : ', hidden') + (w.focused ? ', focused' : '');

const commands = {
  async build({ run }) {
    const identifier = identifierOf(run);
    const built = spawnSync('pnpm', ['--filter', '@plaintask/desktop', 'app', '--features', 'verify', '--config', JSON.stringify({ identifier, bundle: { macOS: { infoPlist: HEADLESS_PLIST } } })], { cwd: ROOT, stdio: ['ignore', process.stderr, process.stderr] });
    if (built.status !== 0) throw new Refusal('the build failed with exit ' + built.status);
    const binary = fs.readFileSync(join(BUILT_APP, 'Contents/MacOS/plaintask'));
    if (!binary.includes(VERIFY_CHANNEL_MARK)) throw new Refusal('the build has no verification channel: ' + VERIFY_CHANNEL_MARK + ' is not in its binary');
    console.log(['built: ' + BUILT_APP, 'identifier: ' + identifier, 'binary: sha256 ' + sha(binary).slice(0, 12) + ', with the verification channel',
      'target/ now holds a test build. Before a release build, build again without --features and --config.', 'next: launch --run ' + run].join('\n'));
    return 'built ' + identifier;
  },

  async launch({ run, flags }, p) {
    if (fs.existsSync(p.scratch)) throw new Refusal('run "' + run + '" already has scratch state at ' + p.scratch + '. Run `cleanup --run ' + run + '` first, or pick another --run id.');
    const identifier = identifierOf(run), plist = join(BUILT_APP, 'Contents/Info.plist');
    const built = fs.existsSync(plist) ? plistString(fs.readFileSync(plist, 'utf8'), 'CFBundleIdentifier') : null;
    if (built !== identifier) throw new Refusal('the build in target/ is ' + (built ?? 'missing') + ', not ' + identifier + '. Run `build --run ' + run + '` first.');
    const binary = fs.readFileSync(join(BUILT_APP, 'Contents/MacOS/plaintask'));
    if (!binary.includes(VERIFY_CHANNEL_MARK)) throw new Refusal('the build in target/ has no verification channel. Run `build --run ' + run + '`.');
    if (!/<key>LSBackgroundOnly<\/key>\s*<true\/>/.test(fs.readFileSync(plist, 'utf8'))) throw new Refusal('the build in target/ is not headless: it would open on the person\'s screen. Run `build --run ' + run + '`.');
    fs.mkdirSync(p.seed, { recursive: true });
    fs.mkdirSync(p.evidence, { recursive: true });
    fs.writeFileSync(join(p.seed, 'Inbox.md'), flags.inbox ? fs.readFileSync(resolve(flags.inbox)) : SEED);
    for (const [flag, name] of [['tasks', 'Tasks.md'], ['trash', 'Trash.md']]) if (flags[flag]) fs.writeFileSync(join(p.seed, name), fs.readFileSync(resolve(flags[flag])));
    const seeds = fs.readdirSync(p.seed).map(name => join(p.seed, name));
    const started = spawnSync(process.execPath, [TEST_COPY, 'start', '--app', BUILT_APP, '--env', 'PLAINTASK_VERIFY=' + p.channel, ...seeds], { encoding: 'utf8' });
    if (started.status !== 0) { fs.rmSync(p.scratch, { recursive: true, force: true }); throw new Refusal('the copy did not start:\n' + started.stderr.trim()); }
    const git = (...args) => { try { return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim(); } catch { return ''; } };
    fs.writeFileSync(p.launch, JSON.stringify({ run, identifier, folder: p.tasks, channel: p.channel, binary: sha(binary).slice(0, 12), commit: git('rev-parse', '--short', 'HEAD'), startedAt: Date.now() }, null, 2));
    let open = [];
    for (const end = Date.now() + START_MS; ; await sleep(100)) {
      open = fs.existsSync(join(p.channel, 'in')) ? await channel(p, { op: 'windows' }).catch(() => []) : [];
      if (open.some(w => w.label === 'main' && w.visible) && (await page(p, {}, DRAWN).catch(() => 0)) > 10) break;
      if (Date.now() > end) throw new Refusal('the app started, and its main window did not show its page within ' + START_MS + ' ms. Its output is in ' + p.copy.log + '. Run `cleanup --run ' + run + '`.');
    }
    console.log(['run: ' + run, 'app: ' + identifier + ', binary sha256 ' + sha(binary).slice(0, 12) + ' at git ' + git('rev-parse', '--short', 'HEAD'), 'folder: ' + p.tasks,
      ...['Inbox.md', 'Tasks.md', 'Trash.md'].map(name => fileLine(p, name)), 'windows: ' + open.map(windowLine).join('; '), 'evidence: ' + p.evidence, 'ready: the main window is showing its page'].join('\n'));
    return 'launched ' + identifier;
  },

  async doctor({ run }, p) {
    const info = launched(p, run), lines = [];
    let bad = 0;
    const check = (ok, text) => { lines.push((ok ? 'ok    ' : 'FAIL  ') + text); if (!ok) bad += 1; };
    const listed = spawnSync('lsappinfo', ['find', 'bundleid=' + info.identifier], { encoding: 'utf8' }).stdout.trim();
    check(listed !== '', 'an app runs under ' + info.identifier);
    const type = spawnSync('lsappinfo', ['info', '-only', 'ApplicationType', '-app', info.identifier], { encoding: 'utf8' }).stdout.trim();
    check(type.includes('"BackgroundOnly"'), 'the app is headless, and macOS lists it as ' + (type || 'nothing'));
    const open = await channel(p, { op: 'windows' }, 3000).catch(() => null);
    check(open !== null, 'the verification channel answers at ' + p.channel);
    check(Boolean(open?.some(w => w.label === 'main' && w.visible)), 'the main window is showing' + (open ? ': ' + open.map(windowLine).join('; ') : ''));
    const drawn = open ? await page(p, {}, DRAWN).catch(() => 0) : 0;
    check(drawn > 10, 'the main window\'s page drew ' + drawn + ' elements');
    check(fs.existsSync(p.tasks), 'the task folder is at ' + p.tasks);
    const signed = spawnSync('codesign', ['-d', '--entitlements', '-', '--xml', p.copy.app], { encoding: 'utf8' }).stdout;
    check(/com\.apple\.security\.app-sandbox<\/key>\s*<true\/>/.test(signed), 'the copy is signed with the App Sandbox');
    lines.push('      build binary sha256 ' + info.binary + ' at git ' + info.commit, '      app output ' + p.copy.log, '      evidence ' + p.evidence, bad ? 'NOT HEALTHY: ' + bad + ' check(s) failed. Run cleanup, then launch.' : 'healthy');
    console.log(lines.join('\n'));
    if (bad) throw new Refusal('', 1);
    return 'healthy';
  },

  async cleanup({ run }, p) {
    const identifier = identifierOf(run);
    if (fs.existsSync(p.copy.log) && fs.existsSync(p.evidence)) fs.copyFileSync(p.copy.log, join(p.evidence, 'app-output.log'));
    if (fs.existsSync(p.copy.copyDir)) {
      const stopped = spawnSync(process.execPath, [TEST_COPY, 'stop', identifier], { encoding: 'utf8' });
      if (stopped.status !== 0) throw new Refusal('could not stop the copy:\n' + stopped.stderr.trim());
      console.log('stopped the copy under ' + identifier + ' and deleted it and its container');
    } else console.log('no copy under ' + identifier + ' is on this Mac: nothing to stop');
    fs.rmSync(p.scratch, { recursive: true, force: true });
    const kept = fs.existsSync(p.evidence) ? fs.readdirSync(p.evidence).sort() : [];
    console.log('evidence kept: ' + p.evidence + (kept.length ? '\n' + kept.map(name => '  ' + name).join('\n') : ' (empty)'));
    return 'cleaned up';
  },

  async click({ flags }, p) {
    const target = targetOf(flags);
    const at = await input(p, flags, 'return press(one(' + JSON.stringify(target) + '), ' + (flags.double ? 2 : 1) + ');');
    return (flags.double ? 'double-clicked ' : 'clicked ') + describe(target) + ' at ' + at + windowWord(flags);
  },
  async fill({ flags }, p) {
    if (flags.value === undefined) throw usage('fill needs --value <text>');
    const target = targetOf(flags);
    await input(p, flags, 'const el = one(' + JSON.stringify(target) + '); press(el, 1); if (document.activeElement !== el || !editable(el)) throw new Error("REFUSED " + say(el) + " did not take the keyboard when clicked, so it is not a field a person can type in");' +
      ' if (el.select) el.select(); else document.execCommand("selectAll"); document.execCommand(' + (flags.value ? '"insertText", false, ' + JSON.stringify(flags.value) : '"delete"') + '); return true;');
    return 'filled ' + describe(target) + ' with ' + JSON.stringify(flags.value) + windowWord(flags);
  },
  async type({ flags, args: [text] }, p) {
    const into = await input(p, flags, 'const into = say(document.activeElement || document.body); for (const char of ' + JSON.stringify([...text]) + ') key(char, []); return into;');
    return 'typed ' + JSON.stringify(text) + ' with the keyboard in ' + into + windowWord(flags);
  },
  async press({ flags, args: [name] }, p) {
    const mods = (flags.mod ?? '').split(',').filter(Boolean);
    for (const mod of mods) if (!['meta', 'ctrl', 'alt', 'shift'].includes(mod)) throw usage('unknown modifier "' + mod + '". Use meta, ctrl, alt or shift.');
    if (!KEYS[name] && [...name].length !== 1) throw usage('unknown key "' + name + '". Use ' + Object.keys(KEYS).join(', ') + ', or one character.');
    const into = await input(p, flags, 'return key(' + JSON.stringify(name) + ', ' + JSON.stringify(mods) + ');');
    return 'pressed ' + (mods.length ? mods.join('+') + '+' : '') + name + ' with the keyboard in ' + into + windowWord(flags);
  },
  async wait({ flags }, p) {
    const target = targetOf(flags), limit = flags.timeout === undefined ? 10000 : Number(flags.timeout), started = Date.now(), nth = target.nth ?? 1;
    if (!Number.isFinite(limit) || limit < 0) throw usage('--timeout is a number of ms');
    for (;; await sleep(50)) {
      const count = await page(p, flags, 'return find(' + JSON.stringify(target) + ').length;');
      if (flags.gone ? count < nth : count >= nth) return (flags.gone ? 'gone' : 'found') + ' after ' + (Date.now() - started) + ' ms: ' + describe(target) + windowWord(flags);
      if (Date.now() - started > limit) throw new Refusal(describe(target) + (flags.gone ? ' was still there' : ' did not appear') + ' after ' + limit + ' ms' + windowWord(flags));
    }
  },
  async text({ flags }, p) {
    const target = targetOf(flags);
    const texts = await page(p, flags, 'return find(' + JSON.stringify(target) + ').map(el => el.tagName === "INPUT" || el.tagName === "TEXTAREA" ? el.value : textOf(el));');
    if (!texts.length) throw new Refusal('nothing visible matches ' + describe(target) + windowWord(flags));
    console.log(texts.join('\n'));
    return 'read ' + texts.length + ' element(s) matching ' + describe(target) + windowWord(flags);
  },
  async menu({ args: [item] }, p) {
    if (!['settings', 'about'].includes(item)) throw usage('menu takes settings or about. Check for Updates… and the task menu are native: use the checking-desktop-app skill.');
    await channel(p, { op: 'menu', menu: item });
    for (const end = Date.now() + ANSWER_MS; ; await sleep(50)) {
      const open = await channel(p, { op: 'windows' });
      const shown = open.find(w => w.label === item && w.visible);
      if (shown && (await page(p, { window: item }, 'return document.readyState === "complete" && document.querySelectorAll("body *").length > 3;').catch(() => false))) return 'picked ' + (item === 'settings' ? 'Settings…' : 'About Plaintask') + ' in the app menu: ' + windowLine(shown);
      if (Date.now() > end) throw new Refusal('the ' + item + ' window did not open and draw within ' + ANSWER_MS + ' ms');
    }
  },
  async refocus({ flags }, p) {
    await input(p, flags, 'window.dispatchEvent(new Event("blur")); window.dispatchEvent(new Event("focus")); return true;');
    return 'sent blur and focus' + windowWord(flags);
  },
  async windows(_, p) {
    const open = await channel(p, { op: 'windows' });
    console.log(open.map(windowLine).join('\n'));
    return open.length + ' window(s) open';
  },
  async snapshot({ run, flags }, p) {
    const info = launched(p, run), file = flags.save === undefined ? null : evidence(p, flags.save, '.snapshot.txt');
    const open = await channel(p, { op: 'windows' }), seen = await page(p, flags, 'return outline();');
    const out = ['run: ' + run, 'app: ' + info.identifier + ', binary sha256 ' + info.binary + ' at git ' + info.commit, 'windows: ' + open.map(windowLine).join('; '), 'window: ' + (flags.window ?? 'main') + ' "' + seen.title + '"',
      'folder: ' + p.tasks + (fs.existsSync(p.tasks) ? '' : ' (gone)'), ...['Inbox.md', 'Tasks.md', 'Trash.md'].map(name => fileLine(p, name)), 'focus: ' + (seen.focus ?? 'the document, no element'),
      '--- page outline: roles and names worked out in the page, not by macOS ---', ...seen.lines].join('\n');
    if (file) fs.writeFileSync(file, out + '\n');
    console.log(out + (file ? '\nsaved: ' + file : ''));
    return 'snapshot' + (file ? ' saved to ' + file : '');
  },
  async screenshot({ flags, args: [name] }, p) {
    const file = evidence(p, name, '.png');
    const taken = await channel(p, { op: 'shot', window: flags.window ?? 'main' });
    const bytes = fs.readFileSync(taken.png);
    fs.rmSync(taken.png, { force: true });
    if (bytes.length < 1000 || bytes.readUInt32BE(0) !== 0x89504e47) throw new Refusal('WKWebView gave ' + bytes.length + ' bytes that are not a PNG picture');
    fs.writeFileSync(file, bytes);
    console.log('saved: ' + file + ' (' + bytes.readUInt32BE(16) + ' x ' + bytes.readUInt32BE(20) + ' px, WKWebView\'s picture of the ' + (flags.window ?? 'main') + ' window\'s page)');
    return 'saved ' + file;
  },
  async file({ flags }, p) {
    const { name, source } = fileOf(p, flags);
    if (flags.path) { console.log(source); return 'path of ' + name; }
    if (!fs.existsSync(source)) throw new Refusal(name + ' is absent from ' + p.tasks, 3);
    if (flags.save === undefined) { process.stdout.write(fs.readFileSync(source)); return null; }
    const file = evidence(p, flags.save, '.' + name.replaceAll('/', '-'));
    fs.copyFileSync(source, file);
    console.log('saved: ' + file + ' (' + fs.statSync(file).size + ' bytes, sha256 ' + sha(fs.readFileSync(file)).slice(0, 12) + ')');
    return 'saved ' + file;
  },
};

const QUIET = ['doctor', 'windows', 'snapshot', 'screenshot', 'file', 'text', 'build', 'launch', 'cleanup'];

try {
  const asked = parse(process.argv.slice(2)), p = paths(asked.run);
  const record = line => { if (fs.existsSync(p.evidence)) fs.appendFileSync(p.transcript, new Date().toISOString() + '  ' + line + '\n'); };
  const words = asked.command + ' ' + JSON.stringify({ ...asked.flags, ...(asked.args.length && { args: asked.args }) });
  if (!['build', 'launch', 'cleanup'].includes(asked.command)) launched(p, asked.run);
  try {
    const done = await commands[asked.command](asked, p);
    if (done !== null) record('agent  ' + words + ' -> ' + done);
    if (done !== null && !QUIET.includes(asked.command)) console.log(done);
  } catch (error) {
    record('agent  ' + words + ' -> FAILED: ' + String(error.message).split('\n')[0]);
    throw error;
  }
} catch (error) {
  if (!(error instanceof Refusal)) throw error;
  if (error.message) console.error(error.message);
  process.exit(error.code);
}
