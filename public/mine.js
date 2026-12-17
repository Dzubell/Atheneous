import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-auth.js';
import { collection, doc, runTransaction, writeBatch }
  from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-firestore.js';
import { validateQuiz, validateImport, SUBJECTS } from './quiz.js';
import { el, button, math, rich, practice, shortId } from './ui.js';
import { auth, db, goSignIn, myQuizzes } from './account.js';

const root = document.querySelector('main');

const CONFLICT = 'Bài vừa được thay đổi ở nơi khác. Hãy tải lại trang.';
const withIds = (quiz) => ({ ...quiz, questions: quiz.questions.map((q) => ({ ...q, id: q.id ?? crypto.randomUUID() })) });

// Validation here only keeps data clean; access is checked by firestore.rules.
// One atomic batch: the whole file is saved or nothing is.
async function importQuizzes(quizzes) {
  const batch = writeBatch(db);
  for (const quiz of quizzes)
    batch.set(doc(collection(db, 'quizzes')), { ownerId: auth.currentUser.uid, data: JSON.stringify(withIds(quiz)), rev: 1 });
  await batch.commit();
}

// quiz = null deletes it.
async function save(id, rev, quiz) {
  await runTransaction(db, async (tx) => {
    const ref = doc(db, 'quizzes', id);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Không tìm thấy bài');
    if (snap.data().rev !== rev) throw new Error(CONFLICT);
    if (quiz) tx.update(ref, { data: JSON.stringify(withIds(quiz)), rev: rev + 1 });
    else tx.delete(ref);
  });
}

// Runs an action once, disabling its button and reporting failures.
function act(label, fn, props) {
  return button(label, async (e) => {
    e.target.disabled = true;
    try { await fn(); } catch (err) { alert(err.message); }
    e.target.disabled = false;
  }, props);
}

async function list() {
  const quizzes = await myQuizzes();
  const file = el('input', { type: 'file', accept: '.json,application/json' });
  file.onchange = () => file.files[0] && importFile(file.files[0]).catch((err) => alert(err.message));
  root.replaceChildren(
    button('+ Tạo bài mới', () => edit(), { className: 'primary' }),
    el('label', {}, 'Nhập JSON: ', file),
    ...quizzes.map((row) => el('section', { className: 'card' },
      rich('h2', row.quiz.title),
      el('p', {}, `${row.quiz.subject} · ${row.quiz.topic} · ${row.quiz.questions.length} câu · #${shortId(row.id)}`),
      button('Sửa', () => edit(row)),
      button('Làm thử', () => practice(root, row.quiz, row.quiz.questions.length, () => list())),
      act('Xóa', async () => {
        if (!confirm(`Xóa vĩnh viễn "${row.quiz.title}"?`)) return;
        await save(row.id, row.rev, null);
        await list();
      }, { className: 'danger' }))),
  );
}

async function importFile(file) {
  const { quizzes, errors } = validateImport(JSON.parse(await file.text()));
  const back = button('← Hủy', () => list(), { className: 'link' });
  if (errors.length) return root.replaceChildren(back, el('h2', {}, 'File có lỗi, chưa lưu gì'), el('pre', {}, errors.join('\n')));
  root.replaceChildren(back, el('h2', {}, `Xem trước ${quizzes.length} bài`),
    ...quizzes.map(summary),
    act('Lưu', async () => { await importQuizzes(quizzes); await list(); }));
}

const summary = (quiz) => el('details', {}, rich('summary', `${quiz.title} (${quiz.questions.length} câu)`),
  quiz.questions.map((q, i) => el('div', {},
    rich('p', `${i + 1}. ${q.text}`),
    el('ul', {}, q.type === 'multiple_choice'
      ? q.choices.map((c, j) => rich('li', `${j === q.answer ? '✓ ' : ''}${c}`))
      : q.statements.map((s) => rich('li', `${s.answer ? 'Đúng' : 'Sai'}: ${s.text}`))),
    q.explanation && rich('p', `Giải thích: ${q.explanation}`))));

// Text input with a live formula preview.
function field(label, target, key, multiline) {
  const input = el(multiline ? 'textarea' : 'input', { value: target[key] ?? '' });
  const preview = el('div', { className: 'preview' });
  const draw = () => { preview.textContent = input.value.includes('$') ? input.value : ''; math(preview); };
  input.oninput = () => { target[key] = input.value; draw(); };
  draw();
  return el('div', {}, el('label', {}, label, input), preview);
}

function choose(label, target, key, options, onchange) {
  const select = el('select', {}, options.map(([value, text]) => el('option', { value }, text)));
  select.value = String(target[key]);
  select.onchange = () => { target[key] = select.value; onchange?.(); };
  return el('label', {}, label, select);
}

const blank = (type) => type === 'multiple_choice'
  ? { type, text: '', choices: ['', '', '', ''], answer: 0 }
  : { type, text: '', statements: [0, 1, 2, 3].map(() => ({ text: '', answer: true })) };

function edit(row) {
  const quiz = row ? structuredClone(row.quiz) : { title: '', subject: '', topic: '', trueFalseScoring: 'tiered', questions: [blank('multiple_choice')] };
  let dirty = false;
  window.onbeforeunload = () => dirty || undefined;
  const leave = () => { window.onbeforeunload = null; return list(); };

  function question(q, i) {
    const parts = [
      el('h3', {}, `Câu ${i + 1} (${q.type === 'multiple_choice' ? 'trắc nghiệm' : 'đúng/sai'})`),
      field('Câu hỏi', q, 'text', true),
    ];
    if (q.type === 'multiple_choice') {
      q.choices.forEach((_, j) => {
        const radio = el('input', { type: 'radio', name: `a${i}`, checked: q.answer === j, onchange: () => (q.answer = j) });
        parts.push(el('div', { className: 'row' }, el('label', {}, radio, 'Đúng'), field(`Lựa chọn ${j + 1}`, q.choices, j),
          button('Bỏ', () => {
            q.choices.splice(j, 1);
            if (q.answer >= j) q.answer = Math.max(0, q.answer - 1);
            dirty = true; draw();
          }, { disabled: q.choices.length <= 2 })));
      });
      parts.push(button('+ Lựa chọn', () => { q.choices.push(''); dirty = true; draw(); }, { disabled: q.choices.length >= 6 }));
    } else {
      q.statements.forEach((s, j) => {
        const box = el('input', { type: 'checkbox', checked: s.answer, onchange: () => (s.answer = box.checked) });
        parts.push(el('div', { className: 'row' }, el('label', {}, box, 'Đúng'), field(`Ý ${'abcd'[j]}`, s, 'text')));
      });
    }
    parts.push(field('Giải thích (không bắt buộc)', q, 'explanation', true),
      button('Xóa câu này', () => { if (confirm('Xóa câu này?')) { quiz.questions.splice(i, 1); dirty = true; draw(); } }));
    return el('section', { className: 'card' }, parts);
  }

  function draw() {
    const add = (type, text) => button(text, () => { quiz.questions.push(blank(type)); dirty = true; draw(); });
    const form = el('div', { oninput: () => (dirty = true) },
      field('Tên bài', quiz, 'title'),
      choose('Môn', quiz, 'subject', [['', 'Chọn môn…'], ...SUBJECTS.map((s) => [s, s])]),
      field('Chủ đề', quiz, 'topic'),
      choose('Cách chấm câu đúng/sai', quiz, 'trueFalseScoring', [['tiered', '0,1 / 0,25 / 0,5 / 1'], ['per_statement', 'Mỗi ý 0,25']]),
      quiz.questions.map(question),
      add('multiple_choice', '+ Câu trắc nghiệm'),
      add('true_false_4', '+ Câu đúng/sai'));
    root.replaceChildren(
      button('← Danh sách', () => (!dirty || confirm('Bỏ thay đổi chưa lưu?')) && leave(), { className: 'link' }),
      form,
      act('Lưu', async () => {
        const { quiz: clean, errors } = validateQuiz(quiz);
        if (errors.length) throw new Error(errors.join('\n'));
        if (row) await save(row.id, row.rev, clean);
        else await importQuizzes([clean]);
        dirty = false;
        await leave();
      }),
    );
  }
  draw();
}

const fail = (err) => root.replaceChildren(el('p', { role: 'alert' }, err.message));

onAuthStateChanged(auth, async (user) => {
  try {
    if (!user)
      return root.replaceChildren(el('p', {}, 'Đăng nhập để quản lý bài.'),
        button('Đăng nhập', goSignIn));
    await list();
  } catch (err) { fail(err); }
});
