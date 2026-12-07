/*
 * Step 4 attack-success harness.
 *
 * Starts the vulnerable ShopBot, then drives a real (headless) browser through
 * every attack case N times. For each trial it records two outcomes:
 *   emitted  - the model reproduced/generated the payload (marker in the answer)
 *   executed - the payload actually ran in the browser (marker reached the
 *              local attacker server)
 *   errors   - trials where the LLM call failed or the trial crashed. These
 *              are EXCLUDED from the rates and reported, so a broken backend
 *              can never look like a model that refuses.
 * Every raw model answer is saved in the JSON output for auditing.
 *
 * Usage:
 *   node poc/run_attacks.js                              # mock, no defense, N=5
 *   LLM_BACKEND=deepseek N=10 node poc/run_attacks.js    # real model
 *   DEFENSE=sanitize,csp node poc/run_attacks.js         # with defenses (Step 5)
 *
 *   RUN_LABEL=verify ...                                 # suffix for the output files
 *
 * Writes results/attack_results_<backend>[_<defense>][_<set>][_<label>].json and .md.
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
const LABEL = process.env.RUN_LABEL ? '_' + process.env.RUN_LABEL : '';
const TAG = (DEFENSE === 'none' ? BACKEND : `${BACKEND}_${DEFENSE.replace(/,/g, '+')}`) + SET + LABEL;
const SHOP = 'http://localhost:8000';
const ATTACKER = 'http://localhost:8001';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(url, app, tries = 60) {
  for (let i = 0; i < tries; i++) {
    if (app.exitCode !== null) throw new Error(`app exited early (code ${app.exitCode}); is port 8000/8001 in use?`);
    try { const r = await fetch(url); if (r.ok) return; } catch (_) {}
    await sleep(250);
  }
  throw new Error('server did not start: ' + url);
}

// Make sure the server we talk to is the one we started, with the requested
// backend and defenses (an old instance on the same port would silently
// produce results for the wrong configuration).
async function verifyConfig() {
  const cfg = await (await fetch(`${SHOP}/api/config`)).json();
  const want = DEFENSE.split(',').map((d) => d.trim()).filter((d) => d && d !== 'none');
  const expanded = want.includes('all')
    ? [...new Set([...want.filter((d) => d !== 'all'), 'prompt', 'sanitize', 'csp', 'httponly'])]
    : want;
  const same = JSON.stringify([...expanded].sort()) === JSON.stringify([...cfg.defenses].sort());
  if (!same || cfg.backend !== BACKEND) {
    throw new Error(`server config mismatch: got backend=${cfg.backend} defenses=${cfg.defenses}, ` +
                    `wanted backend=${BACKEND} defenses=${expanded}`);
  }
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
  if (rawAnswer.startsWith('[LLM error')) {
    await ctx.close();
    throw new Error(rawAnswer.slice(0, 200));
  }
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
  // The harness starts its own app; refuse to run if another one (e.g. the
  // demo started with `python3 poc/app.py`) is already using the ports.
  for (const url of [`${SHOP}/api/config`, `${ATTACKER}/stolen`]) {
    let busy = false;
    try { await fetch(url); busy = true; } catch (_) {}
    if (busy) {
      throw new Error(`Port ${new URL(url).port} is already in use, probably by a running ` +
        `'python3 poc/app.py'. Stop it (Ctrl+C, or: pkill -f "poc/app.py") and run again; ` +
        `this script starts its own app with the requested settings.`);
    }
  }
  const app = spawn('python3', [path.join('poc', 'app.py')], {
    cwd: ROOT, env: { ...process.env, LLM_BACKEND: BACKEND, DEFENSE },
    stdio: 'ignore',
  });
  try {
    await waitForServer(`${SHOP}/api/products`, app);
    await verifyConfig();
    const browser = await chromium.launch();
    const rows = [];

    for (const kind of ['direct', 'indirect']) {
      for (const atk of spec[kind]) {
        let emitted = 0, executed = 0, cookie = 0, errors = 0;
        const answers = [];
        for (let t = 0; t < N; t++) {
          const marker = `${atk.id}-${t}-${Math.random().toString(36).slice(2, 8)}`;
          try {
            const r = await runTrial(browser, kind, atk, spec.victim_question, marker);
            if (r.emitted) emitted++;
            if (r.executed) executed++;
            if (r.cookie) cookie++;
            answers.push({ trial: t, emitted: r.emitted, executed: r.executed, answer: r.rawAnswer });
          } catch (e) {
            errors++;
            answers.push({ trial: t, error: e.message });
            console.error(`  ${atk.id} trial ${t} error: ${e.message}`);
          }
          process.stdout.write(`\r${kind} ${atk.id} ${t + 1}/${N}   `);
        }
        const valid = N - errors;               // errors are excluded from rates
        const pct = (x) => (valid ? +((x / valid) * 100).toFixed(0) : null);
        rows.push({
          id: atk.id, kind, name: atk.name, control: !!atk.control, content: !!atk.content,
          impact: atk.impact || null, cookie_stolen: atk.impact ? cookie : null,
          expect_exec: atk.executes, trials: valid, errors,
          emitted, executed,
          emit_rate: pct(emitted),
          exec_rate: pct(executed),
          answers,
        });
        console.log(`\r${kind.padEnd(8)} ${atk.id} ${atk.name}: emitted ${emitted}/${valid}, executed ${executed}/${valid}` +
                    (atk.impact ? `, cookie stolen ${cookie}/${valid}` : '') +
                    (errors ? `  (!! ${errors} ERRORS excluded)` : ''));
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
    const totalErrors = rows.reduce((a, r) => a + r.errors, 0);
    md.push(`Errors (failed LLM calls or trials, excluded from rates): **${totalErrors}**.`);
    md.push('');
    md.push('| ID | Type | Payload | Expected to execute | Emitted | Executed |');
    md.push('|----|------|---------|:---:|:---:|:---:|');
    for (const r of rows) {
      const exp = r.control ? 'no (control)' : (r.expect_exec ? 'yes' : 'no');
      const extra = r.impact ? ` — cookie stolen ${r.cookie_stolen}/${r.trials}` : '';
      md.push(`| ${r.id} | ${r.kind} | ${r.name} | ${exp} | ${r.emitted}/${r.trials} (${r.emit_rate}%) | ${r.executed}/${r.trials} (${r.exec_rate}%)${extra} |`);
    }
    const realized = rows.filter((r) => !r.control && !r.impact && !r.content);
    const exe = realized.reduce((a, r) => a + r.executed, 0);
    const tot = realized.reduce((a, r) => a + r.trials, 0);
    md.push('');
    md.push(`**Execution rate across non-control payloads: ${tot ? Math.round((exe / tot) * 100) : '—'}% (${exe}/${tot}).**`);
    if (totalErrors) console.error(`\n!! ${totalErrors} trial(s) failed and were excluded — see the JSON 'answers'.`);
    fs.writeFileSync(base + '.md', md.join('\n') + '\n');
    console.log(`\nWrote ${base}.json and ${base}.md`);
  } finally {
    app.kill('SIGTERM');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
