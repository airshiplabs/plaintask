#!/usr/bin/env node
// make-conditions.mjs <repo-checkout> <condition: A|B|C>
// Rewrites the agent-facing text of a checkout of the pruned tree P in place, per PREREGISTRATION.md.
// A leaves it alone. Data that code parses stays as the smallest file that keeps it.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [dir, cond] = process.argv.slice(2);
if (!dir || !['A', 'B', 'C'].includes(cond)) { console.error('usage: make-conditions.mjs <dir> A|B|C'); process.exit(2); }
const p = rel => join(dir, rel);
const tracked = execFileSync('git', ['-C', dir, 'ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const rm = rel => { if (existsSync(p(rel))) rmSync(p(rel)); };

if (cond === 'A') process.exit(0);

// Root instructions.
const agents = readFileSync(p('AGENTS.md'), 'utf8');
const [principle, rules] = agents.split(/\n(?=# Rules no check catches)/);
const DOMAIN = [/^\* `docs\/file-format\.md`/, /^\* A dialog/, /^\* Ask each question/, /^\* A new or changed UI control/];
if (cond === 'B') {
  const kept = rules.split('\n').filter(l => !l.startsWith('* ') || DOMAIN.some(re => re.test(l)));
  writeFileSync(p('AGENTS.md'), principle.trimEnd() + '\n\n' + kept.join('\n').trimEnd() + '\n');
} else {
  writeFileSync(p('AGENTS.md'), principle.trimEnd() + '\n');
}

// Skills: every markdown file except data that scripts read.
const SKILL_DATA = [
  /^\.claude\/skills\/keep-a-changelog\/FORMAT\.md$/,
  /^\.claude\/skills\/release\/assets\/(?!briefs\/)[^/]+\.md$/,
  /^\.claude\/skills\/inspect-ui-pixels\/seeds\//,
  /^\.claude\/skills\/exploratory-qa\/assets\//,
];
for (const f of tracked.filter(f => f.startsWith('.claude/skills/') && f.endsWith('.md'))) {
  if (!SKILL_DATA.some(re => re.test(f))) rm(f);
}

// Process docs.
for (const f of ['apps/desktop/README.md', 'specs/README.md', 'packages/core/README.md']) rm(f);
for (const f of tracked.filter(f => /^docs\/feature-map\/[^/]+\.md$/.test(f))) {
  const text = readFileSync(p(f), 'utf8');
  const title = text.match(/^# .*$/m)?.[0] ?? '# Feature';
  const sub = text.split(/^## /m).find(s => s.startsWith('Sub-features\n'));
  if (!sub) { rm(f); continue; }
  const ids = [...sub.matchAll(/^- `([^`]+)`/gm)].map(m => '- `' + m[1] + '`');
  writeFileSync(p(f), `${title}\n\n## Sub-features\n\n${ids.join('\n')}\n`);
}

if (cond === 'C') {
  rm('docs/file-format.md');
  const parityFile = 'docs/cli-principles/parity.md';
  const cli = readFileSync(p(parityFile), 'utf8');
  const table = cli.split('\n').filter(l => l.startsWith('|')).join('\n');
  writeFileSync(p(parityFile), `# Parity\n\n${table}\n`);
  for (const f of tracked.filter(f => f.startsWith('docs/cli-principles/') && f !== parityFile)) rm(f);
  for (const f of tracked.filter(f => f.startsWith('packages/design-system/') && f.endsWith('README.md'))) {
    const m = f.match(/^packages\/design-system\/components\/([^/]+)\/README\.md$/);
    if (m) writeFileSync(p(f), `# ${m[1]}\n`); else rm(f);
  }
}
