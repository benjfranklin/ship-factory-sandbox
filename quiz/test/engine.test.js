import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, scoreAnswer, MAX_PLAYERS } from '../server/engine.js';

const quiz = {
  title: 'T',
  questions: [
    { type: 'choice', text: 'a', options: ['x', 'y', 'z'], correct: 1, timeLimit: 10 },
    { type: 'truefalse', text: 'b', options: ['True', 'False'], correct: 0, timeLimit: 10 },
  ],
};

function setup() {
  let t = 1000;
  const clock = { now: () => t, advance: (ms) => (t += ms) };
  const game = createGame(quiz, { now: clock.now });
  return { game, clock };
}

test('AC1: scoring gives 0 for wrong and 500..1000 for correct', () => {
  assert.equal(scoreAnswer(false, 10000, 10000), 0);
  assert.equal(scoreAnswer(true, 10000, 10000), 1000);
  assert.equal(scoreAnswer(true, 0, 10000), 500);
  assert.equal(scoreAnswer(true, 5000, 10000), 750);
  assert.equal(scoreAnswer(true, -50, 10000), 500);
  assert.equal(scoreAnswer(true, 99999, 10000), 1000);
});

test('AC1: a slower correct answer never scores more', () => {
  let prev = Infinity;
  for (let remaining = 20000; remaining >= 0; remaining -= 37) {
    const s = scoreAnswer(true, remaining, 20000);
    assert.ok(s <= prev);
    prev = s;
  }
});

test('AC1: speed affects the score in a game; missing answers score 0', () => {
  const { game, clock } = setup();
  const a = game.addPlayer('A', 'ta').player;
  const b = game.addPlayer('B', 'tb').player;
  const c = game.addPlayer('C', 'tc').player;
  game.start();
  game.submitAnswer(a.id, 1); // instant: 1000
  clock.advance(5000);
  game.submitAnswer(b.id, 1); // half: 750
  clock.advance(5000);
  assert.ok(game.closeQuestion());
  assert.deepEqual([a.score, b.score, c.score], [1000, 750, 0]);
  assert.deepEqual(game.reveal.spread, [0, 2, 0]);
});

test('AC1: ties share a rank and keep join order', () => {
  const { game } = setup();
  const a = game.addPlayer('A', 'ta').player;
  const b = game.addPlayer('B', 'tb').player;
  const c = game.addPlayer('C', 'tc').player;
  game.start();
  game.submitAnswer(c.id, 1);
  game.submitAnswer(a.id, 1);
  game.submitAnswer(b.id, 0);
  const r = game.ranking();
  assert.deepEqual(r.map((x) => [x.nickname, x.rank]), [['A', 1], ['C', 1], ['B', 3]]);
});

test('AC2: answers lock, late answers and bad choices are ignored', () => {
  const { game, clock } = setup();
  const a = game.addPlayer('A', 'ta').player;
  game.addPlayer('B', 'tb');
  game.start();
  assert.equal(game.submitAnswer(a.id, 7).ok, false);
  assert.equal(game.submitAnswer(a.id, 'x').ok, false);
  assert.equal(game.submitAnswer(a.id, 0).ok, true);
  assert.equal(game.submitAnswer(a.id, 1).ok, false);
  assert.equal(game.answers.get(a.id).choice, 0);
  clock.advance(10000); // exactly the deadline
  assert.equal(game.submitAnswer(2, 1).ok, false);
  assert.ok(game.closeQuestion());
  assert.equal(game.closeQuestion(), false);
});

test('AC2: closes when all connected players answered; disconnected do not block', () => {
  const { game } = setup();
  const a = game.addPlayer('A', 'ta').player;
  const b = game.addPlayer('B', 'tb').player;
  const c = game.addPlayer('C', 'tc').player;
  game.start();
  assert.deepEqual(game.disconnectPlayer(c.id), { closed: false });
  assert.equal(game.submitAnswer(a.id, 1).closed, false);
  assert.equal(game.phase, 'question');
  assert.equal(game.submitAnswer(b.id, 1).closed, true);
  assert.equal(game.phase, 'reveal');
});

test('AC2: a player disconnecting can close the question', () => {
  const { game } = setup();
  const a = game.addPlayer('A', 'ta').player;
  const b = game.addPlayer('B', 'tb').player;
  game.start();
  game.submitAnswer(a.id, 1);
  assert.deepEqual(game.disconnectPlayer(b.id), { closed: true });
});

test('AC2: pause holds the remaining time and refuses answers', () => {
  const { game, clock } = setup();
  const a = game.addPlayer('A', 'ta').player;
  game.start();
  clock.advance(4000);
  assert.ok(game.pause());
  clock.advance(60000);
  assert.equal(game.submitAnswer(a.id, 1).ok, false);
  assert.ok(game.resume());
  assert.equal(game.remainingMs(), 6000);
});

test('AC3: nickname validation, uniqueness, started and full', () => {
  const { game } = setup();
  assert.equal(game.addPlayer('   ', 't').error, 'invalid_nickname');
  assert.equal(game.addPlayer('x'.repeat(21), 't').error, 'invalid_nickname');
  assert.equal(game.addPlayer(42, 't').error, 'invalid_nickname');
  assert.equal(game.addPlayer('  Ann  ', 't1').player.nickname, 'Ann');
  assert.equal(game.addPlayer('ANN', 't2').error, 'nickname_taken');
  assert.equal(game.addPlayer('x'.repeat(20), 't3').ok, true);
  for (let i = 2; i < MAX_PLAYERS; i++) assert.equal(game.addPlayer(`p${i}`, `t${i}`).ok, true);
  assert.equal(game.addPlayer('late', 'tl').error, 'room_full');
  game.start();
  assert.equal(game.addPlayer('late2', 'tl').error, 'started');
});

test('AC5: rejoin by token or by nickname of a disconnected player only', () => {
  const { game } = setup();
  const a = game.addPlayer('Ann', 'ta').player;
  game.addPlayer('Bob', 'tb');
  game.start();
  game.submitAnswer(a.id, 1);
  assert.equal(game.rejoinPlayer({ nickname: 'ann' }).error, 'nickname_taken');
  game.disconnectPlayer(a.id);
  const r = game.rejoinPlayer({ nickname: 'ANN' });
  assert.equal(r.player.id, a.id);
  assert.ok(game.answers.has(a.id));
  game.disconnectPlayer(a.id);
  assert.equal(game.rejoinPlayer({ token: 'ta' }).player.id, a.id);
  assert.equal(game.rejoinPlayer({ nickname: 'Nobody' }).error, 'not_found');
  assert.equal(game.rejoinPlayer({ token: 'bad' }).error, 'not_found');
});

test('phases run lobby, question, reveal, question, reveal, finished', () => {
  const { game } = setup();
  assert.equal(game.start(), false);
  const a = game.addPlayer('A', 'ta').player;
  assert.equal(game.advance(), false);
  assert.ok(game.start());
  assert.equal(game.start(), false);
  game.submitAnswer(a.id, 1);
  assert.equal(game.phase, 'reveal');
  assert.ok(game.advance());
  assert.equal(game.index, 1);
  game.submitAnswer(a.id, 0);
  assert.ok(game.isLastQuestion());
  assert.ok(game.advance());
  assert.equal(game.phase, 'finished');
  assert.equal(game.advance(), false);
});
