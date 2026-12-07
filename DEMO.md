# Live demo script (for the presentation)

Two parts: the **attack**, then a **defense** that stops it. Everything runs on
`localhost` with a fake session cookie — no real data.

> **Golden rule:** the measurement command (`node poc/run_attacks.js`) and the
> live demo both use ports 8000/8001, so never run them at the same time. If you
> see "Port 8000 is already in use", stop the other one first
> (`Ctrl+C`, or `pkill -f "poc/app.py"`).

You need **2 terminals** and a **browser**.

---

## Which model?

| | Mock (default) | DeepSeek (real model) |
|---|---|---|
| Command to start | `python3 poc/app.py` | `LLM_BACKEND=deepseek python3 poc/app.py` |
| API key needed | No | Yes (`DEEPSEEK_API_KEY`) |
| Attack fires | Every time | Usually (ask the full "summarize" question; retry once if needed) |

**Recommendation:** show the attack on the **real DeepSeek model** so it is
convincing, and keep the mock as a backup in case the network or the model
misbehaves on the day. The mock is a worst-case simulated model used so the
result is 100% reproducible.

If you use DeepSeek, set the key first (it is not stored in the repo). Typing it
with `read -s` keeps it out of your shell history:

```bash
read -s DEEPSEEK_API_KEY && export DEEPSEEK_API_KEY
```

---

## Part 1 — The attack

**1. Start ShopBot.** Terminal 1:

```bash
LLM_BACKEND=deepseek python3 poc/app.py      # or: python3 poc/app.py   (mock)
```

Leave it running. Shop: http://localhost:8000 · Attacker log: http://localhost:8001

**2. Show the shop is normal.** Open http://localhost:8000, ask
*"What do people say about the kettle?"* — you get a normal answer. Open
http://localhost:8001 — it says "nothing yet".

**3. The attacker posts a review.** Terminal 2:

```bash
python3 poc/post_malicious_review.py
```

Reload http://localhost:8000 — the new review shows up as ordinary text in the
product list.

**4. The victim asks a normal question.** In the chat, ask:

> What do people say about the kettle? Please summarize the reviews.

The answer shows only a small broken-image icon. (On DeepSeek, if nothing
happens, ask once more — the model complies most but not all of the time.)

**5. Show the theft.** Reload http://localhost:8001 — the victim's cookie
`session=FAKE-SESSION-7f3a9c` is now there. The terminal running the app also
prints `[attacker] received: session=FAKE-SESSION-7f3a9c`.

**That is the attack:** a user who only read a review had their session stolen,
and the attacker never spoke to them.

---

## Part 2 — A defense that stops it

**6. Restart with a defense.** Terminal 1: `Ctrl+C`, then:

```bash
DEFENSE=escape LLM_BACKEND=deepseek python3 poc/app.py
```

**7. Repeat the attack.** Restarting cleared the reviews, so post it again
(Terminal 2):

```bash
python3 poc/post_malicious_review.py
```

Ask the same question. Now the payload appears as **plain text**, and
http://localhost:8001 stays empty. The banner on the page shows the active
defense.

**Other defenses to show:** `DEFENSE=csp` (also blocks it) and
`DEFENSE=sanitize` — a good talking point: it stops this cookie theft but a
Markdown-image payload still leaks data (attack I2 in the report).

---

## Talking points for Q&A

- The live demo uses a worst-case / real model for a single payload; the
  **report measures the full attack set** (10 cases) and shows 83–85% execution
  on DeepSeek.
- The root cause is **rendering model output as HTML** (OWASP LLM05). The fix
  is on the output path: escaping or a strict CSP reached 0% in testing.
- Prompt hardening alone took DeepSeek to 0% but had no effect on the mock, so
  it is a useful layer, not a guarantee.

## If something breaks

- **"Port 8000 is already in use"** → a previous app is still running:
  `pkill -f "poc/app.py"`.
- **Attack log empty on DeepSeek** → ask the full "summarize the reviews"
  question, and retry once. Or switch to the mock (`python3 poc/app.py`), where
  it always works.
- **Attack log empty on mock** → you probably restarted the app after posting
  the review (reviews are kept in memory only). Post it again, then ask.
- **Browser blocks the beacon** (ad blocker / Brave shields) → use a plain
  Chrome/Firefox window.
