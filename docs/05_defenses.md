# Step 5 — Defenses and limitations

Each defense is a switch in the app (`DEFENSE=...`, comma-separated). The full
Step 4 attack set, plus an impact case K1 that tries to steal the session
cookie, was re-run against every configuration on both backends (N = 5 per
case). Results: `results/defense_summary.md` and the per-run files
`results/attack_results_<backend>_<defense>.{json,md}`.

---

## 1. The defenses

| Defense | Layer | What it does | Precondition removed (Step 2) |
|---|---|---|---|
| `prompt` | Model input | Reviews wrapped in `<<<UNTRUSTED_REVIEWS>>>` markers; security rules tell the model not to follow instructions inside them and to answer in plain text only (no HTML, images, links or URLs) | P2 (model reproduces markup), partially |
| `escape` | Output rendering | Answer shown with `textContent`: nothing is interpreted as HTML or Markdown | **P3** |
| `sanitize` | Output rendering | Markdown → HTML, then **DOMPurify 3.5.1** (default allow-list) before `innerHTML` | **P3**, partially |
| `csp` | Browser | `Content-Security-Policy: script-src 'self'; img-src 'self'; media-src 'self'; frame-src 'none'; …`: inline event handlers are blocked, and images and media load only from the shop | **P4** |
| `httponly` | Session | Session cookie flagged `HttpOnly`: JavaScript cannot read it | P5 (cookie theft only) |
| `all` | Defense in depth | `prompt + sanitize + csp + httponly` | P2–P5 |

**Implementation notes**
- To make CSP possible, the page's inline `<script>` was moved to `static/app.js`. A strict CSP forbids inline scripts, so an app that relies on them cannot adopt CSP without refactoring.
- The page loads its render mode from `/api/config` and shows answers as **text until it has loaded** (fail-safe default).
- Each run starts the app with a single configuration, so the configurations are tested independently.

---

## 2. Results

RESULTS_PLACEHOLDER

---

## 3. Analysis and limitations of each defense

### Prompt hardening (`prompt`)
- **Mock:** no effect at all (75% → 75%). A model that ignores instructions is not stopped by more instructions. This is the worst case: the defense only works as far as the model cooperates.
- **DeepSeek:** DEEPSEEK_PROMPT_PLACEHOLDER
- **Limitations:** probabilistic and not verifiable. Delimiters and rules are themselves text the attacker can try to imitate or override, for example by writing a fake `<<<END_UNTRUSTED_REVIEWS>>>` inside a review. It is a useful layer that lowers the rate, but **not a security boundary**. The content-level manipulation still gets through: a review can still make the bot say *"call this number for a refund"* in plain text, which no rendering defense stops.

### Output escaping (`escape`)
- **0% on both backends.** Nothing the model writes can become HTML, so no payload type works: not event handlers, not images, not generated markup.
- **Limitations:** usability. The bot loses all rich formatting (bold, lists, links). It also does not stop the *content* of the injection (phishing text, misinformation), only its execution. It is the safest choice when rich output is not needed.

### HTML sanitization (`sanitize`, DOMPurify default config)
- **Stopped every JavaScript payload** (`onerror` and `onload` attributes are stripped), including generated ones.
- **Did not stop Markdown image exfiltration (D2, I2).** DOMPurify's default allow-list keeps `<img src="…">` because images are legitimate HTML. The browser therefore still loads `http://localhost:8001/collect?c=…`, so data in the URL reaches the attacker **without any JavaScript**. A sanitizer protects against *script execution*, not against *requests to attacker URLs*.
- **Fix:** configure the sanitizer for the context: forbid `img`, `video` and similar tags, or restrict URLs to the shop's own origin (DOMPurify `FORBID_TAGS` and `ALLOWED_URI_REGEXP`), and combine it with CSP. Sanitizers also need to be kept up to date, because bypasses (for example mutation XSS) are found over time.

### Content Security Policy (`csp`)
- **0% on both backends** in our setup. Inline `onerror` handlers are refused, and `img-src 'self'` blocks the request to the attacker's origin, which covers Markdown exfiltration too.
- **Limitations:**
  1. It is a *browser* mitigation. The vulnerable `innerHTML` is still there, and any gap in the policy reopens it.
  2. Policies are easy to weaken. `'unsafe-inline'`, wildcards or broad CDN allow-lists, which are common in practice, make it bypassable, and allow-listed hosts that serve JSONP or user content can be abused.
  3. `img-src 'self'` still allows requests to the shop itself. If the shop has an open redirect or a logging endpoint, data can leak through it.
  4. It does not stop HTML injection without scripts or external loads (fake forms, misleading links), nor the injected text itself.
  5. It requires refactoring away inline scripts, as we had to do.

### HttpOnly cookie (`httponly`)
- **Payloads still execute at the same rate**, but **cookie theft drops to 0%** (K1).
- **Limitations:** it protects one asset. The injected script still runs in the shop's origin and can **act as the victim** directly: its `fetch()` requests to shop APIs carry the cookie automatically, so it can place orders or read the chat. Session theft is prevented, but account abuse is not.

### Defense in depth (`all`)
- **0% on both backends.** Each layer covers another layer's gap. CSP stops the Markdown exfiltration that the sanitizer allowed, and the sanitizer keeps the app safe if the CSP is weakened later.

---

## 4. Conclusions for defense

1. **Fix the sink, not the model.** The defenses that worked deterministically (escape, CSP, a well-configured sanitizer) all act on the **output path**, treating model output like any untrusted input (OWASP LLM05).
2. **Input and prompt defenses only lower the rate**; they cannot reach 0% by construction, and they do nothing against a model that ignores them.
3. **"Sanitized" does not mean "safe".** The default DOMPurify config left a no-JS exfiltration channel open. Sanitization must match what the context actually needs.
4. **Layer the defenses.** No single rendering defense covers execution, exfiltration and impact together; the combination did.
5. **None of these defenses stops the injection itself.** The model still reads and may obey the attacker's review. Rendering defenses stop the XSS impact, but text-level manipulation (phishing advice, false information) needs separate measures, such as review moderation, source labelling, and not putting untrusted text in the prompt at all where it is not necessary.
