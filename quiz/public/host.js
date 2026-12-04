import { connect, el, countdown, load, save, OPTION_STYLES } from './net.js';

const app = document.getElementById('app');
const status = document.getElementById('status');
const KEY = 'quizHost';
let saved = load(KEY); // {code, hostToken}
let stopCountdown = () => {};
let lanBase = null;
let last = null;

const conn = connect({
  onOpen() {
    if (saved) conn.send({ type: 'host', code: saved.code, hostToken: saved.hostToken });
    else showChooser();
  },
  onStatus(ok) {
    status.hidden = ok;
  },
  onMessage(msg) {
    if (msg.type === 'hosted') {
      saved = { code: msg.code, hostToken: msg.hostToken };
      save(KEY, saved);
    } else if (msg.type === 'error') {
      saved = null;
      save(KEY, null);
      showChooser(msg.message);
    } else {
      last = msg;
      render(msg);
    }
  },
});

fetch('/api/info')
  .then((r) => r.json())
  .then((info) => {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    if (local && info.lan && info.lan[0]) lanBase = `${location.protocol}//${info.lan[0]}:${location.port}`;
    if (last && last.type === 'lobby') render(last);
  })
  .catch(() => {});

function joinUrl(code) {
  return `${lanBase ?? location.origin}/play.html?code=${code}`;
}

function show(...nodes) {
  stopCountdown();
  stopCountdown = () => {};
  app.replaceChildren(...nodes);
}

async function showChooser(error) {
  let quizzes = [];
  try {
    quizzes = await (await fetch('/api/quizzes')).json();
  } catch {
    error = 'Could not load quizzes';
  }
  show(
    el('h1', { text: 'Party Quiz' }),
    error && el('div', { class: 'error', text: error }),
    el('h2', { text: 'Pick a quiz' }),
    el(
      'div',
      { class: 'quizlist' },
      quizzes.map((q) =>
        el('button', { type: 'button', onclick: () => conn.send({ type: 'host', quizId: q.id }) }, `${q.title} (${q.questions} questions)`),
      ),
    ),
    quizzes.length === 0 && el('p', { text: 'No quizzes found in quiz/quizzes.' }),
  );
}

function render(msg) {
  if (msg.type === 'lobby') return renderLobby(msg);
  if (msg.type === 'question') return renderQuestion(msg);
  if (msg.type === 'reveal') return renderReveal(msg);
  if (msg.type === 'finished') return renderFinished(msg);
}

function renderLobby(msg) {
  const url = joinUrl(msg.code);
  const start = el('button', { type: 'button', class: 'hostbtn', disabled: msg.players.length === 0, onclick: () => conn.send({ type: 'start' }) }, 'Start');
  show(
    el('h1', { text: msg.quizTitle }),
    el(
      'div',
      { class: 'lobby-grid' },
      el(
        'div',
        {},
        el('p', { class: 'muted', text: 'Join with this code' }),
        el('p', { class: 'code', text: msg.code }),
        el('p', { text: url }),
      ),
      el('div', { class: 'qr' }, el('img', { alt: `QR code to join: ${url}`, src: `/api/qr?text=${encodeURIComponent(url)}` })),
    ),
    el('h2', { text: `Players (${msg.players.length})` }),
    el('ul', { class: 'players' }, msg.players.map((p) => el('li', { class: p.connected ? '' : 'off', text: p.nickname }))),
    start,
  );
}

function optionBox(text, i, extra = '') {
  const s = OPTION_STYLES[i];
  return el('div', { class: `opt ${s.cls} ${extra}` }, el('span', { 'aria-hidden': 'true', text: s.shape }), el('span', { text }));
}

function renderQuestion(msg) {
  const timer = el('div', { class: 'countdown' });
  show(
    el('div', { class: 'qhead' }, el('span', { text: `Question ${msg.index + 1} of ${msg.total}` }), timer),
    msg.paused && el('div', { class: 'error', text: 'Paused: waiting for the host connection' }),
    el('h1', { class: 'qtext', text: msg.text }),
    msg.image && el('img', { class: 'qimg', alt: '', src: msg.image }),
    el('div', { class: 'options' }, msg.options.map((o, i) => optionBox(o, i))),
    el('p', { text: `${msg.answered} of ${msg.connected} answered` }),
  );
  stopCountdown = countdown(timer, msg);
}

function renderReveal(msg) {
  const max = Math.max(1, ...msg.spread);
  show(
    el('h1', { class: 'qtext', text: msg.text }),
    el('div', { class: 'options' }, msg.options.map((o, i) => optionBox(o, i, i === msg.correct ? 'right' : 'wrong'))),
    el(
      'div',
      { class: 'bars' },
      msg.options.map((o, i) =>
        el(
          'div',
          { class: 'bar' },
          el('span', { text: OPTION_STYLES[i].shape }),
          el('div', { class: `fill ${OPTION_STYLES[i].cls}`, style: `width:${(msg.spread[i] / max) * 100}%` }),
          el('span', { text: msg.spread[i] }),
        ),
      ),
    ),
    el('h2', { text: 'Leaderboard' }),
    el(
      'ol',
      { class: 'board' },
      msg.leaderboard.map((r) =>
        el('li', {}, el('span', { text: `${r.rank}. ${r.nickname}${r.change > 0 ? ` ▲${r.change}` : r.change < 0 ? ` ▼${-r.change}` : ''}` }), el('strong', { text: r.score })),
      ),
    ),
    el('button', { type: 'button', class: 'hostbtn', onclick: () => conn.send({ type: 'next' }) }, msg.last ? 'Finish' : 'Next'),
  );
}

function renderFinished(msg) {
  const byRank = (r) => msg.podium.filter((p) => p.rank === r);
  const step = (r) =>
    byRank(r).length
      ? el('div', { class: `step r${r}` }, el('h2', { text: `#${r}` }), byRank(r).map((p) => el('p', {}, el('strong', { text: p.nickname }), el('br'), `${p.score}`)))
      : null;
  show(
    el('h1', { text: 'Final results' }),
    el('div', { class: 'podium' }, step(2), step(1), step(3)),
    el('h2', { text: 'Full ranking' }),
    el('ol', { class: 'board full' }, msg.ranking.map((r) => el('li', {}, el('span', { text: `${r.rank}. ${r.nickname}` }), el('strong', { text: r.score })))),
    el(
      'button',
      {
        type: 'button',
        class: 'hostbtn',
        onclick: () => {
          saved = null;
          save(KEY, null);
          showChooser();
        },
      },
      'New game',
    ),
  );
}
