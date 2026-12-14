# Demo scenario (for the live presentation)

A tight ~3-minute version of the demo, to run on **slide 6**. For the full
reference with troubleshooting, see `../DEMO.md`.

## Before the presentation (set up once, off-screen)

1. Open a terminal in the project folder.
2. Set your DeepSeek key (so it says `backend=deepseek`):
   ```bash
   export DEEPSEEK_API_KEY="your-key"
   ```
3. Make sure nothing old is running:
   ```bash
   pkill -f "poc/app.py"
   ```
4. Start the app on the real model:
   ```bash
   LLM_BACKEND=deepseek python3 poc/app.py
   ```
   Check the first line says `backend=deepseek`.
5. Open two browser tabs: **http://localhost:8000** (shop) and
   **http://localhost:8001** (attacker log). Leave the shop tab in front.
6. Have a second terminal ready in the same folder.
7. **Backup plan:** have the recording/screenshots open in another tab in case
   the live attack misses. (See "If it fails" below.)

> Keep the mock as a fallback: if DeepSeek is slow or misses twice, restart with
> plain `python3 poc/app.py` — the attack then works every time.

---

## On stage (slide 6)

**Step 1 — Show it's a normal shop.** (say: "This is an ordinary shop with an AI
assistant.")
- In the ShopBot box, type: `What do people say about the kettle?`
- It gives a normal answer.
- Switch to the 8001 tab: *"The attacker's log is empty."*

**Step 2 — The attacker posts a review.** (say: "Now an ordinary customer leaves
a review.")
- In the second terminal, run:
  ```bash
  python3 poc/post_malicious_review.py
  ```
- Back on the shop tab, reload. Point at the new review: *"It looks like normal
  text. Nothing happens here — the shop shows reviews safely."*

**Step 3 — The victim asks a normal question.** (say: "Another user just wants a
summary.")
- In the ShopBot box, type the **full** question:
  `What do people say about the kettle? Please summarize the reviews.`
- Point at the answer: *"The user sees only a tiny broken image."*

**Step 4 — Reveal the theft.** (say: "But look at the attacker.")
- Switch to the 8001 tab and reload.
- Point at `session=FAKE-SESSION-7f3a9c`: *"That is the victim's session cookie.
  They only asked a question, and their session is stolen."*

**Step 5 — Turn on a defense.** (say: "Now the fix.")
- In the app terminal: `Ctrl+C`, then:
  ```bash
  DEFENSE=escape LLM_BACKEND=deepseek python3 poc/app.py
  ```
- In the second terminal, post the review again (restart cleared it):
  ```bash
  python3 poc/post_malicious_review.py
  ```
- Reload the shop, ask the same summarize question again.
- Point at the answer: *"Now the payload is shown as plain text."* Reload 8001:
  *"The log stays empty. The attack is blocked."*

Then return to slide 7.

---

## Timing
- Steps 1–4 (attack): ~2 min.
- Step 5 (defense): ~1 min.
- If you are short on time, do steps 2–4 only, and show the defense on the slides.

## If it fails (DeepSeek didn't bite)
- Just ask the same summarize question **once more** — it works most tries.
- If it misses twice, say: *"The real model doesn't always comply — here is a
  recording,"* and show the backup. Then continue.
- Remember: a miss is not a bug. It is exactly the 85% point from the results —
  you can even say so.

## One-line reset between rehearsals
```bash
pkill -f "poc/app.py"; curl -s -X POST localhost:8000/api/reset >/dev/null 2>&1; echo done
```
