import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(process.argv[2] ?? '.');
const base = process.env.VERIFY_BASE_REF ?? 'origin/codex/audit-card-identity';
const verifier = '.claude/skills/verify-change/scripts/verify.mjs';
const driver = '.claude/skills/verify-desktop/scripts/control-desktop.mjs';
const run = 'fields289';
const fixture = '.verify/fields289-fixtures';
mkdirSync(join(repo, fixture), { recursive: true });
const date = offset => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const today = date(0), next = date(7), due = date(14);
const neighbor = `- [ ] Pay rent when:${today} due:${due}\n  Neighbor note\n`;
const before = `- [ ] Pay rent when:${today} due:${due}\n  Edited task note\n` + neighbor;
const saved = `- [ ] Pay rent when:${next}\n  Edited task note\n` + neighbor;
const undone = `- [ ] Pay rent when:${next} due:${due}\n  Edited task note\n` + neighbor;

function command(script, args, allowed = [0]) {
  console.log('>', process.execPath, script, ...args);
  const result = spawnSync(process.execPath, [script, ...args], { cwd: repo, encoding: 'utf8', maxBuffer: 2 ** 22 });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  assert.ok(allowed.includes(result.status), `${script} exited ${result.status}`);
  return result.stdout;
}
const verify = (action, args = [], allowed) => command(verifier, [action, '--base', base, '--run', run, ...args], allowed);
async function waitForBytes(path, expected) {
  const end = Date.now() + 10000;
  while (readFileSync(path, 'utf8') !== expected && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(readFileSync(path, 'utf8'), expected);
}

// Doctor passed in the signing checkout; this disposable runner performs no Git mutations.
verify('plan');
for (const kind of ['desktop', 'mobile']) {
  const surface = kind + '-page', id = run + '-' + kind;
  const drive = (action, args = []) => command(driver, [action, '--run', id, ...args]);
  const claim = (name, text, expected, flag = '--tasks') => {
    const expectedPath = `${fixture}/${kind}-${name}.md`;
    const shell = `node ${driver} file --run ${id} ${flag} | cmp - ${expectedPath}`;
    // Check the assertion itself against deliberately wrong expected bytes, then restore its real oracle.
    writeFileSync(join(repo, expectedPath), expected + 'EXPECTED-BYTES-PROBE\n');
    verify('assert', ['--surface', surface, text, '--', shell], [1]);
    writeFileSync(join(repo, expectedPath), expected);
    verify('assert', ['--surface', surface, text, '--', shell]);
  };
  try {
    verify('up', ['--surface', surface]);
    const tasksPath = drive('file', ['--tasks', '--path']).trim();
    const inboxPath = drive('file', ['--path']).trim();
    const trashPath = drive('file', ['--trash', '--path']).trim();
    writeFileSync(tasksPath, before);
    writeFileSync(inboxPath, '');
    writeFileSync(trashPath, '');
    drive('refocus');
    drive('click', ['--selector', kind === 'desktop' ? '.app__side [data-view="today"]' : '.pt-tab[data-view="today"]']);
    drive('wait', ['--selector', '[data-list] .pt-task__title']);
    drive('snapshot', ['--save', 'before-card-fields']);
    drive('click', ['--selector', '[data-list] .pt-task__title', '--nth', '1', ...(kind === 'desktop' ? ['--double'] : [])]);
    drive('wait', ['--selector', '.app__rename']);
    drive('fill', ['--selector', '.app__rename', '--value', `Pay rent when:${next}`]);
    drive('click', ['--role', 'button', '--name', 'Remove due day']);
    drive('wait', ['--selector', '[data-overwrite][open]']);
    drive('click', ['--selector', '[data-overwrite] .pt-btn--ghost']);
    claim('cancel', 'Cancel keeps the typed plan and due removal unsaved, including the same-title neighbor', before);
    drive('wait', ['--selector', '.app__rename']);
    drive('click', ['--role', 'button', '--name', 'Remove due day']);
    drive('wait', ['--selector', '[data-overwrite][open]']);
    drive('click', ['--selector', '[data-overwrite] .pt-btn--primary']);
    await waitForBytes(tasksPath, saved);
    drive('wait', ['--role', 'button', '--name', 'Undo']);
    claim('saved', 'Confirm saves the new plan and removes the due day on the moved task, preserving neighboring bytes', saved);
    drive('click', ['--role', 'button', '--name', 'Undo']);
    await waitForBytes(tasksPath, undone);
    claim('undo', 'Undo restores the due day on the renamed task while keeping its new plan and neighboring bytes', undone);
    claim('inbox', 'The card edit and Undo leave Inbox.md empty', '', '');
    claim('trash', 'The card edit and Undo leave Trash.md empty', '', '--trash');
    drive('snapshot', ['--save', 'after-card-fields-undo']);
    drive('file', ['--tasks', '--save', 'after-card-fields-undo']);
  } finally {
    verify('down');
  }
}
console.log('Desktop and shared mobile card-field claims recorded; both drivers stopped.');
