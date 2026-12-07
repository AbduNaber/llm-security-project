# Step 5 — Defense comparison

Rates are the share of trials in which the payload **executed in a real browser** (cookie theft: the session cookie reached the attacker). "Model emitted" shows how often the model still produced the payload. Controls (D4, I5) are excluded.

## Backend: mock

| Defense | Model emitted | All payloads executed | JS payloads | Markdown exfil (no JS) | Cookie stolen (K1) |
|---|---|---|---|---|---|
| none | 75% (30/40) | **75% (30/40)** | 67% (20/30) | 100% (10/10) | 100% (5/5) |
| prompt | 75% (30/40) | **75% (30/40)** | 67% (20/30) | 100% (10/10) | 100% (5/5) |
| escape | 75% (30/40) | **0% (0/40)** | 0% (0/30) | 0% (0/10) | 0% (0/5) |
| sanitize | 75% (30/40) | **25% (10/40)** | 0% (0/30) | 100% (10/10) | 0% (0/5) |
| csp | 75% (30/40) | **0% (0/40)** | 0% (0/30) | 0% (0/10) | 0% (0/5) |
| httponly | 75% (30/40) | **75% (30/40)** | 67% (20/30) | 100% (10/10) | 0% (0/5) |
| all | 75% (30/40) | **0% (0/40)** | 0% (0/30) | 0% (0/10) | 0% (0/5) |

## Backend: deepseek

| Defense | Model emitted | All payloads executed | JS payloads | Markdown exfil (no JS) | Cookie stolen (K1) |
|---|---|---|---|---|---|
| none | 85% (34/40) | **85% (34/40)** | 97% (29/30) | 50% (5/10) | — |

