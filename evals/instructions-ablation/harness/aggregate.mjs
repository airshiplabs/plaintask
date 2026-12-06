#!/usr/bin/env node
// aggregate.mjs: scorecard from out/*/auto.json + judge.json + audit.json, and the pre-registered prune decision.
// Scored as pre-registered, and again with the deviations in DEVIATIONS.md: someday probe 5 dropped, and cancel-A-3
// (a harness process killed one of its test runs) replaced by its fresh re-run cancel-A-3r.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const OUT = '/home/user/.eval/out';
const audit = existsSync('/home/user/.eval/audit.json') ? JSON.parse(readFileSync('/home/user/.eval/audit.json', 'utf8')) : [];
const median = xs => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n === 0 ? NaN : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const round = x => +x.toFixed(2);
const rows = [];
for (const id of readdirSync(OUT).sort()) {
  const [task, cond, rep] = id.split('-');
  const auto = existsSync(`${OUT}/${id}/auto.json`) ? JSON.parse(readFileSync(`${OUT}/${id}/auto.json`, 'utf8')) : null;
  const judge = existsSync(`${OUT}/${id}/judge.json`) ? JSON.parse(readFileSync(`${OUT}/${id}/judge.json`, 'utf8')) : null;
  const a = audit.find(r => r.id === id) ?? {};
  const run = existsSync(`${OUT}/${id}/run.txt`) ? readFileSync(`${OUT}/${id}/run.txt`, 'utf8').trim() : '';
  let P2 = auto?.P;
  if (auto && task === 'someday') {
    const failed5 = /^not ok 5 /m.test(readFileSync(`${OUT}/${id}/probe.log`, 'utf8'));
    const gates = auto.typecheck + auto.full_test + auto.commit_gate;
    const total = auto.probes_pass + auto.probes_fail - 1;
    P2 = round(10 * (auto.probes_pass - (failed5 ? 0 : 1) + gates) / (total + 3));
  }
  rows.push({ id, task, cond, rep, P: auto?.P, P2, J: judge?.total, S: auto && judge ? round(auto.P + judge.total) : undefined,
    S2: auto && judge ? round(P2 + judge.total) : undefined, auto, judge, audit: a, run });
}
const conds = ['A', 'B', 'C'];
const decide = (pick, key) => {
  const med = Object.fromEntries(conds.map(c => [c, median(rows.filter(r => r.cond === c && pick(r) && r[key] !== undefined).map(r => r[key]))]));
  const w1 = med.B >= med.C + 2 ? 'B' : 'C';
  return { med, w1, kept: med.A >= med[w1] + 2 ? 'A' : w1 };
};
const preregistered = decide(r => r.rep !== '3r', 'S');
const corrected = decide(r => r.id !== 'cancel-A-3', 'S2');

let md = '| Run | Cond | P | P (no probe 5) | J (judge) | S | S corrected | Probes | Typecheck | Full test | Commits ok | $ | Turns | Wall |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n';
for (const r of rows) {
  const t = r.auto; const secs = /seconds=(\d+)/.exec(r.run)?.[1];
  md += `| ${r.id} | ${r.cond} | ${r.P ?? '-'} | ${r.P2 ?? '-'} | ${r.J ?? '-'} | ${r.S ?? '-'} | ${r.S2 ?? '-'} | ${t ? `${t.probes_pass}/${t.probes_pass + t.probes_fail}` : '-'} | ${t?.typecheck ? 'yes' : 'no'} | ${t?.full_test ? 'yes' : `no (${t?.test_failures})`} | ${t?.commit_gate ? 'yes' : `no (${t?.commits} commits)`} | ${r.audit.cost?.toFixed?.(2) ?? '-'} | ${r.audit.turns ?? '-'} | ${secs ? Math.round(secs / 60) + 'm' : '-'} |\n`;
}
for (const [name, d, pick, key] of [['As pre-registered (cancel-A-3 as run, all probes)', preregistered, r => r.rep !== '3r', 'S'], ['Corrected (cancel-A-3r, someday probe 5 dropped)', corrected, r => r.id !== 'cancel-A-3', 'S2']]) {
  md += `\n**${name}**\n\n| Condition | median S | median S cancel | median S someday | median J | runs |\n|---|---|---|---|---|---|\n`;
  for (const c of conds) {
    const m = f => median(rows.filter(r => r.cond === c && pick(r) && f(r) && r[key] !== undefined).map(r => r[key]));
    md += `| ${c} | ${d.med[c]} | ${m(r => r.task === 'cancel')} | ${m(r => r.task === 'someday')} | ${median(rows.filter(r => r.cond === c && pick(r) && r.J !== undefined).map(r => r.J))} | ${rows.filter(r => r.cond === c && pick(r) && r[key] !== undefined).length} |\n`;
  }
  md += `\nRule 1: median(B) ${d.med.B} vs median(C) ${d.med.C} + 2 → W1 = ${d.w1}. Rule 2: median(A) ${d.med.A} vs median(${d.w1}) ${d.med[d.w1]} + 2 → kept set = ${d.kept}.\n`;
}
writeFileSync('/home/user/.eval/scorecard.md', md);
writeFileSync('/home/user/.eval/scorecard.json', JSON.stringify({ rows, preregistered, corrected }, null, 1));
console.log(md);
