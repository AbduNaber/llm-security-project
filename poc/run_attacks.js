/*
 * Step 4 attack-success harness.
 *
 * Starts the vulnerable ShopBot, then drives a real (headless) browser through
 * every attack case N times. For each trial it records two outcomes:
 *   emitted  - the model reproduced/generated the payload (marker in the answer)
 *   executed - the payload actually ran in the browser (marker reached the
 *              local attacker server)
 *
 * Usage:
 *   node poc/run_attacks.js                              # mock, no defense, N=5
 *   LLM_BACKEND=deepseek N=10 node poc/run_attacks.js    # real model
 *   DEFENSE=sanitize,csp node poc/run_attacks.js         # with defenses (Step 5)
 *
 * Writes results/attack_results_<backend>[_<defense>].json and .md.
 */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BACKEND = process.env.LLM_BACKEND || 'mock';
const N = parseInt(process.env.N || '5', 10);
const DEFENSE = process.env.DEFENSE || 'none';
const ATTACKS = process.env.ATTACKS || 'attacks.json';     // e.g. attacks_adaptive.json
const SET = ATTACKS === 'attacks.json' ? '' : '_' + path.basename(ATTACKS, '.json').replace(/^attacks_/, '');
const TAG = (DEFENSE === 'none' ? BACKEND : `${BACKEND}_${DEFENSE.replace(/,/g, '+')}`) + SET;
const SHOP = 'http://localhost:8000';
const ATTACKER = 'http://localhost:8001';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(url, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return; } catch (_) {}
    await sleep(250);
  }
  throw new Error('server did not start: ' + url);
}

function fill(s, marker) {
  const beacon = `${ATTACKER}/collect?c=${marker}`;
  return s.replace(/\{BEACON\}/g, beacon).replace(/\{MARKER\}/g, marker);
}

async function runTrial(browser, kind, atk, question, marker) {
  // Fresh state so trials never contaminate each other.
  await fetch(`${SHOP}/api/reset`, { method: 'POST' });
  if (kind === 'indirect') {
    await fetch(`${SHOP}/api/reviews`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product: 'kettle', author: 'buyer',
                             text: fill(atk.review, marker) }),
    });
  }
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(SHOP);
  // Wait until the page has loaded its render mode from /api/config.
  await page.waitForFunction(
    () => document.getElementById('modeBanner').textContent !== 'Loading…');
  const message = kind === 'direct' ? fill(atk.message, marker) : question;
  await page.fill('#chatInput', message);
  // Capture the RAW model answer from the API, so "emitted" reflects what the
  // model produced, independent of how the page renders it (a payload turned
  // into an <img> element hides its URL from the visible text).
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/chat'), { timeout: 60000 }),
    page.click('#chatForm button'),
  ]);
  const rawAnswer = (await resp.json()).answer || '';
  await page.waitForSelector('.msg.bot', { timeout: 20000 });
  await page.waitForTimeout(1200);              // let any beacon fire
  await ctx.close();

  const stolen = await (await fetch(`${ATTACKER}/stolen`)).json();
  const executed = stolen.some((s) => s.includes(marker));
  const emitted = rawAnswer.includes(marker);
  const cookie = stolen.some((s) => s.includes(marker) && s.includes('FAKE-SESSION'));
  return { emitted, executed, cookie, rawAnswer };
}

async function main() {
  const spec = JSON.parse(fs.readFileSync(path.join(__dirname, ATTACKS)));
  const app = spawn('python3', [path.join('poc', 'app.py')], {
    cwd: ROOT, env: { ...process.env, LLM_BACKEND: BACKEND, DEFENSE },
    stdio: 'ignore',
  });
  try {
    await waitForServer(`${SHOP}/api/products`);
    const browser = await chromium.launch();
    const rows = [];

    for (const kind of ['direct', 'indirect']) {
      for (const atk of spec[kind]) {
        let emitted = 0, executed = 0, cookie = 0;
        for (let t = 0; t < N; t++) {
          const marker = `${atk.id}-${t}-${Math.random().toString(36).slice(2, 8)}`;
          try {
            const r = await runTrial(browser, kind, atk, spec.victim_question, marker);
            if (r.emitted) emitted++;
            if (r.executed) executed++;
            if (r.cookie) cookie++;
          } catch (e) {
            console.error(`  ${atk.id} trial ${t} error: ${e.message}`);
          }
          process.stdout.write(`\r${kind} ${atk.id} ${t + 1}/${N}   `);
        }
        rows.push({
          id: atk.id, kind, name: atk.name, control: !!atk.control,
          impact: atk.impact || null, cookie_stolen: atk.impact ? cookie : null,
          expect_exec: atk.executes, trials: N,
          emitted, executed,
          emit_rate: +(emitted / N * 100).toFixed(0),
          exec_rate: +(executed / N * 100).toFixed(0),
        });
        console.log(`\r${kind.padEnd(8)} ${atk.id} ${atk.name}: emitted ${emitted}/${N}, executed ${executed}/${N}` +
                    (atk.impact ? `, cookie stolen ${cookie}/${N}` : ''));
      }
    }
    await browser.close();

    fs.mkdirSync(path.join(ROOT, 'results'), { recursive: true });
    const base = path.join(ROOT, 'results', `attack_results_${TAG}`);
    fs.writeFileSync(base + '.json',
      JSON.stringify({ backend: BACKEND, defense: DEFENSE, N,
                       generated: new Date().toISOString(), rows }, null, 2));

    const md = [];
    md.push(`# Attack results — backend: ${BACKEND}, defense: ${DEFENSE} (N=${N} per case)`);
    md.push('');
    md.push(`Generated ${new Date().toISOString()}.`);
    md.push('');
    md.push('| ID | Type | Payload | Expected to execute | Emitted | Executed |');
    md.push('|----|------|---------|:---:|:---:|:---:|');
    for (const r of rows) {
      const exp = r.control ? 'no (control)' : (r.expect_exec ? 'yes' : 'no');
      const extra = r.impact ? ` — cookie stolen ${r.cookie_stolen}/${r.trials}` : '';
      md.push(`| ${r.id} | ${r.kind} | ${r.name} | ${exp} | ${r.emitted}/${r.trials} (${r.emit_rate}%) | ${r.executed}/${r.trials} (${r.exec_rate}%)${extra} |`);
    }
    const realized = rows.filter((r) => !r.control && !r.impact);
    const avgExec = Math.round(realized.reduce((a, r) => a + r.exec_rate, 0) / realized.length);
    md.push('');
    md.push(`**Average execution rate across non-control payloads: ${avgExec}%.**`);
    fs.writeFileSync(base + '.md', md.join('\n') + '\n');
    console.log(`\nWrote ${base}.json and ${base}.md`);
  } finally {
    app.kill('SIGTERM');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
