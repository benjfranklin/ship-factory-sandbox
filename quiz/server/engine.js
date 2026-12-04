// Pure game logic: no I/O, no timers, no global clock. Time comes from opts.now().

export const MAX_PLAYERS = 50;
export const MAX_NICKNAME = 20;

export function scoreAnswer(correct, remainingMs, limitMs) {
  if (!correct) return 0;
  const remaining = Math.min(Math.max(remainingMs, 0), limitMs);
  return 500 + Math.round((500 * remaining) / limitMs);
}

export function normalizeNickname(raw) {
  if (typeof raw !== 'string') return null;
  const nick = raw.trim();
  if (nick.length < 1 || nick.length > MAX_NICKNAME) return null;
  return nick;
}

export function createGame(quiz, opts = {}) {
  const now = opts.now ?? Date.now;
  const onFinished = opts.onFinished ?? (() => {});
  const players = new Map(); // id -> player, in join order
  let nextId = 1;
  const g = {
    quiz,
    phase: 'lobby', // lobby | question | reveal | finished
    index: -1,
    deadline: 0,
    paused: false,
    pausedRemaining: 0,
    answers: new Map(), // playerId -> {choice, remainingMs}
    reveal: null,
    prevRanks: null,
    players,
  };

  const question = () => quiz.questions[g.index];
  const limitMs = () => Math.round((question().timeLimit ?? 20) * 1000);
  const connectedPlayers = () => [...players.values()].filter((p) => p.connected);

  g.question = () => (g.index >= 0 ? question() : null);
  g.limitMs = limitMs;

  g.findByNickname = (nick) => {
    const n = normalizeNickname(nick);
    if (!n) return null;
    const lower = n.toLowerCase();
    return [...players.values()].find((p) => p.nickname.toLowerCase() === lower) ?? null;
  };
  g.findByToken = (token) =>
    typeof token === 'string' && token
      ? ([...players.values()].find((p) => p.token === token) ?? null)
      : null;

  g.addPlayer = (rawNickname, token) => {
    const nickname = normalizeNickname(rawNickname);
    if (!nickname) return { ok: false, error: 'invalid_nickname' };
    if (g.phase !== 'lobby') return { ok: false, error: 'started' };
    if (players.size >= MAX_PLAYERS) return { ok: false, error: 'room_full' };
    if (g.findByNickname(nickname)) return { ok: false, error: 'nickname_taken' };
    const player = {
      id: nextId++,
      nickname,
      token,
      connected: true,
      score: 0,
    };
    players.set(player.id, player);
    return { ok: true, player };
  };

  // Rejoin by token (always allowed) or by the nickname of a disconnected player.
  g.rejoinPlayer = ({ token, nickname } = {}) => {
    const byToken = g.findByToken(token);
    if (byToken) {
      byToken.connected = true;
      return { ok: true, player: byToken };
    }
    const byName = g.findByNickname(nickname);
    if (!byName) return { ok: false, error: 'not_found' };
    if (byName.connected) return { ok: false, error: 'nickname_taken' };
    byName.connected = true;
    return { ok: true, player: byName };
  };

  // Returns whether the disconnect closed the question.
  g.disconnectPlayer = (id) => {
    const p = players.get(id);
    if (!p) return { closed: false };
    p.connected = false;
    return { closed: maybeCloseEarly() };
  };

  g.allConnectedAnswered = () => {
    const connected = connectedPlayers();
    return connected.length > 0 && connected.every((p) => g.answers.has(p.id));
  };

  function maybeCloseEarly() {
    if (g.phase === 'question' && !g.paused && g.allConnectedAnswered()) {
      return g.closeQuestion();
    }
    return false;
  }

  function startQuestion(index) {
    g.prevRanks = new Map(g.ranking().map((r) => [r.id, r.rank]));
    g.index = index;
    g.phase = 'question';
    g.answers = new Map();
    g.reveal = null;
    g.paused = false;
    g.deadline = now() + limitMs();
  }

  g.start = () => {
    if (g.phase !== 'lobby' || players.size < 1) return false;
    startQuestion(0);
    return true;
  };

  g.submitAnswer = (playerId, choice) => {
    if (g.phase !== 'question' || g.paused) return { ok: false };
    if (!players.has(playerId) || g.answers.has(playerId)) return { ok: false };
    if (!Number.isInteger(choice) || choice < 0 || choice >= question().options.length) {
      return { ok: false };
    }
    const t = now();
    if (t >= g.deadline) return { ok: false };
    g.answers.set(playerId, { choice, remainingMs: g.deadline - t });
    return { ok: true, closed: maybeCloseEarly() };
  };

  // Runs at most once per question: later calls return false.
  g.closeQuestion = () => {
    if (g.phase !== 'question') return false;
    const q = question();
    const limit = limitMs();
    const spread = q.options.map(() => 0);
    const results = new Map();
    for (const p of players.values()) {
      const a = g.answers.get(p.id);
      if (!a) {
        results.set(p.id, { answered: false, choice: null, correct: false, points: 0 });
        continue;
      }
      spread[a.choice]++;
      const correct = a.choice === q.correct;
      const points = scoreAnswer(correct, a.remainingMs, limit);
      p.score += points;
      results.set(p.id, { answered: true, choice: a.choice, correct, points });
    }
    g.phase = 'reveal';
    g.paused = false;
    g.reveal = { correct: q.correct, spread, results };
    return true;
  };

  g.advance = () => {
    if (g.phase !== 'reveal') return false;
    if (g.index + 1 < quiz.questions.length) {
      startQuestion(g.index + 1);
    } else {
      g.phase = 'finished';
      onFinished(g.ranking());
    }
    return true;
  };

  g.isLastQuestion = () => g.index === quiz.questions.length - 1;

  g.pause = () => {
    if (g.phase !== 'question' || g.paused) return false;
    g.paused = true;
    g.pausedRemaining = Math.max(0, g.deadline - now());
    return true;
  };

  g.resume = () => {
    if (!g.paused) return false;
    g.paused = false;
    g.deadline = now() + g.pausedRemaining;
    return true;
  };

  g.remainingMs = () => (g.phase === 'question' ? Math.max(0, g.deadline - now()) : 0);

  // Total score descending; ties share a rank and stay in join order.
  g.ranking = () => {
    const sorted = [...players.values()].sort((a, b) => b.score - a.score || a.id - b.id);
    let rank = 0;
    return sorted.map((p, i) => {
      if (i === 0 || p.score !== sorted[i - 1].score) rank = i + 1;
      return { id: p.id, nickname: p.nickname, score: p.score, rank, connected: p.connected };
    });
  };

  g.rankChange = (id) => {
    const before = g.prevRanks?.get(id);
    const now_ = g.ranking().find((r) => r.id === id)?.rank;
    return before && now_ && g.index > 0 ? before - now_ : 0;
  };

  g.scoreboard = g.ranking;
  return g;
}
