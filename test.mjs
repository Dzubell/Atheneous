import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateImport, validateQuiz, score, fold, SUBJECTS } from './public/quiz.js';

const sample = JSON.parse(readFileSync(new URL('./sample-import.json', import.meta.url)));
assert.deepEqual(validateImport(sample).errors, []);
const broken = structuredClone(sample);
broken.quizzes[0].questions[0].answer = 9;
assert.match(validateImport(broken).errors[0], /^quizzes\[0\]\.questions\[0\]\.answer/);
assert.ok(validateQuiz(null).errors.length);
assert.ok(SUBJECTS.includes(sample.quizzes[0].subject));
const odd = structuredClone(sample);
odd.quizzes[0].subject = 'Môn tự bịa';
assert.match(validateImport(odd).errors[0], /^quizzes\[0\]\.subject/);

const tf = validateImport(sample).quizzes[0].questions[1];
const right = tf.statements.map((s) => s.answer);
const wrong = (n) => right.map((v, i) => (i < n ? !v : v));
assert.deepEqual([4, 3, 2, 1, 0].map((n) => score(tf, wrong(n), 'tiered')), [0, 0.1, 0.25, 0.5, 1]);
assert.deepEqual([4, 3, 2, 1, 0].map((n) => score(tf, wrong(n), 'per_statement')), [0, 0.25, 0.5, 0.75, 1]);
assert.equal(fold('Đại Số'), 'dai so');
console.log('all tests passed');
