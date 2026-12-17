import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-auth.js';
import { collection, doc, getDocs, setDoc, runTransaction, writeBatch }
  from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-firestore.js';
import { validateQuiz, validateImport, SUBJECTS } from './quiz.js';
import { el, button, math, rich, practice, shortId } from './ui.js';
import { auth, db, isAdmin, signIn } from './account.js';

const root = document.querySelector('main');

const CONFLICT = 'Bài vừa được người khác thay đổi. Hãy tải lại trang.';
const withIds = (quiz) => ({ ...quiz, questions: quiz.questions.map((q) => ({ ...q, id: q.id ?? crypto.randomUUID() })) });

// Quiz docs: { status, data: JSON string, rev }. Same shape the student page already reads.
// Security is in firestore.rules (admins/{uid}); validation here only keeps data clean.
async function listQuizzes() {
  // shortcut: downloads every quiz in full, add a summary index past a few hundred quizzes.
  const snap = await getDocs(collection(db, 'quizzes'));
  return snap.docs
    .map((d) => ({ id: d.id, status: d.data().status, rev: d.data().rev, quiz: JSON.parse(d.data().data) }))
    .sort((a, b) => a.quiz.title.localeCompare(b.quiz.title, 'vi'));
}

// Rebuilds the public catalog from the published quizzes. Fixes entries left behind when a quiz is deleted in the Firebase console.
async function rebuildCatalog() {
  const entries = (await listQuizzes()).filter((r) => r.status === 'published')
    .map(({ id, quiz }) => ({ id, title: quiz.title, subject: quiz.subject, topic: quiz.topic, count: quiz.questions.length }));
  await setDoc(doc(db, 'catalog', 'published'), { data: JSON.stringify(entries) });
}

// One atomic batch: the whole file is saved or nothing is.
async function importQuizzes(quizzes) {
  const batch = writeBatch(db);
  for (const quiz of quizzes)
    batch.set(doc(db, 'quizzes', crypto.randomUUID()), { status: 'draft', data: JSON.stringify(withIds(quiz)), rev: 1 });
  await batch.commit();
}

// change = { status?, quiz? } updates the quiz; change = null deletes it. Quiz and catalog commit together.
async function save(id, rev, change) {
  await runTransaction(db, async (tx) => {
    const ref = doc(db, 'quizzes', id);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Không tìm thấy bài');
    const cur = snap.data();
    if (cur.rev !== rev) throw new Error(CONFLICT);
    const status = change?.status ?? cur.status;
    const quiz = change?.quiz ?? JSON.parse(cur.data);

    const touchCatalog = (change && status === 'published') || cur.status === 'published';
    const catRef = doc(db, 'catalog', 'published');
    const entries = touchCatalog
      ? JSON.parse((await tx.get(catRef)).data()?.data ?? '[]').filter((e) => e.id !== id)
      : [];

    if (change) tx.set(ref, { status, data: JSON.stringify(withIds(quiz)), rev: rev + 1 });
    else tx.delete(ref);

    if (touchCatalog) {
      if (change && status === 'published') entries.push({ id, title: quiz.title, subject: quiz.subject, topic: quiz.topic, count: quiz.questions.length });
      const data = JSON.stringify(entries);
      if (new TextEncoder().encode(data).length > 1_000_000) throw new Error('Danh mục đã đầy');
      tx.set(catRef, { data });
    }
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

// Tab bar shared by the quiz list and the report queue.
function tabs(current, count) {
  const tab = (label, key, go) => {
    const b = button(label, () => go().catch(fail), { className: 'chip' });
    b.setAttribute('aria-pressed', String(current === key));
    return b;
  };
  return el('div', { className: 'segmented' }, tab('Bài', 'quizzes', list), tab(count == null ? 'Report' : `Report (${count})`, 'reports', reportQueue));
}

// null when reports cannot be read, so the quiz list still works.
const listReports = () => getDocs(collection(db, 'reports'))
  .then((snap) => snap.docs.map((d) => ({ ref: d.ref, ...d.data() })))
  .catch(() => null);

async function reportQueue() {
  const [reports, quizzes] = await Promise.all([listReports(), listQuizzes()]);
  if (!reports) return root.replaceChildren(tabs('reports'),
    el('p', { role: 'alert' }, 'Không đọc được báo lỗi. Hãy deploy firestore.rules mới.'));
  reports.sort((a, b) => a.at.toMillis() - b.at.toMillis());
  // Oldest report first; one card per quiz.
  const queue = [...new Set(reports.map((r) => r.quizId))];
  root.replaceChildren(tabs('reports', reports.length),
    ...(queue.length ? [] : [el('p', {}, 'Không có báo lỗi nào.')]),
    ...queue.map((id) => {
      const row = quizzes.find((q) => q.id === id);
      const mine = reports.filter((r) => r.quizId === id);
      return el('section', { className: 'card' },
        rich('h2', row?.quiz.title ?? 'Bài đã bị xóa'),
        el('p', {}, `#${shortId(id)} · ${mine.length} báo lỗi`),
        el('ul', {}, mine.map((r) => el('li', {}, `${r.at.toDate().toLocaleString('vi')}: ${r.reason || '(không ghi lý do)'}`))),
        row && button('Sửa', () => edit(row)),
        act('Đã xử lý', async () => {
          const batch = writeBatch(db);
          mine.slice(0, 500).forEach((r) => batch.delete(r.ref));
          await batch.commit();
          await reportQueue();
        }));
    }));
}

async function list() {
  const [quizzes, reports] = await Promise.all([listQuizzes(), listReports()]);
  const file = el('input', { type: 'file', accept: '.json,application/json' });
  file.onchange = () => file.files[0] && importFile(file.files[0]).catch((err) => alert(err.message));
  root.replaceChildren(
    tabs('quizzes', reports?.length),
    button('+ Tạo bài mới', () => edit(), { className: 'primary' }),
    act('Đồng bộ danh mục', async () => { await rebuildCatalog(); alert('Đã đồng bộ danh mục với các bài đã đăng.'); }),
    el('label', {}, 'Nhập JSON: ', file),
    ...quizzes.map((row) => {
      const published = row.status === 'published';
      const change = async (body) => { await save(row.id, row.rev, body); await list(); };
      return el('section', { className: 'card' },
        rich('h2', row.quiz.title),
        el('p', {}, `${row.quiz.subject} · ${row.quiz.topic} · ${row.quiz.questions.length} câu · #${shortId(row.id)} `,
          el('span', { className: `status ${published ? 'live' : 'draft'}` }, published ? 'Đã đăng' : 'Bản nháp')),
        button('Sửa', () => edit(row)),
        button('Làm thử', () => practice(root, row.quiz, row.quiz.questions.length, () => list())),
        act(published ? 'Gỡ bài' : 'Đăng bài', () => change({ status: published ? 'draft' : 'published' })),
        act('Xóa', async () => {
          if (!confirm(`Xóa vĩnh viễn "${row.quiz.title}"?`)) return;
          await change(null);
        }, { className: 'danger' }));
    }),
  );
}

async function importFile(file) {
  const { quizzes, errors } = validateImport(JSON.parse(await file.text()));
  const back = button('← Hủy', () => list(), { className: 'link' });
  if (errors.length) return root.replaceChildren(back, el('h2', {}, 'File có lỗi, chưa lưu gì'), el('pre', {}, errors.join('\n')));
  root.replaceChildren(back, el('h2', {}, `Xem trước ${quizzes.length} bài`),
    ...quizzes.map(summary),
    act('Lưu thành bản nháp', async () => { await importQuizzes(quizzes); await list(); }));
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
      row?.status === 'published' && el('p', { className: 'warn' }, 'Bài đã đăng: học sinh sẽ thấy thay đổi ngay khi bạn lưu.'),
      form,
      act('Lưu', async () => {
        const { quiz: clean, errors } = validateQuiz(quiz);
        if (errors.length) throw new Error(errors.join('\n'));
        if (row) await save(row.id, row.rev, { quiz: clean });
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
        button('Đăng nhập bằng Google', signIn));
    // The rules let a user read only their own admins/{uid}; the real check is in firestore.rules.
    if (!(await isAdmin(user)))
      return root.replaceChildren(el('p', { role: 'alert' }, 'Tài khoản này chưa có quyền quản trị.'),
        el('p', {}, 'Gửi mã này cho chủ dự án: ', el('code', {}, user.uid)));
    await list();
  } catch (err) { fail(err); }
});