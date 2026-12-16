// Pure logic shared by the browser and the Worker.
// Subjects an admin can pick. Change the list here; old quizzes with another subject must be re-tagged to be saved.
export const SUBJECTS = ['Toán', 'Ngữ văn', 'Tiếng Anh', 'Vật lí', 'Hóa học', 'Sinh học', 'Lịch sử', 'Địa lí', 'Giáo dục công dân', 'Tin học'];
export const LIMITS = { quizzes: 100, questions: 200, text: 4000, bytes: 900_000 };

export function validateQuiz(q, path = 'quiz') {
  const errors = [];
  const bad = (p, msg) => errors.push(`${p}: ${msg}`);
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const str = (v, p, max = LIMITS.text) => {
    if (typeof v !== 'string' || !v.trim()) bad(p, 'không được để trống');
    else if (v.length > max) bad(p, `dài quá ${max} ký tự`);
    return typeof v === 'string' ? v.trim() : '';
  };
  const list = (v, p, min, max) => {
    if (Array.isArray(v) && v.length >= min && v.length <= max) return v;
    bad(p, min === max ? `cần đúng ${min} mục` : `cần từ ${min} đến ${max} mục`);
    return [];
  };

  q = obj(q);
  const scoring = q.trueFalseScoring ?? 'tiered';
  if (!['tiered', 'per_statement'].includes(scoring)) bad(`${path}.trueFalseScoring`, 'phải là "tiered" hoặc "per_statement"');
  const quiz = {
    title: str(q.title, `${path}.title`, 200),
    subject: str(q.subject, `${path}.subject`, 100),
    topic: str(q.topic, `${path}.topic`, 100),
    trueFalseScoring: scoring,
  };
  if (quiz.subject && !SUBJECTS.includes(quiz.subject)) bad(`${path}.subject`, `phải là một trong: ${SUBJECTS.join(', ')}`);
  const ids = new Set();
  quiz.questions = list(q.questions, `${path}.questions`, 1, LIMITS.questions).map((raw, i) => {
    const p = `${path}.questions[${i}]`;
    const x = obj(raw);
    const out = { type: x.type, text: str(x.text, `${p}.text`) };
    if (typeof x.id === 'string' && /^[\w-]{1,64}$/.test(x.id) && !ids.has(x.id)) ids.add((out.id = x.id));
    if (x.explanation != null && x.explanation !== '') out.explanation = str(x.explanation, `${p}.explanation`);
    if (x.type === 'multiple_choice') {
      out.choices = list(x.choices, `${p}.choices`, 2, 6).map((c, j) => str(c, `${p}.choices[${j}]`));
      if (!Number.isInteger(x.answer) || x.answer < 0 || x.answer >= out.choices.length) bad(`${p}.answer`, 'vị trí đáp án không hợp lệ (bắt đầu từ 0)');
      out.answer = x.answer;
    } else if (x.type === 'true_false_4') {
      out.statements = list(x.statements, `${p}.statements`, 4, 4).map((s, j) => {
        if (typeof obj(s).answer !== 'boolean') bad(`${p}.statements[${j}].answer`, 'phải là true hoặc false');
        return { text: str(obj(s).text, `${p}.statements[${j}].text`), answer: obj(s).answer };
      });
    } else bad(`${p}.type`, 'phải là "multiple_choice" hoặc "true_false_4"');
    return out;
  });
  if (!errors.length && new TextEncoder().encode(JSON.stringify(quiz)).length > LIMITS.bytes) bad(path, 'bài quá lớn, hãy tách nhỏ');
  return { quiz, errors };
}

export function validateImport(data) {
  if (data?.schemaVersion !== 1) return { quizzes: [], errors: ['schemaVersion: phải là 1'] };
  if (!Array.isArray(data.quizzes) || !data.quizzes.length || data.quizzes.length > LIMITS.quizzes)
    return { quizzes: [], errors: [`quizzes: cần từ 1 đến ${LIMITS.quizzes} bài`] };
  const results = data.quizzes.map((q, i) => validateQuiz(q, `quizzes[${i}]`));
  return { quizzes: results.map((r) => r.quiz), errors: results.flatMap((r) => r.errors) };
}

// answer: choice index, or an array of 4 booleans.
export function score(question, answer, rule) {
  if (question.type === 'multiple_choice') return answer === question.answer ? 1 : 0;
  const n = question.statements.filter((s, i) => s.answer === answer[i]).length;
  return rule === 'per_statement' ? n / 4 : [0, 0.1, 0.25, 0.5, 1][n];
}

export function shuffle(items, random = Math.random) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
