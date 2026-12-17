import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-auth.js';
import { fold } from './quiz.js';
import { el, button, rich, practice, shortId } from './ui.js';
import { auth, goSignIn, myQuizzes, saveScore, getScore } from './account.js';

const root = document.querySelector('main');
const state = { subject: '', topic: '', q: '' };
let catalog = [];

const fail = () => root.replaceChildren(el('p', { role: 'alert' }, 'Không tải được dữ liệu.'), button('Thử lại', () => location.reload()));
const SLUGS = { 'Toán': 'math', 'Ngữ văn': 'literature', 'Tiếng Anh': 'english', 'Vật lí': 'physics', 'Hóa học': 'chemistry', 'Sinh học': 'biology', 'Lịch sử': 'history', 'Địa lí': 'geography', 'Giáo dục công dân': 'civics', 'Tin học': 'informatics' };
const quizPath = (q) => `/${SLUGS[q.subject] ?? 'quiz'}/${q.id}`;
const record = (id, percent) => saveScore(id, percent)?.catch(() => alert('Không lưu được điểm lần này.'));

// Own average and best, shown before choosing the number of questions.
function scoreLine(id) {
  const line = el('p', { className: 'meta', role: 'status' }, 'Đang tải điểm…');
  getScore(id).then((s) => {
    line.textContent = !s ? 'Bạn chưa hoàn thành bài này.'
      : `Điểm trung bình: ${Math.round(s.sum / s.attempts)}% · Cao nhất: ${s.best}% · ${s.attempts} lần làm`;
  }).catch(() => { line.textContent = 'Không tải được điểm.'; });
  return line;
}

const vi = (a, b) => a.localeCompare(b, 'vi');

// Filter pill with an optional count.
function pill(label, pressed, onclick, n) {
  const b = el('button', { type: 'button', className: 'chip', onclick }, label, n != null && el('span', { className: 'count' }, String(n)));
  b.setAttribute('aria-pressed', String(pressed));
  return b;
}

const metric = (label, n) => el('div', { className: 'metric' }, el('span', {}, label), el('strong', {}, String(n)));

function home() {
  const subjects = [...new Set(catalog.map((q) => q.subject))].sort(vi);
  const pick = (subject) => () => { state.subject = subject; state.topic = ''; home(); };
  const subjectPills = el('div', { className: 'segmented', role: 'group', ariaLabel: 'Môn học' },
    pill('Tất cả', !state.subject, pick(''), catalog.length),
    subjects.map((s) => pill(s, state.subject === s, pick(s), catalog.filter((q) => q.subject === s).length)));
  const search = el('input', { type: 'search', placeholder: 'Tìm bài…', ariaLabel: 'Tìm bài', value: state.q });
  const topics = [...new Set(catalog.filter((q) => !state.subject || q.subject === state.subject).map((q) => q.topic))].sort(vi);
  const chips = el('div', { className: 'chips', role: 'group', ariaLabel: 'Chủ đề' },
    ['', ...topics].map((t) => pill(t || 'Tất cả chủ đề', state.topic === t, () => { state.topic = t; home(); })));
  const grid = el('div', { className: 'grid' });
  const stats = el('p', { className: 'stats', role: 'status' });

  function draw() {
    const needle = fold(state.q);
    const found = catalog.filter((q) =>
      (!state.subject || q.subject === state.subject) && (!state.topic || q.topic === state.topic) &&
      fold(`${q.title} ${q.subject} ${q.topic}`).includes(needle));
    stats.textContent = `${found.length} bài · ${found.reduce((n, q) => n + q.count, 0)} câu`;
    found.sort((a, b) => `${a.subject}\n${a.topic}\n${a.title}`.localeCompare(`${b.subject}\n${b.topic}\n${b.title}`, 'vi'));
    let group;
    grid.replaceChildren(...found.flatMap((q) => {
      const heading = `${q.subject} · ${q.topic}`;
      const nodes = [];
      if (heading !== group) {
        const h = el('h2', {}, heading);
        h.dataset.subject = q.subject;
        nodes.push(h);
      }
      group = heading;
      const tile = el('a', { className: 'tile', href: quizPath(q) },
        el('span', { className: 'badge' }, q.subject),
        el('span', { className: 'tile-title' }, q.title),
        el('span', { className: 'tile-meta' }, `${q.topic} · ${q.count} câu`),
        el('span', { className: 'tile-cta' }, 'Làm bài →'));
      tile.dataset.subject = q.subject;
      nodes.push(tile);
      return nodes;
    }));
    if (!found.length) grid.append(el('p', { className: 'empty' }, catalog.length ? 'Không có bài phù hợp.' : 'Bạn chưa có bài nào.'));
  }
  search.oninput = () => { state.q = search.value; draw(); };
  root.replaceChildren(
    el('div', { className: 'page-head' },
      el('div', {},
        el('h1', {}, state.subject ? `Môn ${state.subject}` : 'Tất cả học phần'),
        el('p', { className: 'lead' }, 'Chỉ bạn thấy các bài này.'),
        el('a', { href: '/mine.html' }, '+ Thêm / sửa bài')),
      el('div', { className: 'metrics' },
        metric('Học phần', catalog.length),
        metric('Câu hỏi', catalog.reduce((n, q) => n + q.count, 0)),
        metric('Môn học', subjects.length))),
    el('div', { className: 'filters' }, search, subjectPills),
    chips, stats, grid);
  draw();
}

const goHome = () => location.assign('/');
const gone = () => root.replaceChildren(el('p', {}, 'Bài này không còn nữa.'), button('Quay lại', goHome));

function open({ id, quiz }) {
  const max = quiz.questions.length;
  const setup = () => {
    const count = (n, label) => el('button', { type: 'button', className: 'count-block', disabled: n > max, onclick: () => practice(root, quiz, n, setup, (percent) => record(id, percent)) },
      el('strong', {}, label ?? String(n)), el('span', {}, 'câu'));
    root.replaceChildren(
      el('div', { className: 'practice-top' }, button('← Quay lại', goHome, { className: 'link' })),
      el('div', { className: 'card setup' },
        rich('h2', quiz.title),
        el('p', { className: 'meta' }, `${quiz.subject} · ${quiz.topic} · ${max} câu`),
        scoreLine(id),
        el('p', {}, 'Chọn số câu:'),
        el('div', { className: 'counts' }, count(15), count(25), count(max, `Tất cả (${max})`))),
    );
  };
  setup();
}

onAuthStateChanged(auth, async (user) => {
  if (!user) return root.replaceChildren(el('div', { className: 'card profile login' },
    el('h1', {}, 'Atheneous'),
    el('p', {}, 'Đăng nhập để tạo và luyện bài của riêng bạn.'),
    button('Đăng nhập', goSignIn, { className: 'primary' })));
  try {
    const rows = await myQuizzes();
    catalog = rows.map(({ id, quiz }) => ({ id, title: quiz.title, subject: quiz.subject, topic: quiz.topic, count: quiz.questions.length }));
    // Quiz address: /<subject>/<id>.
    const [, id] = location.pathname.match(/^\/[a-z]+\/([\w-]{8,})\/?$/) ?? [];
    if (!id) return home();
    const row = rows.find((r) => r.id === id);
    return row ? open(row) : gone();
  } catch { fail(); }
});
