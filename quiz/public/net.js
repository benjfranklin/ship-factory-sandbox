// Shared helpers: auto-reconnecting WebSocket, DOM building and countdown.
// All dynamic text goes through textContent, never innerHTML.

export function connect({ onOpen, onMessage, onStatus }) {
  let ws;
  let delay = 500;
  function open() {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${scheme}://${location.host}/ws`);
    ws.onopen = () => {
      delay = 500;
      onStatus(true);
      onOpen();
    };
    ws.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg && typeof msg.type === 'string') onMessage(msg);
    };
    ws.onclose = () => {
      onStatus(false);
      setTimeout(open, delay);
      delay = Math.min(delay * 2, 8000);
    };
  }
  open();
  return {
    send(obj) {
      if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
    },
  };
}

// el('div', {class: 'x', onclick: fn}, 'text', childNode)
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === undefined || c === null || c === false) continue;
    node.append(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return node;
}

export const OPTION_STYLES = [
  { cls: 'opt0', shape: '▲' },
  { cls: 'opt1', shape: '◆' },
  { cls: 'opt2', shape: '●' },
  { cls: 'opt3', shape: '■' },
];

// Keeps `node` showing the seconds left for a question message; returns a stop function.
export function countdown(node, msg) {
  const offset = msg.serverNow - Date.now();
  const tick = () => {
    const left = msg.paused ? msg.remainingMs : msg.deadline - (Date.now() + offset);
    node.textContent = String(Math.max(0, Math.ceil(left / 1000)));
  };
  tick();
  if (msg.paused) return () => {};
  const id = setInterval(tick, 200);
  return () => clearInterval(id);
}

export function load(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
export function save(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable: rejoin by nickname still works
  }
}
