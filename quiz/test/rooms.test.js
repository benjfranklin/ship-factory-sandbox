// Protocol-level tests of the room registry with in-memory clients (no sockets).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry } from '../server/rooms.js';

const quiz = {
  id: 'q',
  title: 'Quiz',
  questions: [
    { type: 'choice', text: 'one', options: ['a', 'b', 'c'], correct: 1, timeLimit: 0.15 },
    { type: 'truefalse', text: 'two', options: ['True', 'False'], correct: 0, timeLimit: 0.15 },
  ],
};

function fake() {
  const c = { inbox: [], closed: false };
  c.send = (m) => c.inbox.push(m);
  c.close = () => {
    c.closed = true;
  };
  c.last = (type) => c.inbox.findLast((m) => m.type === type);
  return c;
}
const say = (reg, c, msg) => reg.handle(c, typeof msg === 'string' ? msg : JSON.stringify(msg));

function openRoom(reg) {
  const host = fake();
  say(reg, host, { type: 'host', quizId: 'q' });
  return { host, code: host.last('hosted').code };
}
function addPlayer(reg, code, nickname) {
  const p = fake();
  say(reg, p, { type: 'join', code, nickname });
  return p;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('AC3: join validation through the protocol', () => {
  const reg = createRegistry({ quizzes: [quiz] });
  const { code } = openRoom(reg);
  assert.match(code, /^[A-HJ-NP-Z2-9]{4}$/);
  const bad = fake();
  say(reg, bad, { type: 'join', code: 'ZZZZ', nickname: 'x' });
  assert.equal(bad.last('error').reason, 'room_not_found');
  const p = addPlayer(reg, code.toLowerCase(), '  Ann ');
  assert.equal(p.last('joined').nickname, 'Ann');
  assert.equal(addPlayer(reg, code, 'ann').last('error').reason, 'nickname_taken');
  assert.equal(addPlayer(reg, code, '').last('error').reason, 'invalid_nickname');
  for (let i = 1; i < 50; i++) assert.ok(addPlayer(reg, code, `p${i}`).last('joined'));
  assert.equal(addPlayer(reg, code, 'extra').last('error').reason, 'room_full');
  reg.closeAll();
});

test('AC3: no joins after the game starts', () => {
  const reg = createRegistry({ quizzes: [quiz] });
  const { host, code } = openRoom(reg);
  addPlayer(reg, code, 'Ann');
  say(reg, host, { type: 'start' });
  assert.equal(addPlayer(reg, code, 'Bob').last('error').reason, 'started');
  reg.closeAll();
});

test('AC4: full game with the correct answer withheld until reveal', () => {
  const reg = createRegistry({ quizzes: [quiz] });
  const { host, code } = openRoom(reg);
  const a = addPlayer(reg, code, 'Ann');
  const b = addPlayer(reg, code, 'Bob');
  assert.equal(host.last('lobby').players.length, 2);
  say(reg, host, { type: 'start' });
  for (const c of [host, a, b]) {
    const q = c.last('question');
    assert.equal(q.text, 'one');
    assert.equal('correct' in q, false);
    assert.equal(q.options.length, 3);
  }
  say(reg, a, { type: 'answer', choice: 1 });
  assert.equal(host.last('question').answered, 1);
  assert.equal(a.last('reveal'), undefined);
  say(reg, b, { type: 'answer', choice: 0 });
  const r = host.last('reveal');
  assert.equal(r.correct, 1);
  assert.deepEqual(r.spread, [1, 1, 0]);
  assert.equal(r.leaderboard[0].nickname, 'Ann');
  assert.equal(a.last('reveal').you.correct, true);
  assert.ok(a.last('reveal').you.points >= 500);
  assert.equal(b.last('reveal').you.points, 0);
  say(reg, host, { type: 'next' });
  assert.equal(b.last('question').text, 'two');
  say(reg, a, { type: 'answer', choice: 0 });
  say(reg, b, { type: 'answer', choice: 0 });
  assert.equal(host.last('reveal').last, true);
  say(reg, host, { type: 'next' });
  const fin = host.last('finished');
  assert.deepEqual(fin.podium.map((p) => p.nickname), ['Ann', 'Bob']);
  assert.equal(a.last('finished').you.rank, 1);
  assert.equal(b.last('finished').you.rank, 2);
  reg.closeAll();
});

test('AC2: the timer closes the question and late answers are ignored', async () => {
  const reg = createRegistry({ quizzes: [quiz] });
  const { host, code } = openRoom(reg);
  const a = addPlayer(reg, code, 'Ann');
  addPlayer(reg, code, 'Bob');
  say(reg, host, { type: 'start' });
  assert.equal(host.last('reveal'), undefined);
  await wait(300);
  assert.equal(host.last('reveal').spread.reduce((x, y) => x + y), 0);
  say(reg, a, { type: 'answer', choice: 1 });
  assert.equal(host.last('reveal').spread.reduce((x, y) => x + y), 0);
  reg.closeAll();
});

test('AC5: rejoin by token and nickname keeps score and answered state', () => {
  const reg = createRegistry({ quizzes: [quiz] });
  const { host, code } = openRoom(reg);
  const a = addPlayer(reg, code, 'Ann');
  addPlayer(reg, code, 'Bob');
  const token = a.last('joined').token;
  say(reg, host, { type: 'start' });
  say(reg, a, { type: 'answer', choice: 1 });
  // A connected nickname cannot be taken over.
  const thief = fake();
  say(reg, thief, { type: 'join', code, nickname: 'Ann' });
  assert.equal(thief.last('error').reason, 'nickname_taken');
  reg.disconnect(a);
  assert.equal(host.last('question').answered, 1);
  const a2 = fake();
  say(reg, a2, { type: 'join', code, token });
  assert.equal(a2.last('question').answer, 1);
  reg.disconnect(a2);
  const a3 = fake();
  say(reg, a3, { type: 'join', code, nickname: 'ann' });
  assert.equal(a3.last('joined').token, token);
  // Token rejoin replaces a still-connected old socket.
  const a4 = fake();
  say(reg, a4, { type: 'join', code, token });
  assert.equal(a3.closed, true);
  reg.closeAll();
});

test('AC5: a disconnected player does not block closing, and rejoin keeps the score', () => {
  const reg = createRegistry({ quizzes: [quiz] });
  const { host, code } = openRoom(reg);
  const a = addPlayer(reg, code, 'Ann');
  const b = addPlayer(reg, code, 'Bob');
  say(reg, host, { type: 'start' });
  reg.disconnect(b);
  say(reg, a, { type: 'answer', choice: 1 });
  assert.ok(host.last('reveal'));
  const b2 = fake();
  say(reg, b2, { type: 'join', code, nickname: 'Bob' });
  assert.equal(b2.last('reveal').you.answered, false);
  assert.equal(b2.last('reveal').you.total, 0);
  reg.disconnect(a);
  const a2 = fake();
  say(reg, a2, { type: 'join', code, nickname: 'Ann' });
  assert.ok(a2.last('reveal').you.total >= 500);
  reg.closeAll();
});

test('host disconnect pauses the question and resumes with the host token', async () => {
  const reg = createRegistry({ quizzes: [{ ...quiz, questions: [{ ...quiz.questions[0], timeLimit: 0.3 }] }] });
  const { host, code } = openRoom(reg);
  const a = addPlayer(reg, code, 'Ann');
  const token = host.last('hosted').hostToken;
  say(reg, host, { type: 'start' });
  reg.disconnect(host);
  assert.equal(a.last('question').paused, true);
  await wait(500);
  assert.equal(a.last('reveal'), undefined);
  say(reg, a, { type: 'answer', choice: 1 });
  assert.equal(a.last('answered'), undefined);
  const wrong = fake();
  say(reg, wrong, { type: 'host', code, hostToken: 'nope' });
  assert.equal(wrong.last('error').reason, 'room_not_found');
  const host2 = fake();
  say(reg, host2, { type: 'host', code, hostToken: token });
  assert.equal(host2.last('question').paused, false);
  assert.equal(a.last('question').paused, false);
  await wait(500);
  assert.ok(a.last('reveal'));
  reg.closeAll();
});

test('AC7: malformed, out-of-order and wrong-role messages change nothing', () => {
  const reg = createRegistry({ quizzes: [quiz] });
  const { host, code } = openRoom(reg);
  const a = addPlayer(reg, code, 'Ann');
  const stranger = fake();
  const before = [host.inbox.length, a.inbox.length];
  for (const m of ['', 'not json', 'null', '[]', '42', '{}', '{"type":5}', '{"type":"zzz"}', { type: 'start' }, { type: 'next' }, { type: 'answer', choice: 0 }, { type: 'join' }, { type: 'join', code: 5 }, { type: 'host', quizId: 'nope' }, { type: 'host', code: {}, hostToken: [] }]) {
    say(reg, stranger, m);
  }
  // Player trying host actions, host answering, answers in the lobby, double join.
  say(reg, a, { type: 'start' });
  say(reg, a, { type: 'next' });
  say(reg, a, { type: 'answer', choice: 0 });
  say(reg, a, { type: 'join', code, nickname: 'Other' });
  say(reg, host, { type: 'answer', choice: 0 });
  say(reg, host, { type: 'next' });
  assert.equal(reg.get(code).game.phase, 'lobby');
  assert.equal(reg.get(code).game.players.size, 1);
  assert.equal(host.inbox.length, before[0]);
  assert.equal(a.inbox.length, before[1]);
  say(reg, host, { type: 'start' });
  say(reg, a, { type: 'answer', choice: 'x' });
  say(reg, a, { type: 'answer', choice: 99 });
  say(reg, a, { type: 'answer', choice: 1 });
  say(reg, a, { type: 'answer', choice: 0 });
  assert.equal(reg.get(code).game.phase, 'reveal');
  assert.equal(reg.get(code).game.players.get(1).score >= 500, true);
  say(reg, host, { type: 'start' });
  assert.equal(reg.get(code).game.phase, 'reveal');
  reg.closeAll();
});

test('idle rooms without a host are closed after the idle time', () => {
  let t = 0;
  const reg = createRegistry({ quizzes: [quiz], now: () => t, idleMs: 1000 });
  const { host, code } = openRoom(reg);
  reg.disconnect(host);
  t = 999;
  reg.sweep();
  assert.ok(reg.get(code));
  t = 1000;
  reg.sweep();
  assert.equal(reg.get(code), undefined);
});

test('AC8: 50 players finish a game and all get each reveal within 1 second', () => {
  const reg = createRegistry({ quizzes: [quiz] });
  const { host, code } = openRoom(reg);
  const players = [];
  for (let i = 0; i < 50; i++) players.push(addPlayer(reg, code, `player${i}`));
  say(reg, host, { type: 'start' });
  for (let q = 0; q < 2; q++) {
    const t0 = performance.now();
    for (const p of players) say(reg, p, { type: 'answer', choice: q === 0 ? 1 : 0 });
    assert.ok(performance.now() - t0 < 1000);
    for (const c of [host, ...players]) assert.equal(c.last('reveal').index, q);
    say(reg, host, { type: 'next' });
  }
  assert.equal(host.last('finished').ranking.length, 50);
  reg.closeAll();
});
