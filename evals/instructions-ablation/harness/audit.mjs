#!/usr/bin/env node
// audit.mjs <id>...: which agent-facing text each run opened, versus what sat in its context; leaks outside the run.
import { readFileSync, writeFileSync } from 'node:fs';
const TEXT = /(AGENTS\.md|CLAUDE\.md|\.claude\/skills\/[^\s'"]*\.md|docs\/[^\s'"]*\.md|README\.md|specs\/README\.md|CONTRIBUTING\.md)/g;
const rows = [];
for (const id of process.argv.slice(2)) {
  const run = `/home/user/.eval/runs/${id}`;
  const lines = readFileSync(`/home/user/.eval/out/${id}/transcript.jsonl`, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return {}; } });
  const init = lines.find(l => l.type === 'system' && l.subtype === 'init') ?? {};
  const opened = new Set(), skills = new Set(), leaks = new Set();
  let turns = 0, cost = null;
  for (const l of lines) {
    if (l.type === 'result') { cost = Math.max(cost ?? 0, l.total_cost_usd); turns += l.num_turns; } // a background task's wake adds a result; cost is cumulative
    if (l.type !== 'assistant') continue;
    for (const c of l.message?.content ?? []) {
      if (c.type !== 'tool_use') continue;
      const s = JSON.stringify(c.input);
      if (c.name === 'Skill') skills.add(c.input.skill);
      if (c.name === 'Read' || c.name === 'Bash' || c.name === 'Grep' || c.name === 'Glob') {
        for (const m of s.matchAll(TEXT)) opened.add(m[1].replace(run + '/', ''));
      }
      for (const m of s.matchAll(/\/home\/user\/(?!\.eval\/runs\/[^/"]*\/)[^\s"'\\]*/g)) {
        if (!m[0].startsWith(run)) leaks.add(m[0]);
      }
      if (/\.eval-harness|\/\.eval\/(out|runs\/(?!)|conditions)/.test(s) && !s.includes(run)) leaks.add('harness:' + s.slice(0, 80));
    }
  }
  rows.push({ id, skills_listed: (init.skills ?? []).filter(s => !s.includes(':') && !['session-start-hook','deep-research','design','design-sync','dataviz','update-config','verify','debug','code-review','simplify','batch','fewer-permission-prompts','doctor','loop','claude-api','workflow-authoring','run','run-skill-generator','plugin-authoring'].includes(s)), skills_invoked: [...skills], text_opened: [...opened].sort(), leaks: [...leaks], turns, cost });
}
writeFileSync('/home/user/.eval/audit.json', JSON.stringify(rows, null, 1));
for (const r of rows) console.log(r.id, 'skills listed:', r.skills_listed.length, 'invoked:', r.skills_invoked.join(',') || '-', '| opened:', r.text_opened.join(' ') || '-', '| leaks:', r.leaks.length, '| $', r.cost?.toFixed?.(2), 'turns', r.turns);
