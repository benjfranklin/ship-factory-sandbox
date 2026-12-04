import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export const DEFAULT_TIME_LIMIT = 20;
const MIN_TIME = 5;
const MAX_TIME = 120;

const isStr = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

// Returns {ok:true, quiz} with defaults filled in, or {ok:false, errors}.
export function validateQuiz(input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['quiz must be an object'] };
  }
  if (!isStr(input.title, 100)) errors.push('title must be a string of 1-100 characters');
  if (!Array.isArray(input.questions) || input.questions.length < 1 || input.questions.length > 100) {
    errors.push('questions must be an array of 1-100 questions');
    return { ok: false, errors };
  }
  const questions = [];
  input.questions.forEach((q, i) => {
    const at = `question ${i + 1}`;
    if (!q || typeof q !== 'object' || Array.isArray(q)) {
      errors.push(`${at} must be an object`);
      return;
    }
    if (q.type !== 'choice' && q.type !== 'truefalse') errors.push(`${at}: type must be "choice" or "truefalse"`);
    if (!isStr(q.text, 300)) errors.push(`${at}: text must be a string of 1-300 characters`);
    let options = q.options;
    if (q.type === 'truefalse') {
      options = ['True', 'False'];
    } else if (
      !Array.isArray(options) ||
      options.length < 2 ||
      options.length > 4 ||
      !options.every((o) => isStr(o, 100))
    ) {
      errors.push(`${at}: options must be 2-4 strings of 1-100 characters`);
      options = null;
    }
    if (options && !(Number.isInteger(q.correct) && q.correct >= 0 && q.correct < options.length)) {
      errors.push(`${at}: correct must be the index of an option`);
    }
    if (q.image !== undefined && !(typeof q.image === 'string' && q.image.length <= 2000 && /^https?:\/\/\S+$/.test(q.image))) {
      errors.push(`${at}: image must be an http(s) URL`);
    }
    const tl = q.timeLimit ?? DEFAULT_TIME_LIMIT;
    if (typeof tl !== 'number' || !Number.isFinite(tl) || tl < MIN_TIME || tl > MAX_TIME) {
      errors.push(`${at}: timeLimit must be between ${MIN_TIME} and ${MAX_TIME} seconds`);
    }
    const out = { type: q.type, text: q.text, options, correct: q.correct, timeLimit: tl };
    if (q.image !== undefined) out.image = q.image;
    questions.push(out);
  });
  if (errors.length) return { ok: false, errors };
  return { ok: true, quiz: { title: input.title.trim(), questions } };
}

// Loads every valid quizzes/*.json; invalid files are skipped with a warning.
export function loadQuizzes(dir, warn = console.warn) {
  let files = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch (err) {
    warn(`cannot read quiz folder ${dir}: ${err.message}`);
  }
  const quizzes = [];
  for (const file of files) {
    try {
      const result = validateQuiz(JSON.parse(readFileSync(join(dir, file), 'utf8')));
      if (result.ok) quizzes.push({ id: basename(file, '.json'), ...result.quiz });
      else warn(`skipping ${file}: ${result.errors.join('; ')}`);
    } catch (err) {
      warn(`skipping ${file}: ${err.message}`);
    }
  }
  return quizzes;
}
