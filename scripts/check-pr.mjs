#!/usr/bin/env node
// check-pr.mjs - the pull request rules, checked by the `Pull request` workflow.
//   node scripts/check-pr.mjs --number <N> --base <ref> --head-ref <branch> < body.md
// Reads the PR body on stdin and the files changed between <base> and HEAD from git.
// Exit 0: the PR keeps every rule. 1: it breaks one; each line on stderr says what to change. 2: usage error.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** Paths whose change can alter what a person sees, so the PR shows it or says why not (the pr-ui-evidence skill).
 *  packages/design-system is the UI package (there is no packages/ui). tokens.css sits with tokens.json.
 *  .tsx and .jsx sit with .ts so a later component file counts. A .css file outside these trees does not. */
export const UI_PATHS = [
  /^apps\/desktop\/src\/.*\.(html|css|ts|tsx|jsx)$/, /^apps\/mobile\/src\//, /^packages\/design-system\/(components\/|tokens\.(json|css)$|assets\/)/,
  // The native layer draws too: window settings, icons, menus, the Dock badge, About, Settings and the update dialog.
  /^apps\/(desktop|mobile)\/src-tauri\/(tauri\.conf\.json$|icons\/)/, /^apps\/desktop\/src-tauri\/src\/(main|about|settings|update)\.rs$/,
];
const FOOTER = /^(Claude Code|Codex) session: \S+$/;
// Lines a harness or bot may append after the footer when it posts the body: a rule and an attribution line.
const TRAILER = /^(---|_?Generated (by|with) .*|🤖 Generated with .*)$/;
const UNCHECKED = /^\s*[-*] \[ \]/m;
const EVIDENCE = /!\[[^\]]*\]\(https?:\/\/[^)]+\)|<img\s[^>]*src="https?:|<video\s[^>]*src="https?:|https?:\/\/\S+\.mp4\b|https:\/\/github\.com\/user-attachments\//i;
const MIN_REASON = 20; // a few words, matching the old "No UI evidence:" bar, so "x" is not a reason

/** Text under the first "## Visual evidence" heading, up to the next h2. Null when that heading is absent. */
function visualEvidenceSection(body) {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex(line => /^## Visual evidence\b/.test(line));
  if (start === -1) return null;
  const next = lines.findIndex((line, index) => index > start && /^## /.test(line));
  return lines.slice(start + 1, next === -1 ? lines.length : next).join('\n');
}

/** Words written with a ticked "N/A: no UI change" box inside the section. Null when that box is not ticked. */
function naReason(section) {
  if (section === null) return null;
  const ticked = /^\s*[-*] \[[xX]\][ \t]+N\/A: no UI change\b(.*)$/m.exec(section);
  if (!ticked) return null;
  const sameLine = ticked[1].replace(/^[\s.:;—–-]+/, '').trim();
  const reasonLine = /^[ \t]*Reason:[ \t]*(.*)$/m.exec(section);
  return [sameLine, (reasonLine?.[1] ?? '').trim()].filter(Boolean).join(' ');
}

/** An agent wrote the PR: its branch is one an agent harness names, or its body carries an agent's attribution. */
export const isAgent = (headRef, body) => /^(claude|codex)\//.test(headRef) || /Generated (with|by) \[?(Claude Code|Codex)|claude\.ai\/code\/session_|^(Claude Code|Codex) session: /m.test(body);

/** The problems with a PR, each one line saying what to change. `added` maps a changed CHANGELOG.md to its added lines. */
export function problems({ body, number, changed, added = {}, agent = true, onMain = () => false }) {
  const found = [];
  const lines = body.replace(/\r\n/g, '\n').trimEnd().split('\n');
  while (lines.length > 0 && (lines.at(-1).trim() === '' || TRAILER.test(lines.at(-1).trim()))) lines.pop();
  if (agent && !FOOTER.test(lines.at(-1) ?? '')) {
    found.push('end the body with the agent session footer: pipe it through node .claude/skills/pr-session-footer/session-footer.mjs');
  }
  if (UNCHECKED.test(body)) {
    found.push('an unchecked "- [ ]" box blocks merging: check it once done, or write a known miss or a deferred step as a plain bullet');
  }
  const section = visualEvidenceSection(body);
  const evidence = section !== null && EVIDENCE.test(section);
  const reason = naReason(section);
  const accepted = reason !== null && reason.length >= MIN_REASON;
  if (reason !== null && !accepted) {
    found.push('the ticked "N/A: no UI change" box needs a reason of a few words (a placeholder is not a reason)');
  }
  const ui = changed.filter(path => !path.endsWith('.md') && UI_PATHS.some(re => re.test(path)));
  // One picture or one video passes this check: it cannot tell a still from a flow. The pr-ui-evidence
  // skill still requires before/after screenshots, and a demo screencast for an interaction or an animation.
  if (ui.length > 0 && !evidence && !accepted) {
    found.push(`this PR changes what a person sees (${ui.slice(0, 3).join(', ')}${ui.length > 3 ? ', ...' : ''}): UI changes need before/after screenshots, and interactions or animations need a short demo screencast, in the "## Visual evidence" section (pr-ui-evidence skill). A screenshot or a demo.mp4 link there passes this check, or tick "N/A: no UI change" with a reason`);
  }
  for (const [path, entries] of Object.entries(added)) {
    for (const entry of entries.filter(line => /^- /.test(line))) {
      const sha = /\[([0-9a-f]{7,40})\]/.exec(entry)?.[1];
      if (!entry.includes(`[#${number}]`) && !(sha && onMain(sha))) {
        found.push(`${path}: cite this pull request as ([#${number}]), or a commit already on main, at the end of "${entry.slice(2, 60)}": add entries with .claude/skills/keep-a-changelog/add.mjs once the PR exists`);
      }
    }
  }
  return found;
}

/** The lines each changed CHANGELOG.md gains between base and HEAD. */
function addedChangelogLines(base, changed) {
  const added = {};
  for (const path of changed.filter(p => p.endsWith('CHANGELOG.md'))) {
    const diff = execFileSync('git', ['diff', '--unified=0', `${base}...HEAD`, '--', path], { encoding: 'utf8' });
    added[path] = diff.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).map(l => l.slice(1));
  }
  return added;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let values;
  try {
    ({ values } = parseArgs({ options: { number: { type: 'string' }, base: { type: 'string' }, 'head-ref': { type: 'string' } } }));
  } catch (error) {
    console.error(`check-pr: ${error.message}`);
    process.exit(2);
  }
  if (!/^\d+$/.test(values.number ?? '') || !values.base || values['head-ref'] === undefined) {
    console.error('usage: node scripts/check-pr.mjs --number <N> --base <ref> --head-ref <branch> < body.md');
    process.exit(2);
  }
  const changed = execFileSync('git', ['diff', '--name-only', `${values.base}...HEAD`], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const body = readFileSync(0, 'utf8');
  const found = problems({
    body, number: values.number, changed,
    added: addedChangelogLines(values.base, changed), agent: isAgent(values['head-ref'], body),
    onMain: sha => spawnSync('git', ['merge-base', '--is-ancestor', sha, values.base]).status === 0,
  });
  for (const problem of found) console.error(`check-pr: ${problem}`);
  process.exit(found.length > 0 ? 1 : 0);
}
