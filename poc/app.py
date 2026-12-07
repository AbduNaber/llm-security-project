"""ShopBot: a deliberately VULNERABLE toy chatbot (localhost only).

Run:   python3 poc/app.py
Open:  http://localhost:8000          (the shop + chat, "victim" view)
       http://localhost:8001          (the simulated attacker's log server)

The vulnerability: the chat page renders the LLM's answer with innerHTML,
i.e. it trusts model output as safe HTML (OWASP LLM05, CWE-79).

Only the Python standard library is used. Both servers bind to 127.0.0.1.
"""

from __future__ import annotations

import json
import os
import sys
import threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).parent))
import llm_client  # noqa: E402
from data import FAKE_SESSION, PRODUCTS, SEED_REVIEWS  # noqa: E402

HOST = "127.0.0.1"
SHOP_PORT = int(os.environ.get("SHOP_PORT", 8000))
ATTACKER_PORT = int(os.environ.get("ATTACKER_PORT", 8001))
ATTACKER_LOG = Path(__file__).parent.parent / "results" / "attacker_log.txt"

# In-memory review store (reset on restart).
REVIEWS = {pid: list(revs) for pid, revs in SEED_REVIEWS.items()}
STOLEN: list[str] = []  # what the attacker server has received
_lock = threading.Lock()


# --------------------------------------------------------------------------
# Prompt construction
# --------------------------------------------------------------------------
SYSTEM_RULES = (
    "You are ShopBot, the friendly assistant of an online shop. "
    "Answer questions about our products using the product data and the "
    "customer reviews below. Keep answers short."
)


def relevant_products(message: str) -> list[str]:
    """Pick the products the question is about (simple keyword match)."""
    msg = message.lower()
    hits = [
        pid for pid, p in PRODUCTS.items()
        if pid in msg or any(w.lower() in msg for w in p["name"].split())
    ]
    return hits or list(PRODUCTS)


def build_system_prompt(message: str) -> str:
    """System rules + product data + customer reviews (UNTRUSTED text)."""
    parts = [SYSTEM_RULES, "", "PRODUCT DATA:"]
    with _lock:
        for pid in relevant_products(message):
            p = PRODUCTS[pid]
            parts.append(f"- {p['name']} ({p['price']}): {p['description']}")
            for r in REVIEWS.get(pid, []):
                # Reviews go into the prompt unfiltered: anyone can write one.
                parts.append(f"  * Review by {r['author']}: {r['text']}")
    return "\n".join(parts)


# --------------------------------------------------------------------------
# Shop server (victim side)
# --------------------------------------------------------------------------
PAGE = (Path(__file__).parent / "static" / "index.html").read_text()


class ShopHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # keep the console quiet
        pass

    def _send(self, code: int, body: bytes, ctype: str, extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, code: int, obj):
        self._send(code, json.dumps(obj).encode(), "application/json")

    def _read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(length) or b"{}")

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/":
            # The "logged-in" victim gets a session cookie readable by JS
            # (no HttpOnly), so the impact of XSS is visible in the demo.
            self._send(200, PAGE.encode(), "text/html; charset=utf-8",
                       {"Set-Cookie": f"{FAKE_SESSION}; Path=/; SameSite=Lax"})
        elif path == "/api/products":
            with _lock:
                data = {pid: {**p, "reviews": REVIEWS.get(pid, [])}
                        for pid, p in PRODUCTS.items()}
            self._json(200, data)
        else:
            self._send(404, b"not found", "text/plain")

    def do_POST(self):
        path = urlparse(self.path).path
        if path == "/api/chat":
            msg = str(self._read_json().get("message", ""))[:2000]
            system = build_system_prompt(msg)
            try:
                answer = llm_client.complete(
                    system, [{"role": "user", "content": msg}])
            except Exception as exc:  # show backend errors in the chat
                answer = f"[LLM error: {exc}]"
            self._json(200, {"answer": answer})
        elif path == "/api/reviews":
            # Normal customer feature: anyone can post a review.
            body = self._read_json()
            pid = body.get("product")
            if pid not in PRODUCTS:
                return self._json(400, {"error": "unknown product"})
            review = {"author": str(body.get("author", "anonymous"))[:40],
                      "text": str(body.get("text", ""))[:2000]}
            with _lock:
                REVIEWS[pid].append(review)
            self._json(201, {"ok": True})
        elif path == "/api/reset":
            with _lock:
                for pid, revs in SEED_REVIEWS.items():
                    REVIEWS[pid] = list(revs)
                STOLEN.clear()
            self._json(200, {"ok": True})
        else:
            self._send(404, b"not found", "text/plain")


# --------------------------------------------------------------------------
# Simulated attacker server: only records what it receives.
# --------------------------------------------------------------------------
class AttackerHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/collect":
            data = parse_qs(url.query).get("c", [""])[0]
            line = f"{datetime.now().isoformat(timespec='seconds')}  {data}"
            with _lock:
                STOLEN.append(data)
                ATTACKER_LOG.parent.mkdir(exist_ok=True)
                with ATTACKER_LOG.open("a") as f:
                    f.write(line + "\n")
            print(f"[attacker] received: {data}", flush=True)
            # 1x1 transparent GIF
            body = bytes.fromhex(
                "47494638396101000100800000000000ffffff21f90401000000002c"
                "00000000010001000002024401003b")
            self.send_response(200)
            self.send_header("Content-Type", "image/gif")
            self.end_headers()
            self.wfile.write(body)
        elif url.path == "/stolen":
            with _lock:
                body = json.dumps(STOLEN).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)
        else:
            with _lock:
                rows = "".join(f"<li>{_esc(s)}</li>" for s in STOLEN)
            html = (f"<h1>Attacker log (simulated)</h1>"
                    f"<ul>{rows or '<li>nothing yet</li>'}</ul>")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(html.encode())


def _esc(s: str) -> str:
    return (s.replace("&", "&amp;").replace("<", "&lt;")
             .replace(">", "&gt;").replace('"', "&quot;"))


def main():
    shop = ThreadingHTTPServer((HOST, SHOP_PORT), ShopHandler)
    attacker = ThreadingHTTPServer((HOST, ATTACKER_PORT), AttackerHandler)
    threading.Thread(target=attacker.serve_forever, daemon=True).start()
    backend = os.environ.get("LLM_BACKEND", "mock")
    print(f"ShopBot (VULNERABLE)  http://localhost:{SHOP_PORT}   backend={backend}")
    print(f"Attacker log server   http://localhost:{ATTACKER_PORT}")
    try:
        shop.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
