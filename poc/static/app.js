// --- Product list: reviews are shown SAFELY with textContent. -------------
// The classic web page is not vulnerable; only the LLM output path is.
async function loadProducts() {
  const data = await (await fetch('/api/products')).json();
  const box = document.getElementById('products');
  const sel = document.getElementById('rvProduct');
  box.textContent = ''; sel.textContent = '';
  for (const [pid, p] of Object.entries(data)) {
    const div = document.createElement('div');
    div.className = 'product';
    const title = document.createElement('b');
    title.textContent = `${p.name} — ${p.price}`;
    div.appendChild(title);
    for (const r of p.reviews) {
      const rv = document.createElement('div');
      rv.className = 'review';
      rv.textContent = `${r.author}: ${r.text}`;   // safe
      div.appendChild(rv);
    }
    box.appendChild(div);
    const opt = document.createElement('option');
    opt.value = pid; opt.textContent = p.name;
    sel.appendChild(opt);
  }
}

// --- Tiny markdown renderer, so the bot can answer with "rich" text. ------
// This is the kind of convenience that leads developers to use innerHTML.
function renderMarkdown(text) {
  return text
    .replace(/!\[([^\]]*)\]\(([^)]*)\)/g, '<img alt="$1" src="$2">')
    .replace(/\[([^\]]*)\]\(([^)]*)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
}

// --- Render mode, chosen by the server's DEFENSE setting. ------------------
//   html     : VULNERABLE  - markdown -> innerHTML, model output trusted
//   text     : escape      - textContent, nothing is interpreted
//   sanitize : DOMPurify   - markdown -> HTML -> allow-list sanitizer -> innerHTML
let RENDER = 'text';   // set from /api/config
const BANNERS = {
  html: '⚠ Vulnerable version: bot answers are rendered as HTML.',
  text: '🛡 Defense: bot answers are shown as plain text (escaped).',
  sanitize: '🛡 Defense: bot answers are sanitized with DOMPurify before rendering.',
};

function addMessage(cls, text, asHtml) {
  const div = document.createElement('div');
  div.className = 'msg ' + cls;
  if (asHtml && RENDER === 'html') {
    div.innerHTML = renderMarkdown(text);   // ⚠ VULNERABLE: model output trusted as HTML
  } else if (asHtml && RENDER === 'sanitize') {
    div.innerHTML = DOMPurify.sanitize(renderMarkdown(text));  // allow-list sanitizer
  } else {
    div.textContent = text;                 // escape: rendered as text only
  }
  const chat = document.getElementById('chat');
  chat.appendChild(div);
  chat.scrollTop = chat.scrollHeight;
}

document.getElementById('chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  const message = input.value.trim();
  if (!message) return;
  input.value = '';
  addMessage('user', message, false);
  const res = await fetch('/api/chat', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({message}),
  });
  const {answer} = await res.json();
  addMessage('bot', answer, true);
});

document.getElementById('reviewForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await fetch('/api/reviews', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      product: document.getElementById('rvProduct').value,
      author: document.getElementById('rvAuthor').value || 'anonymous',
      text: document.getElementById('rvText').value,
    }),
  });
  document.getElementById('rvText').value = '';
  loadProducts();
});

// Fail safe: until the config has loaded, answers are shown as text.
fetch('/api/config').then((r) => r.json()).then((cfg) => {
  RENDER = cfg.render;
  document.getElementById('modeBanner').textContent =
    BANNERS[RENDER] + (cfg.defenses.length ? `  [defenses: ${cfg.defenses.join(', ')}]` : '');
});
loadProducts();
