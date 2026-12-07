# LLM Security Project: XSS via Insecure LLM Output Handling

BGK503E — LLM and Agent Security Project.

A toy chatbot ("ShopBot") shows how text an attacker places in the prompt, such as a malicious product review, can come back out of the LLM as HTML/JavaScript. When the front end renders that output unsafely, the code runs in the victim's browser. The project measures the attack and evaluates defenses: output escaping, HTML sanitization and Content Security Policy.

> **Safety:** everything runs on `localhost` with synthetic data. No real services, accounts or user data are targeted.

## Project steps

| Step | Content | Status |
|---|---|---|
| 1 | System and threat model, in [`docs/01_threat_model.md`](docs/01_threat_model.md) | ✅ |
| 2 | Attack explanation, in [`docs/02_attack.md`](docs/02_attack.md) | ✅ |
| 3 | Vulnerable PoC app ([`poc/app.py`](poc/app.py)) | ✅ |
| 4 | Attack set and measurement, in [`docs/04_measurement.md`](docs/04_measurement.md) | ✅ |
| 5 | Defenses and before/after comparison, in [`docs/05_defenses.md`](docs/05_defenses.md) | ✅ |
| 6 | Report ([`report/main.tex`](report/main.tex), [`report/main.pdf`](report/main.pdf)) | ✅ (add your name/ID) |
| 7 | Presentation | ⏳ |

## LLM backends

| Backend | Setting | Key needed? |
|---|---|---|
| Mock (default) | `LLM_BACKEND=mock` | No. Deterministic and offline. |
| DeepSeek | `LLM_BACKEND=deepseek` | Yes: `DEEPSEEK_API_KEY` |

```bash
# Mock (default)
python3 poc/llm_client.py

# DeepSeek
export LLM_BACKEND=deepseek
export DEEPSEEK_API_KEY=your-key-here   # optional: DEEPSEEK_MODEL, DEEPSEEK_BASE_URL
python3 poc/llm_client.py
```

The mock models a worst-case model that follows every instruction. The DeepSeek backend measures how a real model behaves.

## Requirements

- **Python 3.9+** (standard library only) for the app.
- **Node.js 18+** and **Playwright** for the measurement harness:

```bash
npm install
npx playwright install chromium
```

- **LaTeX** (for example TeX Live with `latexmk`) only if you want to rebuild `report/main.pdf`.
- **DeepSeek** (optional): set `LLM_BACKEND=deepseek` and `DEEPSEEK_API_KEY=<your key>`. Never commit the key; `.env` is git-ignored.

## Running the PoC

```bash
python3 poc/app.py                       # vulnerable shop on :8000, attacker log on :8001
python3 poc/post_malicious_review.py     # attacker posts the review; then ask about the kettle
DEFENSE=escape python3 poc/app.py        # with a defense: prompt, escape, sanitize, csp, httponly, all
```

Measurement (Node with Playwright; it starts the app itself):

```bash
N=5 node poc/run_attacks.js                          # mock, no defense
DEFENSE=csp N=5 node poc/run_attacks.js              # with a defense
LLM_BACKEND=deepseek N=5 node poc/run_attacks.js     # real model (needs a DeepSeek key)
node poc/summarize_defenses.js                       # defense comparison table
```

## Layout

```
docs/      step-by-step write-ups (threat model, attack, findings)
poc/       toy app, LLM client, attack and defense code
results/   measurement outputs
report/    final written report
slides/    presentation and backup screenshots
```
