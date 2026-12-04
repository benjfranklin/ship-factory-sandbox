import { connect, el, countdown, load, save, OPTION_STYLES } from './net.js';

const app = document.getElementById('app');
const status = document.getElementById('status');
const KEY = 'quizPlayer';
const urlCode = (new URLSearchParams(location.search).get('code') ?? '').toUpperCase().slice(0, 4);
let saved = load(KEY); // {code, token, nickname}
if (saved && urlCode && saved.code !== urlCode) saved = null;
let stopCountdown = () => {};
let tryingSaved = false;

const conn = connect({
  onOpen() {
    if (saved) {
      tryingSaved = true;
      conn.send({ type: 'join', code: saved.code, token: saved.token, nickname: saved.nickname });
    } else {
      showForm();
    }
  },
  onStatus(ok) {
    status.hidden = ok;
  },
  onMessage(msg) {
    if (msg.type === 'joined') {
      saved = { code: msg.code, token: msg.token, nickname: msg.nickname };
      save(KEY, saved);
      tryingSaved = false;
    } else if (msg.type === 'error') {
      if (tryingSaved) {
        saved = null;
        save(KEY, null);
        tryingSaved = false;
      }
      showForm(msg.message);
    } else if (msg.type === 'lobby') renderLobby(msg);
    else if (msg.type === 'question') renderQuestion(msg);
    else if (msg.type === 'reveal') renderReveal(msg);
    else if (msg.type === 'finished') renderFinished(msg);
  },
});

function show(...nodes) {
  stopCountdown();
  stopCountdown = () => {};
  app.replaceChildren(...nodes);
}

function showForm(error) {
  const code = el('input', { name: 'code', placeholder: 'Room code', maxlength: '4', autocomplete: 'off', autocapitalize: 'characters', required: true, 'aria-label': 'Room code', value: urlCode });
  const nick = el('input', { name: 'nickname', placeholder: 'Nickname', maxlength: '20', autocomplete: 'off', required: true, 'aria-label': 'Nickname', value: saved?.nickname ?? '' });
  const form = el('form', { onsubmit: (e) => {
    e.preventDefault();
    conn.send({ type: 'join', code: code.value.trim(), nickname: nick.value });
  } },
    el('h1', { text: 'Join a quiz' }),
    error && el('div', { class: 'error', role: 'alert', text: error }),
    code,
    nick,
    el('button', { type: 'submit' }, 'Join'),
  );
  show(form);
}

function renderLobby(msg) {
  show(el('h1', { text: `You're in, ${msg.nickname}!` }), el('p', { text: 'Waiting for the host to start…' }), el('p', { class: 'muted', text: `${msg.count} players` }));
}

function renderQuestion(msg) {
  const timer = el('div', { class: 'countdown' });
  const chosen = msg.answer;
  const buttons = msg.options.map((o, i) =>
    el(
      'button',
      {
        type: 'button',
        class: `opt ${OPTION_STYLES[i].cls}${chosen === i ? ' chosen' : chosen !== null && chosen !== undefined ? ' wrong' : ''}`,
        disabled: chosen !== null && chosen !== undefined,
        onclick: () => {
          conn.send({ type: 'answer', choice: i });
          buttons.forEach((b, j) => {
            b.disabled = true;
            b.classList.add(j === i ? 'chosen' : 'wrong');
          });
          note.textContent = 'Answer locked in!';
        },
      },
      el('span', { 'aria-hidden': 'true', text: OPTION_STYLES[i].shape }),
      el('span', { text: o }),
    ),
  );
  const note = el('p', { role: 'status', text: chosen !== null && chosen !== undefined ? 'Answer locked in!' : msg.paused ? 'Paused…' : '' });
  show(
    el('div', { class: 'qhead' }, el('span', { text: `${msg.index + 1} / ${msg.total}` }), timer),
    el('p', { text: msg.text }),
    el('div', { class: 'options' }, buttons),
    note,
  );
  stopCountdown = countdown(timer, msg);
}

function renderReveal(msg) {
  const y = msg.you;
  const verdict = !y.answered ? "You didn't answer" : y.correct ? 'Correct!' : 'Wrong';
  show(
    el('h1', { text: verdict }),
    el('p', { class: 'result', text: `+${y.points} points` }),
    el('p', { text: `Total: ${y.total}` }),
    el('p', { class: 'big', text: `Rank ${y.rank}` }),
    el('p', { class: 'muted', text: `Correct answer: ${msg.options[msg.correct]}` }),
  );
}

function renderFinished(msg) {
  show(
    el('h1', { text: 'Game over' }),
    el('p', { class: 'big', text: `Rank ${msg.you.rank} of ${msg.players}` }),
    el('p', { class: 'result', text: `${msg.you.total} points` }),
    el(
      'button',
      {
        type: 'button',
        onclick: () => {
          saved = null;
          save(KEY, null);
          location.href = 'play.html';
        },
      },
      'Leave',
    ),
  );
}
