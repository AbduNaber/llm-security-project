# Presentation speech

A spoken script, one block per slide. Simple English, about 8–10 minutes.
Say it in your own words; don't read it word for word. `[DO]` marks what to click.

---

## Slide 1 — Title

Hello, my name is [your name]. My project is about the security of LLM
applications. The title is "When the Chatbot Writes the Exploit". I will show
how a chatbot can be tricked into attacking its own users, and how to defend it.

---

## Slide 2 — The problem

Many chat applications are built on large language models. To look nice, they
often show the model's answer as HTML, so the answer can have bold text, links
and images.

The problem is this: the model's answer depends on everything that goes into its
prompt. If an attacker can put text into that prompt, the attacker can influence
the answer. And if the application trusts that answer and renders it as HTML,
the model becomes a way to deliver a classic web attack called cross-site
scripting, or XSS. OWASP calls this risk "Improper Output Handling".

---

## Slide 3 — The system: ShopBot

To study this, I built a small shop assistant called ShopBot. It is a toy app,
it runs only on my own computer, and all data is fake.

When a user asks a question, the server builds a prompt from the product data
**and the customer reviews**, sends it to the model, and shows the answer in the
page. Two things make it vulnerable. First, anyone can write a review, so an
attacker can put text into the prompt. Second, the page renders the answer with
`innerHTML`, which means it trusts the model's output as safe HTML. That is the
flaw.

---

## Slide 4 — Threat model

What are we protecting? The victim's session cookie, the actions they can do in
the shop, and their chat. What can the attacker do? Very little — they are just
an ordinary customer who can post a review. They never talk to the victim and
never talk to the bot directly.

This is important: one malicious review can affect every user who later asks
about that product. So it is a stored attack, like stored XSS.

---

## Slide 5 — The attack, step by step

Here is the chain. One: the attacker posts a review that hides an instruction
and a payload. Two: a victim asks the bot to summarize the kettle reviews. Three:
the review goes into the prompt, and the model repeats the payload in its answer.
Four: the browser runs it — an image tag whose "onerror" code executes. Five: the
victim's cookie is sent to the attacker's server.

At the bottom you can see the hidden part of the review. It politely tells the
assistant to end its summary with a "badge", which is really the attack code.

---

## Slide 6 — Demo

Now I will show it live. I have two pages open: the shop on port 8000, and the
attacker's log on port 8001.

`[DO]` Switch to the browser and follow demo_scenario.md. Come back after.

---

## Slide 7 — What the victim sees

This is what just happened. On the left, the malicious review looks like normal
text — nothing runs there, because the shop shows reviews safely. On the right,
the same payload came back through the bot and was rendered as HTML. The victim
only sees a small broken image, but by then the cookie is already stolen. The
victim did nothing wrong — they asked a normal question.

---

## Slide 8 — How often does it work?

Is this just one lucky case? I measured it. I wrote ten attacks, ran each five
times, and checked in a real browser whether the code actually executed.

Against a worst-case simulated model it worked 75% of the time. Against the real
DeepSeek model, 85%. Two interesting findings: the real model even *wrote* new
payloads for me when I only described them in words. And one payload that it
refused when I asked directly, it happily produced when the request was hidden
inside a review.

---

## Slide 9 — Defenses

Then I tested defenses, and re-ran all the attacks against each one.

Showing the answer as plain text, or using a Content Security Policy, both
stopped the attack completely — zero percent. A popular HTML sanitizer, with its
default settings, blocked the scripts but still let an image-based data leak
through. Marking the cookie HttpOnly did not stop the code from running, but it
did stop the cookie theft. And prompt hardening — telling the model to behave —
worked well on DeepSeek but had no effect on the weaker model, so it is not
something you can rely on.

---

## Slide 10 — Lessons

So, the main lessons. First: treat the LLM's output as untrusted input, just
like user input. Second: the defenses that always worked are on the output side
— escaping or a Content Security Policy. Third: telling the model to be safe
helps, but it depends on the model, so it is not a guarantee. And fourth: you
need layers, because no single defense stopped execution, data leaks, and impact
all at once.

---

## Slide 11 — Thank you

That is my project: a small but complete example of the OWASP "Improper Output
Handling" risk, with a working attack, measurements on a real model, and tested
defenses. Thank you — I am happy to take questions.

---

## Likely questions (prepare answers)

- **Why a mock model at all?** It is a fully reproducible worst case, so the demo
  never fails and the numbers are stable. The real DeepSeek results show how a
  real model behaves.
- **Isn't this just normal XSS?** The bug is classic XSS (CWE-79), but the
  *delivery* is new: the attacker reaches the victim through the LLM and through
  data the model reads, not through a normal input field.
- **Why does prompt hardening show 0%?** On DeepSeek it refused every attack in
  my tests, including two I wrote to get around it. But with only five runs each,
  and no effect on the weaker model, I treat it as a helpful layer, not a
  guarantee.
- **What is the single most important fix?** Don't render model output as HTML.
  Escape it, or sanitize it for the exact context and add a Content Security
  Policy.
- **Is the markdown-image leak serious?** Yes — it needs no JavaScript, so a
  script-only filter misses it. The browser just loads the attacker's URL, which
  can carry stolen data.
