// End-to-end tests over real WebSockets (AC4, AC5, AC7, AC8). They need the
// `ws` and `qrcode` packages (npm install in quiz/) and open a local socket.
import test from 'node:test';
import assert from 'node:assert/strict';

let startServer = null;
try {
  ({ startServer } = await import('../server/index.js'));
} catch (err) {
  if (err.code !== 'ERR_MODULE_NOT_FOUND') throw err;
}
const skip = startServer ? false : 'dependencies not installed (run npm install in quiz/)';

const quiz = {
  id: 'q',
  title: 'Quiz',
  questions: [
    { type: 'choice', text: 'one', options: ['a', 'b', 'c', 'd'], correct: 2, timeLimit: 5 },
    { type: 'truefalse', text: 'two', options: ['True', 'False'], correct: 0, timeLimit: 5 },
  ],
};

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const c = { ws, inbox: [], waiters: [] };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      c.inbox.push({ m, at: performance.now() });
      c.waiters = c.waiters.filter((w) => !w(m));
    };
    c.send = (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m));
    c.next = (type, pred = () => true) =>
      new Promise((res, rej) => {
        const found = c.inbox.findLast((x) => x.m.type === type && pred(x.m));
        if (found) return res(found.m);
        const t = setTimeout(() => rej(new Error(`timeout waiting for ${type}`)), 5000);
        c.waiters.push((m) => {
          if (m.type !== type || !pred(m)) return false;
          clearTimeout(t);
          res(m);
          return true;
        });
      });
    // Wait for a message of this type received after now.
    c.fresh = (type, pred) => {
      c.inbox = c.inbox.filter((x) => x.m.type !== type);
      return c.next(type, pred);
    };
    ws.onopen = () => resolve(c);
    ws.onerror = () => reject(new Error('ws error'));
  });
}

async function withServer(fn) {
  const srv = await startServer({ quizzes: [quiz] });
  try {
    await fn(srv.port);
  } finally {
    await srv.close();
  }
}

async function host(port) {
  const h = await connect(port);
  h.send({ type: 'host', quizId: 'q' });
  const { code, hostToken } = await h.next('hosted');
  return { h, code, hostToken };
}

async function player(port, code, nickname) {
  const p = await connect(port);
  p.send({ type: 'join', code, nickname });
  const joined = await p.next('joined');
  return { p, token: joined.token };
}

test('AC4: a full game over WebSocket', { skip }, async () => {
  await withServer(async (port) => {
    const { h, code } = await host(port);
    const { p: a } = await player(port, code, 'Ann');
    const { p: b } = await player(port, code, 'Bob');
    await h.next('lobby', (m) => m.players.length === 2);
    h.send({ type: 'start' });
    const q = await a.next('question');
    assert.equal(q.text, 'one');
    assert.equal('correct' in q, false);
    assert.ok(q.deadline > q.serverNow);
    a.send({ type: 'answer', choice: 2 });
    b.send({ type: 'answer', choice: 0 });
    const r = await h.next('reveal');
    assert.equal(r.correct, 2);
    assert.deepEqual(r.spread, [1, 0, 1, 0]);
    assert.equal(r.leaderboard[0].nickname, 'Ann');
    const ra = await a.next('reveal');
    assert.equal(ra.you.correct, true);
    h.send({ type: 'next' });
    await b.next('question', (m) => m.text === 'two');
    a.send({ type: 'answer', choice: 0 });
    b.send({ type: 'answer', choice: 0 });
    await h.next('reveal', (m) => m.index === 1);
    h.send({ type: 'next' });
    const fin = await h.next('finished');
    assert.equal(fin.podium[0].nickname, 'Ann');
    assert.equal((await b.next('finished')).you.rank, 2);
  });
});

test('AC5: dropped players rejoin with their score; takeover is refused', { skip }, async () => {
  await withServer(async (port) => {
    const { h, code } = await host(port);
    const { p: a, token } = await player(port, code, 'Ann');
    const { p: b } = await player(port, code, 'Bob');
    h.send({ type: 'start' });
    await a.next('question');
    a.send({ type: 'answer', choice: 2 });
    await a.next('answered');
    const thief = await connect(port);
    thief.send({ type: 'join', code, nickname: 'ann' });
    assert.equal((await thief.next('error')).reason, 'nickname_taken');
    a.ws.close();
    await h.next('question', (m) => m.connected === 1);
    const a2 = await connect(port);
    a2.send({ type: 'join', code, token });
    assert.equal((await a2.next('question')).answer, 2);
    b.send({ type: 'answer', choice: 0 });
    const ra = await a2.next('reveal');
    assert.ok(ra.you.total >= 500);
  });
});

test('AC7: garbage over the socket does not crash the server', { skip }, async () => {
  await withServer(async (port) => {
    const { h, code } = await host(port);
    const { p } = await player(port, code, 'Ann');
    const junk = await connect(port);
    for (const m of ['{', 'null', '[1]', '{"type":1}', '{"type":"start"}', '{"type":"answer","choice":0}']) {
      junk.send(m);
    }
    p.send({ type: 'start' });
    p.send({ type: 'next' });
    junk.ws.send(new Uint8Array([1, 2, 3]));
    junk.ws.send('x'.repeat(10000)); // over the payload limit: socket is dropped
    // The room still works.
    const { p: b } = await player(port, code, 'Bob');
    h.send({ type: 'start' });
    assert.equal((await b.next('question')).text, 'one');
    assert.equal(inboxHas(p, 'reveal'), false);
  });
});
const inboxHas = (c, type) => c.inbox.some((x) => x.m.type === type);

test('AC6/AC9: HTTP serves quizzes and a join-only QR code', { skip }, async () => {
  await withServer(async (port) => {
    const list = await (await fetch(`http://127.0.0.1:${port}/api/quizzes`)).json();
    assert.deepEqual(list, [{ id: 'q', title: 'Quiz', questions: 2 }]);
    const ok = await fetch(`http://127.0.0.1:${port}/api/qr?text=${encodeURIComponent('http://192.168.1.5:3000/play.html?code=ABCD')}`);
    assert.equal(ok.status, 200);
    assert.match(await ok.text(), /<svg/);
    const bad = await fetch(`http://127.0.0.1:${port}/api/qr?text=hello`);
    assert.equal(bad.status, 400);
    assert.equal((await fetch(`http://127.0.0.1:${port}/..%2fpackage.json`)).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${port}/play.html`)).status, 200);
  });
});

test('AC8: 50 players play a full game and each reveal arrives within 1 second', { skip }, async () => {
  await withServer(async (port) => {
    const { h, code } = await host(port);
    const players = [];
    for (let i = 0; i < 50; i++) players.push((await player(port, code, `player${i}`)).p);
    assert.equal((await h.next('lobby', (m) => m.players.length === 50)).players.length, 50);
    const extra = await connect(port);
    extra.send({ type: 'join', code, nickname: 'one-too-many' });
    assert.equal((await extra.next('error')).reason, 'room_full');
    h.send({ type: 'start' });
    for (let qi = 0; qi < 2; qi++) {
      await Promise.all(players.map((p) => p.next('question', (m) => m.index === qi)));
      const sentAt = performance.now();
      for (const p of players) p.send({ type: 'answer', choice: qi === 0 ? 2 : 0 });
      const reveals = await Promise.all(
        [h, ...players].map((c) => c.next('reveal', (m) => m.index === qi)),
      );
      assert.equal(reveals.length, 51);
      for (const c of [h, ...players]) {
        const got = c.inbox.findLast((x) => x.m.type === 'reveal' && x.m.index === qi);
        assert.ok(got.at - sentAt < 1000, `reveal took ${got.at - sentAt} ms`);
      }
      h.send({ type: 'next' });
    }
    assert.equal((await h.next('finished')).ranking.length, 50);
  });
});
