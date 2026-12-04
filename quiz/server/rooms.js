import { randomBytes, randomInt } from 'node:crypto';
import { createGame } from './engine.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const IDLE_MS = 30 * 60 * 1000;

const ERROR_TEXT = {
  room_not_found: 'Room not found',
  invalid_nickname: 'Nickname must be 1 to 20 characters',
  nickname_taken: 'That nickname is taken',
  started: 'Game already started',
  room_full: 'Room full',
  not_found: 'Player not found in this game',
  quiz_not_found: 'Quiz not found',
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// A client is {send(obj), close()} plus the fields this module sets:
// role ('host' | 'player'), room, playerId.
export function createRegistry({ quizzes, now = Date.now, idleMs = IDLE_MS, onFinished } = {}) {
  const rooms = new Map();

  const newCode = () => {
    for (;;) {
      let code = '';
      for (let i = 0; i < 4; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!rooms.has(code)) return code;
    }
  };

  const fail = (client, reason) =>
    client.send({ type: 'error', reason, message: ERROR_TEXT[reason] ?? 'Error' });

  class Room {
    constructor(quiz) {
      this.code = newCode();
      this.quiz = quiz;
      this.hostToken = randomBytes(16).toString('hex');
      this.host = null;
      this.clients = new Map(); // playerId -> client
      this.timer = null;
      this.hostGoneAt = now();
      this.game = createGame(quiz, {
        now,
        onFinished: (ranking) => onFinished?.({ code: this.code, quiz, ranking }),
      });
    }

    // ----- views -----
    questionBase() {
      const g = this.game;
      const q = g.question();
      const msg = {
        type: 'question',
        index: g.index,
        total: this.quiz.questions.length,
        kind: q.type,
        text: q.text,
        options: q.options,
        deadline: g.deadline,
        remainingMs: g.paused ? g.pausedRemaining : g.remainingMs(),
        limitMs: g.limitMs(),
        serverNow: now(),
        paused: g.paused,
      };
      if (q.image) msg.image = q.image;
      return msg;
    }

    leaderboard() {
      const g = this.game;
      return g
        .ranking()
        .slice(0, 5)
        .map((r) => ({ nickname: r.nickname, score: r.score, rank: r.rank, change: g.rankChange(r.id) }));
    }

    revealBase() {
      const g = this.game;
      const q = g.question();
      return {
        type: 'reveal',
        index: g.index,
        total: this.quiz.questions.length,
        text: q.text,
        options: q.options,
        correct: g.reveal.correct,
        spread: g.reveal.spread,
        leaderboard: this.leaderboard(),
        last: g.isLastQuestion(),
      };
    }

    finalRanking() {
      return this.game.ranking().map(({ nickname, score, rank }) => ({ nickname, score, rank }));
    }

    hostView() {
      const g = this.game;
      switch (g.phase) {
        case 'lobby':
          return {
            type: 'lobby',
            code: this.code,
            quizTitle: this.quiz.title,
            players: [...g.players.values()].map((p) => ({ nickname: p.nickname, connected: p.connected })),
          };
        case 'question': {
          const connected = [...g.players.values()].filter((p) => p.connected).length;
          return { ...this.questionBase(), answered: g.answers.size, connected };
        }
        case 'reveal':
          return this.revealBase();
        default: {
          const ranking = this.finalRanking();
          return { type: 'finished', ranking, podium: ranking.filter((r) => r.rank <= 3) };
        }
      }
    }

    playerView(player) {
      const g = this.game;
      const rank = g.ranking().find((r) => r.id === player.id)?.rank;
      switch (g.phase) {
        case 'lobby':
          return { type: 'lobby', nickname: player.nickname, count: g.players.size };
        case 'question': {
          const a = g.answers.get(player.id);
          return { ...this.questionBase(), answer: a ? a.choice : null };
        }
        case 'reveal': {
          const r = g.reveal.results.get(player.id);
          return {
            ...this.revealBase(),
            you: { ...(r ?? { answered: false, choice: null, correct: false, points: 0 }), total: player.score, rank },
          };
        }
        default:
          return { type: 'finished', you: { total: player.score, rank }, players: g.players.size };
      }
    }

    sendHost() {
      this.host?.send(this.hostView());
    }

    sendPlayer(player) {
      this.clients.get(player.id)?.send(this.playerView(player));
    }

    broadcast() {
      this.sendHost();
      for (const p of this.game.players.values()) this.sendPlayer(p);
    }

    // ----- timers -----
    clearTimer() {
      clearTimeout(this.timer);
      this.timer = null;
    }

    armTimer() {
      this.clearTimer();
      const g = this.game;
      if (g.phase !== 'question' || g.paused) return;
      this.timer = setTimeout(() => this.close(), Math.max(0, g.deadline - now()));
      this.timer.unref?.();
    }

    // Closes the current question (once) and tells everyone.
    close() {
      if (this.game.closeQuestion()) this.closed();
    }

    // The engine has already moved to the reveal phase.
    closed() {
      this.clearTimer();
      this.broadcast();
    }

    // ----- connections -----
    attachHost(client) {
      const old = this.host;
      this.host = client;
      client.role = 'host';
      client.room = this;
      if (old && old !== client) {
        old.room = null;
        old.close();
      }
      if (this.game.resume()) {
        this.armTimer();
        this.broadcast();
      }
    }

    detachHost() {
      this.host = null;
      this.hostGoneAt = now();
      if (this.game.pause()) {
        this.clearTimer();
        this.broadcast();
      }
    }

    detachPlayer(client) {
      if (this.clients.get(client.playerId) !== client) return;
      this.clients.delete(client.playerId);
      const { closed } = this.game.disconnectPlayer(client.playerId);
      if (closed) this.closed();
      else if (this.game.phase === 'lobby' || this.game.phase === 'question') this.sendHost();
    }

    join(client, { nickname, token }) {
      const g = this.game;
      let result;
      const existing = g.findByToken(token) ?? g.findByNickname(nickname);
      if (existing) {
        result = g.rejoinPlayer({ token, nickname });
      } else if (typeof nickname === 'string') {
        result = g.addPlayer(nickname, randomBytes(16).toString('hex'));
      } else {
        result = { ok: false, error: 'not_found' };
      }
      if (!result.ok) return fail(client, result.error);
      const { player } = result;
      const old = this.clients.get(player.id);
      if (old && old !== client) {
        old.room = null;
        old.close();
      }
      this.clients.set(player.id, client);
      client.role = 'player';
      client.room = this;
      client.playerId = player.id;
      client.send({ type: 'joined', code: this.code, nickname: player.nickname, token: player.token });
      this.sendPlayer(player);
      if (g.phase === 'lobby' || g.phase === 'question') this.sendHost();
    }

    start() {
      if (this.game.start()) {
        this.armTimer();
        this.broadcast();
      }
    }

    next() {
      if (this.game.advance()) {
        this.armTimer();
        this.broadcast();
      }
    }

    answer(client, choice) {
      const r = this.game.submitAnswer(client.playerId, choice);
      if (!r.ok) return;
      if (r.closed) return this.closed();
      client.send({ type: 'answered', choice });
      this.sendHost();
    }

    shutdown() {
      this.clearTimer();
      for (const c of [this.host, ...this.clients.values()]) c?.close();
    }
  }

  function handle(client, raw) {
    let msg;
    try {
      msg = typeof raw === 'string' ? JSON.parse(raw) : null;
    } catch {
      return;
    }
    if (!isObj(msg) || typeof msg.type !== 'string') return;

    if (!client.room) {
      if (client.role) return;
      if (msg.type === 'host') return hostMessage(client, msg);
      if (msg.type === 'join') return joinMessage(client, msg);
      return;
    }
    const room = client.room;
    if (client.role === 'host') {
      if (msg.type === 'start') room.start();
      else if (msg.type === 'next') room.next();
    } else if (client.role === 'player' && msg.type === 'answer') {
      room.answer(client, msg.choice);
    }
  }

  function hostMessage(client, msg) {
    let room;
    if (typeof msg.code === 'string') {
      room = rooms.get(msg.code.toUpperCase());
      if (!room || typeof msg.hostToken !== 'string' || room.hostToken !== msg.hostToken) {
        return fail(client, 'room_not_found');
      }
    } else if (typeof msg.quizId === 'string') {
      const quiz = quizzes.find((q) => q.id === msg.quizId);
      if (!quiz) return fail(client, 'quiz_not_found');
      room = new Room(quiz);
      rooms.set(room.code, room);
    } else {
      return;
    }
    room.attachHost(client);
    client.send({ type: 'hosted', code: room.code, hostToken: room.hostToken, quizTitle: room.quiz.title });
    room.sendHost();
  }

  function joinMessage(client, msg) {
    if (typeof msg.code !== 'string') return;
    const room = rooms.get(msg.code.trim().toUpperCase());
    if (!room) return fail(client, 'room_not_found');
    const nickname = typeof msg.nickname === 'string' ? msg.nickname : undefined;
    const token = typeof msg.token === 'string' ? msg.token : undefined;
    room.join(client, { nickname, token });
  }

  function disconnect(client) {
    const room = client.room;
    if (!room) return;
    client.room = null;
    if (client.role === 'host') {
      if (room.host === client) room.detachHost();
    } else {
      room.detachPlayer(client);
    }
  }

  return {
    rooms,
    handle,
    disconnect,
    get: (code) => rooms.get(code),
    // Closes rooms whose host has been away for idleMs.
    sweep() {
      for (const [code, room] of rooms) {
        if (!room.host && now() - room.hostGoneAt >= idleMs) {
          room.shutdown();
          rooms.delete(code);
        }
      }
    },
    closeAll() {
      for (const room of rooms.values()) room.shutdown();
      rooms.clear();
    },
  };
}
