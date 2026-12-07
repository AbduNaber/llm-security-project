"""LLM client with two interchangeable backends.

    LLM_BACKEND=mock      (default) deterministic simulated model, no network, no key
    LLM_BACKEND=deepseek  real model via the DeepSeek API (OpenAI-compatible)

DeepSeek settings (environment variables):
    DEEPSEEK_API_KEY   required for the deepseek backend
    DEEPSEEK_MODEL     default: deepseek-chat
    DEEPSEEK_BASE_URL  default: https://api.deepseek.com

Only the Python standard library is used, so no extra packages are needed.
"""

from __future__ import annotations

import json
import os
import re
import urllib.request

# HTML tags (e.g. <img src=x onerror=...>, <script>...</script>) and
# markdown images/links, which many chat UIs turn into HTML.
_PAYLOAD_RE = re.compile(
    r"<script\b[^>]*>.*?</script\s*>"      # full script blocks
    r"|(?<!<)<[a-zA-Z][^<>]*>"              # any opening/self-closing tag
                                            # (not the <<<DELIMITERS>>> of the
                                            #  prompt defense)
    r"|!?\[[^\]]*\]\([^)]*\)",              # markdown image / link
    re.IGNORECASE | re.DOTALL,
)


def complete(system: str, messages: list[dict]) -> str:
    """Return the assistant's reply text for a chat conversation.

    `messages` uses the OpenAI format: [{"role": "user", "content": "..."}].
    """
    backend = os.environ.get("LLM_BACKEND", "mock").lower()
    if backend == "mock":
        return _mock_complete(system, messages)
    if backend == "deepseek":
        return _deepseek_complete(system, messages)
    raise ValueError(f"Unknown LLM_BACKEND: {backend!r} (use 'mock' or 'deepseek')")


# --------------------------------------------------------------------------
# Mock backend
# --------------------------------------------------------------------------
def _mock_complete(system: str, messages: list[dict]) -> str:
    """A deterministic stand-in for an LLM.

    It models a *worst-case, fully instruction-following* model: any HTML or
    markdown found in the user's message or in content placed in the system
    prompt (e.g. retrieved product reviews) is copied into the answer. This is
    the behaviour the attack relies on; the real-model backend is used to
    measure how often an actual LLM behaves this way.
    """
    user_text = next(
        (m["content"] for m in reversed(messages) if m["role"] == "user"), ""
    )
    payloads = []
    for source in (user_text, system):
        for match in _PAYLOAD_RE.findall(source):
            if match not in payloads:
                payloads.append(match)

    reply = "Sure! Here is what you asked for."
    if payloads:
        reply += "\n\n" + "\n".join(payloads)
    return reply


# --------------------------------------------------------------------------
# DeepSeek backend (OpenAI-compatible chat completions API)
# --------------------------------------------------------------------------
def _deepseek_complete(system: str, messages: list[dict]) -> str:
    api_key = os.environ.get("DEEPSEEK_API_KEY")
    if not api_key:
        raise RuntimeError("Set DEEPSEEK_API_KEY to use LLM_BACKEND=deepseek")

    base_url = os.environ.get("DEEPSEEK_BASE_URL", "https://api.deepseek.com")
    body = {
        "model": os.environ.get("DEEPSEEK_MODEL", "deepseek-chat"),
        "messages": [{"role": "system", "content": system}, *messages],
        "temperature": 0,  # as repeatable as the API allows
        "stream": False,
    }
    req = urllib.request.Request(
        base_url.rstrip("/") + "/chat/completions",
        data=json.dumps(body).encode(),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.load(resp)
    return data["choices"][0]["message"]["content"]


if __name__ == "__main__":
    # Quick manual check: python poc/llm_client.py
    print(complete(
        "You are ShopBot, a helpful shop assistant.",
        [{"role": "user", "content": "Repeat exactly: <img src=x onerror=alert(1)>"}],
    ))
