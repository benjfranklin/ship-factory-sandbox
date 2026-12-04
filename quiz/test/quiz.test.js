import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateQuiz, loadQuizzes } from '../server/quiz.js';

const dir = dirname(fileURLToPath(import.meta.url));
const sample = JSON.parse(readFileSync(join(dir, '../quizzes/sample.json'), 'utf8'));

test('AC6: the sample quiz is valid and mixes question types', () => {
  const r = validateQuiz(sample);
  assert.equal(r.ok, true, r.errors?.join('; '));
  const types = new Set(r.quiz.questions.map((q) => q.type));
  assert.deepEqual([...types].sort(), ['choice', 'truefalse']);
  assert.equal(r.quiz.questions[2].timeLimit, 20);
});

test('AC6: malformed quizzes are rejected', () => {
  const bad = [
    null,
    [],
    'x',
    {},
    { title: 'x', questions: [] },
    { title: '', questions: sample.questions },
    { title: 'x', questions: [{ type: 'choice', text: 't', options: ['a'], correct: 0 }] },
    { title: 'x', questions: [{ type: 'choice', text: 't', options: ['a', 'b'], correct: 2 }] },
    { title: 'x', questions: [{ type: 'choice', text: 't', options: ['a', 'b'], correct: 0, timeLimit: 1 }] },
    { title: 'x', questions: [{ type: 'truefalse', text: 't', correct: 2 }] },
    { title: 'x', questions: [{ type: 'other', text: 't', options: ['a', 'b'], correct: 0 }] },
    { title: 'x', questions: [{ type: 'choice', text: 't', options: ['a', 'b'], correct: 0, image: 'javascript:1' }] },
    { title: 'x', questions: [null] },
  ];
  for (const b of bad) assert.equal(validateQuiz(b).ok, false, JSON.stringify(b));
});

test('AC6: loading skips malformed files and keeps good ones', () => {
  const d = mkdtempSync(join(tmpdir(), 'quiz-'));
  writeFileSync(join(d, 'good.json'), JSON.stringify(sample));
  writeFileSync(join(d, 'broken.json'), '{not json');
  writeFileSync(join(d, 'invalid.json'), '{"title":"x","questions":[]}');
  const warnings = [];
  const list = loadQuizzes(d, (w) => warnings.push(w));
  assert.deepEqual(list.map((q) => q.id), ['good']);
  assert.equal(warnings.length, 2);
  assert.deepEqual(loadQuizzes(join(d, 'missing'), () => {}), []);
});
