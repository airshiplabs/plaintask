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
const NO_EVIDENCE = /^No UI evidence: \S.{19,}/m; // a reason of a few words, not a placeholder
const SCREENSHOT = /!\[[^\]]*\]\(\s*https?:\/\/[^)\s]+\s*\)|<img\b[^>]*\bsrc="https?:\/\/[^"]+"/gi;
const UI_RULE = 'UI changes need before/after screenshots in the "## Screenshots" section, including a tweak to copy, spacing, or colour, and interactions or animations need a short demo screencast (pr-ui-evidence skill), or say why not in a line starting "No UI evidence: "';

const COMMENT_OPEN = '<!' + '--';
const COMMENT_CLOSE = '--' + '>';

/** Drop HTML comments, including one that never closes. A closed comment cannot leave its opening mark behind. */
function stripHtmlComments(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const start = text.indexOf(COMMENT_OPEN, i);
    if (start === -1) return out + text.slice(i);
    out += text.slice(i, start);
    const end = text.indexOf(COMMENT_CLOSE, start + COMMENT_OPEN.length);
    if (end === -1) return out;
    i = end + COMMENT_CLOSE.length;
  }
  return out;
}

/** Markdown a reviewer can see: HTML comments, fenced code, and inline code are not on the page. */
function visibleMarkdown(text) {
  return stripHtmlComments(text.replace(/\r\n/g, '\n'))
    .replace(/(^|\n)```[^\n]*\n[\s\S]*?\n```/g, '$1')
    .replace(/(^|\n)~~~[^\n]*\n[\s\S]*?\n~~~/g, '$1')
    .replace(/`[^`\n]*`/g, '');
}

/** Text under "## Screenshots" until the next heading of the same or higher level. A ### Before stays inside. */
function screenshotsSection(visible) {
  const lines = visible.split('\n');
  const start = lines.findIndex(line => /^## Screenshots\b/.test(line));
  if (start === -1) return '';
  const body = [];
  for (let i = start + 1; i < lines.length; i++) {
    const marks = /^(#+)\s/.exec(lines[i]);
    if (marks && marks[1].length <= 2) break;
    body.push(lines[i]);
  }
  return body.join('\n');
}

function screenshotCount(text) {
  return [...text.matchAll(SCREENSHOT)].length;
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
  const visible = visibleMarkdown(body);
  const shots = screenshotCount(screenshotsSection(visible));
  const ui = changed.filter(path => !path.endsWith('.md') && UI_PATHS.some(re => re.test(path)));
  // Two screenshots are before and after. The check cannot tell a colour tweak from an animation in the
  // same file, so a video does not replace them and two screenshots pass without one. The skill still
  // requires the screencast when the change is an interaction or an animation.
  if (ui.length > 0 && shots < 2 && !NO_EVIDENCE.test(visible)) {
    found.push(`this PR changes what a person sees (${ui.slice(0, 3).join(', ')}${ui.length > 3 ? ', ...' : ''}): ${UI_RULE}`);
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
