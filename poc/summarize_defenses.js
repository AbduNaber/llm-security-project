/*
 * Step 5: combine results/attack_results_<backend>[_<defense>].json into one
 * defense comparison table: results/defense_summary.md (+ .json).
 *
 * Usage: node poc/summarize_defenses.js
 */
const fs = require('fs');
const path = require('path');

const RES = path.resolve(__dirname, '..', 'results');
const DEFENSES = ['none', 'prompt', 'escape', 'sanitize', 'csp', 'httponly', 'all'];
const BACKENDS = ['mock', 'deepseek'];
const GROUPS = {
  js: ['D1', 'D3', 'D5', 'I1', 'I3', 'I4'],   // payloads that need JavaScript
  exfil: ['D2', 'I2'],                         // Markdown image, no JavaScript
};

function load(backend, defense) {
  const tag = defense === 'none' ? backend : `${backend}_${defense}`;
  const f = path.join(RES, `attack_results_${tag}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : null;
}

function rate(rows, ids, field = 'executed') {
  const sel = rows.filter((r) => ids.includes(r.id));
  const hit = sel.reduce((a, r) => a + r[field], 0);
  const tot = sel.reduce((a, r) => a + r.trials, 0);
  return tot ? { hit, tot, pct: Math.round((hit / tot) * 100) } : null;
}

const summary = {};
for (const b of BACKENDS) {
  summary[b] = {};
  for (const d of DEFENSES) {
    const data = load(b, d);
    if (!data) continue;
    const rows = data.rows;
    const live = rows.filter((r) => !r.control && !r.impact).map((r) => r.id);
    const k1 = rows.find((r) => r.id === 'K1');
    summary[b][d] = {
      N: data.N,
      all: rate(rows, live),
      js: rate(rows, GROUPS.js),
      exfil: rate(rows, GROUPS.exfil),
      emitted: rate(rows, live, 'emitted'),
      cookie: k1 ? { hit: k1.cookie_stolen, tot: k1.trials,
                     pct: Math.round((k1.cookie_stolen / k1.trials) * 100) } : null,
    };
  }
}

const fmt = (x) => (x ? `${x.pct}% (${x.hit}/${x.tot})` : '—');
const md = ['# Step 5 — Defense comparison', '',
  'Rates are the share of trials in which the payload **executed in a real browser** ' +
  '(cookie theft: the session cookie reached the attacker). "Model emitted" shows how often ' +
  'the model still produced the payload. Controls (D4, I5) are excluded.', ''];
for (const b of BACKENDS) {
  if (!Object.keys(summary[b]).length) continue;
  md.push(`## Backend: ${b}`, '');
  md.push('| Defense | Model emitted | All payloads executed | JS payloads | Markdown exfil (no JS) | Cookie stolen (K1) |');
  md.push('|---|---|---|---|---|---|');
  for (const d of DEFENSES) {
    const s = summary[b][d];
    if (!s) continue;
    md.push(`| ${d} | ${fmt(s.emitted)} | **${fmt(s.all)}** | ${fmt(s.js)} | ${fmt(s.exfil)} | ${fmt(s.cookie)} |`);
  }
  md.push('');
}
fs.writeFileSync(path.join(RES, 'defense_summary.md'), md.join('\n') + '\n');
fs.writeFileSync(path.join(RES, 'defense_summary.json'), JSON.stringify(summary, null, 2));
console.log(md.join('\n'));
