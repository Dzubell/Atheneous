import { validateQuiz, validateImport } from './quiz.js';
import { el, button, math, rich, practice } from './ui.js';

const root = document.querySelector('main');

async function api(method, path, body) {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: { Authorization: `Bearer ${await window.Clerk.session.getToken()}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.errors?.join('\n') || data.error || `Lỗi ${res.status}`);
  return data;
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
  const { quizzes } = await api('GET', 'quizzes');
  const file = el('input', { type: 'file', accept: '.json,application/json' });
  file.onchange = () => file.files[0] && importFile(file.files[0]).catch((err) => alert(err.message));
  root.replaceChildren(
    button('+ Tạo bài mới', () => edit()),
    el('label', {}, 'Nhập JSON: ', file),
    ...quizzes.map((row) => {
      const published = row.status === 'published';
      const change = async (body) => { await api('PUT', `quizzes/${row.id}`, { updateTime: row.updateTime, ...body }); await list(); };
      return el('section', { className: 'card' },
        rich('h2', row.quiz.title),
        el('p', {}, `${row.quiz.subject} · ${row.quiz.topic} · ${row.quiz.questions.length} câu · ${published ? 'Đã đăng' : 'Bản nháp'}`),
        button('Sửa', () => edit(row)),
        button('Làm thử', () => practice(root, row.quiz, row.quiz.questions.length, () => list())),
        act(published ? 'Gỡ bài' : 'Đăng bài', () => change({ status: published ? 'draft' : 'published' })),
        act('Xóa', async () => {
          if (!confirm(`Xóa vĩnh viễn "${row.quiz.title}"?`)) return;
          await api('DELETE', `quizzes/${row.id}?updateTime=${encodeURIComponent(row.updateTime)}`);
          await list();
        }));
    }),
  );
}

async function importFile(file) {
  const data = JSON.parse(await file.text());
  const { quizzes, errors } = validateImport(data);
  const back = button('← Hủy', () => list(), { className: 'link' });
  if (errors.length) return root.replaceChildren(back, el('h2', {}, 'File có lỗi, chưa lưu gì'), el('pre', {}, errors.join('\n')));
  root.replaceChildren(back, el('h2', {}, `Xem trước ${quizzes.length} bài`),
    ...quizzes.map(summary),
    act('Lưu thành bản nháp', async () => { await api('POST', 'quizzes', data); await list(); }));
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
      field('Môn', quiz, 'subject'),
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
        const { errors } = validateQuiz(quiz);
        if (errors.length) throw new Error(errors.join('\n'));
        if (row) await api('PUT', `quizzes/${row.id}`, { updateTime: row.updateTime, quiz });
        else await api('POST', 'quizzes', { schemaVersion: 1, quizzes: [quiz] });
        dirty = false;
        await leave();
      }),
    );
  }
  draw();
}

async function start() {
  await window.Clerk.load({ ui: { ClerkUI: window.__internal_ClerkUICtor } });
  const bar = document.querySelector('#user');
  if (!window.Clerk.isSignedIn) return window.Clerk.mountSignIn(root);
  window.Clerk.mountUserButton(bar);
  await list();
}

window.addEventListener('load', () => start().catch((err) => root.replaceChildren(el('p', { role: 'alert' }, err.message))));
