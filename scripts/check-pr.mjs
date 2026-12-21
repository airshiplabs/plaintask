#!/usr/bin/env node
// check-pr.mjs - the pull request rules, checked by the `Pull request` workflow.
//   node scripts/check-pr.mjs --number <N> --base <ref> --head-ref <branch> < body.md
// Reads the PR body on stdin and the files changed between <base> and HEAD from git.
// Exit 0: the PR keeps every rule. 1: it breaks one; each line on stderr says what to change. 2: usage error.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import markdownit from 'markdown-it';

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
// Cursor cloud agents append this marker and the Open in Web / Open in Cursor buttons after the body they post.
const CURSOR_BODY_END = '<!' + '-- CURSOR_AGENT_PR_BODY_END --' + '>';
const cursorPicture = (alt, file) =>
  `(?:<picture><source media="\\(prefers-color-scheme: dark\\)" srcset="https://cursor\\.com/assets/images/${file}-dark\\.png"><source media="\\(prefers-color-scheme: light\\)" srcset="https://cursor\\.com/assets/images/${file}-light\\.png"><img alt="${alt}" width="\\d+" height="\\d+" src="https://cursor\\.com/assets/images/${file}-dark\\.png"></picture>|${alt})`;
// One div, two anchors, their picture/img markup or button text, and &nbsp;. No nested or following tags.
const CURSOR_FOOTER = new RegExp(
  '^<div>' +
  `<a href="https://cursor\\.com/agents/[A-Za-z0-9-]+\\?cursor_ref=pr_footer&cursor_cta=open_in_web">${cursorPicture('Open in Web', 'open-in-web')}</a>&nbsp;` +
  `<a href="https://cursor\\.com/background-agent\\?bcId=[A-Za-z0-9-]+&cursor_ref=pr_footer&cursor_cta=open_in_cursor">${cursorPicture('Open in Cursor', 'open-in-cursor')}</a>&nbsp;` +
  '</div>$',
);
const UNCHECKED = /^\s*[-*] \[ \]/m;
const NO_EVIDENCE = /^No UI evidence: \S.{19,}/m; // a reason of a few words, not a placeholder
const UI_RULE = 'UI changes need before/after screenshots in the "## Screenshots" section, including a tweak to copy, spacing, or colour, and interactions or animations need a short demo screencast (pr-ui-evidence skill), or say why not in a line starting "No UI evidence: "';
const MOTION_RULE = 'interactions or animations need a short demo screencast in the "## Screenshots" section (a video link or a video tag), or say why not in a line starting "No UI evidence: "';
const COMMENT_OPEN = '<!' + '--';
const COMMENT_CLOSE = '--' + '>';
const HTTP = /^https?:\/\//i;
const VIDEO_URL = /\.(?:mp4|webm|mov)(?:[?#]|$)/i;
const ATTACHMENT = /^https:\/\/github\.com\/user-attachments\//i;
// Added lines only. A filename match needs no diff. CSS motion is transition/animation/@keyframes.
// Motion utilities are class-like tokens: animate-*, motion-*, transition-*.
const MOTION_NAME = /anim|motion|transition/i;
const MOTION_ADDED = /@keyframes\b|animation(?:-[a-z]+)?\s*:|transition(?:-[a-z]+)?\s*:|(?:^|[\s"'`])(?:animate-|motion-|transition-)[\w-]+/;
const MOTION_OFF = /(?:animation|transition)(?:-[a-z]+)?\s*:\s*(['"]?)none\1(?:\s*!important)?\s*(?=[;,}]|$)/gm;
const md = markdownit({ html: true, linkify: true });

/** True when this change is animation or motion: the file name says so, or an added line does. */
export function isMotionChange(path, added = '') {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return MOTION_NAME.test(name) || MOTION_ADDED.test(added.replace(MOTION_OFF, ''));
}

/** The lines a file's unified diff adds, less each one that only moves or re-indents a line its own hunk removes. */
export function addedLines(diff) {
  return diff.split(/^(?=@@ )/m).filter(hunk => hunk.startsWith('@@ ')).flatMap(hunkAddedLines);
}

function hunkAddedLines(hunk) {
  const lines = hunk.split('\n').slice(1);
  const removed = new Map();
  for (const line of lines.filter(l => l.startsWith('-'))) {
    const key = line.slice(1).trim();
    removed.set(key, (removed.get(key) ?? 0) + 1);
  }
  const added = [];
  for (const line of lines.filter(l => l.startsWith('+')).map(l => l.slice(1))) {
    const left = removed.get(line.trim()) ?? 0;
    if (left > 0) removed.set(line.trim(), left - 1);
    else added.push(line);
  }
  return added;
}

function attr(token, name) {
  return token.attrs?.find(pair => pair[0] === name)?.[1] ?? '';
}

function isVideoUrl(url) {
  return HTTP.test(url) && (VIDEO_URL.test(url) || ATTACHMENT.test(url));
}

/** Drop HTML comments, including one that never closes. Used on one HTML node, not the whole body. */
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

function tagSrcs(html, tag) {
  const srcs = [];
  const lower = html.toLowerCase();
  const needle = `<${tag}`;
  let i = 0;
  while ((i = lower.indexOf(needle, i)) !== -1) {
    const end = html.indexOf('>', i);
    const chunk = html.slice(i, end === -1 ? html.length : end);
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(chunk);
    if (src) srcs.push(src[1]);
    i += needle.length;
  }
  return srcs;
}

function htmlEvidence(raw) {
  const visible = stripHtmlComments(raw);
  const shots = tagSrcs(visible, 'img').filter(src => HTTP.test(src)).length;
  const video = /<video\b/i.test(visible) && tagSrcs(visible, 'video').concat(tagSrcs(visible, 'source')).some(src => HTTP.test(src));
  return { shots, video };
}

function textOf(token) {
  if (!token.children) return '';
  let text = '';
  for (const child of token.children) {
    if (child.type === 'text') text += child.content;
    else if (child.type === 'softbreak' || child.type === 'hardbreak') text += '\n';
  }
  return text;
}

/** Screenshots and screencasts a person can see under ## Screenshots, plus the visible text of the body. */
function readEvidence(body) {
  const tokens = md.parse(body.replace(/\r\n/g, '\n'), {});
  let inSection = false;
  let shots = 0;
  let video = false;
  const visible = [];
  const addHtml = (content) => {
    const found = htmlEvidence(content);
    shots += found.shots;
    video = video || found.video;
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'heading_open') {
      const level = Number(token.tag.slice(1));
      if (level <= 2) {
        const inline = tokens[i + 1];
        const title = inline?.type === 'inline' ? inline.content.trim() : '';
        inSection = level === 2 && /^Screenshots\b/.test(title);
      }
      continue;
    }
    if (token.type === 'fence' || token.type === 'code_block') continue;
    if (token.type === 'html_block') {
      if (inSection) addHtml(token.content);
      continue;
    }
    if (token.type !== 'inline' || !token.children) continue;
    const text = textOf(token);
    if (text.trim()) visible.push(text);
    if (!inSection) continue;
    for (const child of token.children) {
      if (child.type === 'image' && HTTP.test(attr(child, 'src'))) shots += 1;
      else if (child.type === 'link_open' && isVideoUrl(attr(child, 'href'))) video = true;
      else if (child.type === 'html_inline') addHtml(child.content);
    }
  }
  return { shots, video, visible: visible.join('\n') };
}

/** An agent wrote the PR: its branch is one an agent harness names, or its body carries an agent's attribution. */
export const isAgent = (headRef, body) => /^(claude|codex)\//.test(headRef) || /Generated (with|by) \[?(Claude Code|Codex)|claude\.ai\/code\/session_|^(Claude Code|Codex) session: /m.test(body);

/** Drop a trailing Cursor cloud-agent footer so the session-footer check sees the body the agent wrote.
 *  Only the end marker through the Cursor button block is ignored. Any other trailing text stays. */
export function withoutCursorFooter(body) {
  const text = body.replace(/\r\n/g, '\n');
  const at = text.lastIndexOf(CURSOR_BODY_END);
  if (at === -1) return body;
  const after = text.slice(at + CURSOR_BODY_END.length).trim();
  if (after !== '' && !CURSOR_FOOTER.test(after)) return body;
  return text.slice(0, at);
}

/** The problems with a PR, each one line saying what to change. `added` maps a changed CHANGELOG.md to its added lines. */
export function problems({ body, number, changed, added = {}, diffs = {}, agent = true, onMain = () => false }) {
  const found = [];
  const lines = withoutCursorFooter(body).replace(/\r\n/g, '\n').trimEnd().split('\n');
  while (lines.length > 0 && (lines.at(-1).trim() === '' || TRAILER.test(lines.at(-1).trim()))) lines.pop();
  if (agent && !FOOTER.test(lines.at(-1) ?? '')) {
    found.push('end the body with the agent session footer: pipe it through node .claude/skills/pr-session-footer/session-footer.mjs');
  }
  if (UNCHECKED.test(body)) {
    found.push('an unchecked "- [ ]" box blocks merging: check it once done, or write a known miss or a deferred step as a plain bullet');
  }
  const evidence = readEvidence(body);
  const optOut = NO_EVIDENCE.test(evidence.visible);
  const ui = changed.filter(path => !path.endsWith('.md') && UI_PATHS.some(re => re.test(path)));
  const motion = changed.filter(path => isMotionChange(path, diffs[path] ?? ''));
  if (ui.length > 0 && evidence.shots < 2 && !optOut) {
    found.push(`this PR changes what a person sees (${ui.slice(0, 3).join(', ')}${ui.length > 3 ? ', ...' : ''}): ${UI_RULE}`);
  }
  if (motion.length > 0 && !evidence.video && !optOut) {
    found.push(`this PR changes an animation or an interaction (${motion.slice(0, 3).join(', ')}${motion.length > 3 ? ', ...' : ''}): ${MOTION_RULE}`);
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
  const diffs = {};
  for (const path of changed) {
    const diff = execFileSync('git', ['diff', '--unified=0', `${values.base}...HEAD`, '--', path], { encoding: 'utf8' });
    diffs[path] = addedLines(diff).join('\n');
  }
  const body = readFileSync(0, 'utf8');
  const found = problems({
    body, number: values.number, changed, diffs,
    added: addedChangelogLines(values.base, changed), agent: isAgent(values['head-ref'], body),
    onMain: sha => spawnSync('git', ['merge-base', '--is-ancestor', sha, values.base]).status === 0,
  });
  for (const problem of found) console.error(`check-pr: ${problem}`);
  process.exit(found.length > 0 ? 1 : 0);
}
