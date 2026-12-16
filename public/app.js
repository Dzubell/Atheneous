import { fold } from './quiz.js';
import { el, button, rich, practice } from './ui.js';
import { config } from './config.js';

const root = document.querySelector('main');
const nav = document.querySelector('#subjects');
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
const vi = (a, b) => a.localeCompare(b, 'vi');
const closeMenu = () => { document.querySelector('#nav-toggle').checked = false; };

function drawNav() {
  const item = (value, n) => {
    const b = el('button', {
      type: 'button', className: 'nav-item',
      onclick: () => { state.subject = value; state.topic = ''; closeMenu(); home(); },
    }, el('span', {}, value || 'Tất cả'), el('span', { className: 'count' }, String(n)));
    if (state.subject === value) b.setAttribute('aria-current', 'page');
    return b;
  };
  const subjects = [...new Set(catalog.map((q) => q.subject))].sort(vi);
  nav.replaceChildren(item('', catalog.length), ...subjects.map((s) => item(s, catalog.filter((q) => q.subject === s).length)));
}

function home() {
  drawNav();
  const search = el('input', { type: 'search', placeholder: 'Tìm bài…', ariaLabel: 'Tìm bài', value: state.q });
  const topics = [...new Set(catalog.filter((q) => !state.subject || q.subject === state.subject).map((q) => q.topic))].sort(vi);
  const chips = el('div', { className: 'chips' }, ['', ...topics].map((t) => {
    const b = el('button', { type: 'button', className: 'chip', textContent: t || 'Tất cả chủ đề', onclick: () => { state.topic = t; home(); } });
    b.setAttribute('aria-pressed', String(state.topic === t));
    return b;
  }));
  const grid = el('div', { className: 'grid' });
  const stats = el('span', { className: 'stats' });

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
      const nodes = heading === group ? [] : [el('h2', {}, heading)];
      group = heading;
      nodes.push(el('button', { type: 'button', className: 'tile', onclick: () => open(q.id).catch(fail) },
        el('span', { className: 'tile-top' },
          el('span', { className: 'badge', ariaHidden: 'true' }, q.subject.slice(0, 1).toUpperCase()),
          el('span', { className: 'tile-count' }, `${q.count} câu`)),
        el('span', { className: 'tile-title' }, q.title),
        el('span', { className: 'tile-meta' }, q.topic),
        el('span', { className: 'tile-cta' }, 'Bắt đầu ôn tập →')));
      return nodes;
    }));
    if (!found.length) grid.append(el('p', { className: 'empty' }, 'Không có bài phù hợp.'));
  }
  search.oninput = () => { state.q = search.value; draw(); };
  root.replaceChildren(
    el('div', { className: 'page-head' },
      el('div', {}, el('p', { className: 'eyebrow' }, 'Kho bài luyện tập'), el('h1', {}, state.subject || 'Tất cả bài')),
      stats),
    el('div', { className: 'panel' }, el('div', { className: 'filters' }, search), chips),
    grid);
  draw();
}

async function open(id) {
  const quiz = await getData(`quizzes/${encodeURIComponent(id)}`);
  const back = () => home();
  if (!quiz) return root.replaceChildren(el('p', {}, 'Bài này không còn nữa.'), button('Quay lại', back));
  const max = quiz.questions.length;
  const count = (n, label) => el('button', { type: 'button', className: 'count-block', disabled: n > max, onclick: () => practice(root, quiz, n, back) },
    el('strong', {}, label ?? String(n)), el('span', {}, 'câu'));
  root.replaceChildren(
    button('← Quay lại', back, { className: 'link' }),
    el('div', { className: 'card setup' },
      rich('h2', quiz.title),
      el('p', { className: 'meta' }, `${quiz.subject} · ${quiz.topic} · ${max} câu`),
      el('p', {}, 'Chọn số câu:'),
      el('div', { className: 'counts' }, count(15), count(25), count(max, `Tất cả (${max})`))),
  );
}

(async () => {
  catalog = (await getData('catalog/published')) ?? [];
  home();
})().catch(fail);