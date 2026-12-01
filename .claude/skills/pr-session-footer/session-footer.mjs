#!/usr/bin/env node
// session-footer.mjs - appends the agent harness session footer to a PR body.
//   node session-footer.mjs < body.md > body-with-footer.md
// Reads the PR body on stdin and writes it to stdout ending in "<Harness> session: <id>".
// When that exact line is already in it, moves it (and the attribution line above it) to the end.
// Exit 0: body written. Exit 1: no known harness session id in the environment.
import { fileURLToPath } from 'node:url';

// First match wins. Each entry: harness label, env var holding its session id.
export const HARNESSES = [
  { label: 'Claude Code', envVar: 'CLAUDE_CODE_SESSION_ID' },
  { label: 'Codex', envVar: 'CODEX_THREAD_ID' },
];

// Returns the footer line for the first harness whose env var is set, or null.
export function sessionFooter(env) {
  for (const { label, envVar } of HARNESSES) {
    const id = env[envVar]?.trim();
    if (id) return `${label} session: ${id}`;
  }
  return null;
}

const ATTRIBUTION = /^🤖 Generated with /;

// Returns body ending in footer, separated by one blank line.
// A footer already in the body moves to the end, with the attribution line directly above it.
export function appendFooter(body, footer) {
  const trimmed = body.replace(/\s+$/, '');
  const lines = trimmed.split('\n');
  const at = lines.indexOf(footer);
  if (at === -1) return trimmed ? `${trimmed}\n\n${footer}\n` : `${footer}\n`;
  if (at === lines.length - 1) return `${trimmed}\n`;

  let above = at - 1;
  while (above >= 0 && lines[above].trim() === '') above -= 1;
  const start = above >= 0 && ATTRIBUTION.test(lines[above]) ? above : at;
  const tail = lines.slice(start, at + 1).join('\n');
  const before = lines.slice(0, start).join('\n').replace(/\s+$/, '');
  const after = lines.slice(at + 1).join('\n').replace(/^(?:[ \t]*\n)+/, '');
  const rest = [before, after].filter(Boolean).join('\n\n');
  return rest ? `${rest}\n\n${tail}\n` : `${tail}\n`;
}

async function main() {
  const footer = sessionFooter(process.env);
  if (!footer) {
    const vars = HARNESSES.map(({ envVar }) => envVar).join(', ');
    process.stderr.write(`session-footer: no session id found; set one of: ${vars}\n`);
    process.exit(1);
  }
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  process.stdout.write(appendFooter(Buffer.concat(chunks).toString('utf8'), footer));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
