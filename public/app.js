import { fold } from './quiz.js';
import { el, button, rich, practice, shortId } from './ui.js';
import { config } from './config.js';

const root = document.querySelector('main');
const state = { subject: '', topic: '', q: '' };
let catalog = [];

async function getData(path) {
  const { projectId, apiKey } = config.firebase;
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}?key=${apiKey}`);
  // Rules answer 403 for drafts and deleted quizzes.
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(res.status);
  return JSON.parse((await res.json()).fields.data.stringValue);
}

const fail = () => root.replaceChildren(el('p', { role: 'alert' }, 'Không tải được dữ liệu.'), button('Thử lại', () => location.reload()));
// Loaded on demand so the catalog still works if the Firebase SDK does not.
const flag = (id) => button('🚩', () => import('./account.js').then((m) => m.report(id)).catch((e) => alert(e.message)),
  { className: 'flag', title: 'Báo lỗi bài này', ariaLabel: 'Báo lỗi bài này' });
const SLUGS = { 'Toán': 'math', 'Ngữ văn': 'literature', 'Tiếng Anh': 'english', 'Vật lí': 'physics', 'Hóa học': 'chemistry', 'Sinh học': 'biology', 'Lịch sử': 'history', 'Địa lí': 'geography', 'Giáo dục công dân': 'civics', 'Tin học': 'informatics' };
const quizPath = (q) => `/${SLUGS[q.subject] ?? 'quiz'}/${shortId(q.id)}`;
const account = () => import('./account.js');
const record = (id, percent) => account().then((m) => m.saveScore(id, percent))
  .catch(() => alert('Không lưu được điểm lần này.'));

// Own average and best, shown before choosing the number of questions.
function scoreLine(id) {
  const line = el('p', { className: 'meta', role: 'status' }, 'Đang tải điểm…');
  account().then((m) => m.getScore(id)).then((s) => {
    line.textContent = s === undefined ? 'Đăng nhập để lưu điểm của bạn.'
      : s === null ? 'Bạn chưa hoàn thành bài này.'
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
        el('span', { className: 'tile-meta' }, q.topic),
        el('span', { className: 'tile-cta' }, el('span', {}, `${q.count} câu`), el('span', {}, 'Làm bài →')));
      tile.dataset.subject = q.subject;
      nodes.push(tile);
      return nodes;
    }));
    if (!found.length) grid.append(el('p', { className: 'empty' }, 'Không có bài phù hợp.'));
  }
  search.oninput = () => { state.q = search.value; draw(); };
  root.replaceChildren(
    el('div', { className: 'page-head' },
      el('div', {},
        el('p', { className: 'eyebrow' }, 'Không gian ôn tập'),
        el('h1', {}, state.subject ? `Môn ${state.subject}` : 'Tất cả học phần'),
        el('p', { className: 'lead' }, 'Chọn môn học hoặc chủ đề để bắt đầu làm bài và xem chấm điểm tức thì.')),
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

async function open(id) {
  const quiz = await getData(`quizzes/${encodeURIComponent(id)}`);
  if (!quiz) return gone();
  const max = quiz.questions.length;
  const setup = () => {
    const count = (n, label) => el('button', { type: 'button', className: 'count-block', disabled: n > max, onclick: () => practice(root, quiz, n, setup, (percent) => record(id, percent)) },
      el('strong', {}, label ?? String(n)), el('span', {}, 'câu'));
    root.replaceChildren(
      el('div', { className: 'practice-top' }, button('← Quay lại', goHome, { className: 'link' }), flag(id)),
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

(async () => {
  catalog = (await getData('catalog/published')) ?? [];
  // Quiz address: /<subject>/<short id>. Only the id is looked up.
  const [, short] = location.pathname.match(/^\/[a-z]+\/([\w-]{8,})\/?$/) ?? [];
  if (!short) return home();
  const entry = catalog.find((q) => q.id.startsWith(short));
  return entry ? open(entry.id) : gone();
})().catch(fail);
