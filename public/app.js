import { fold } from './quiz.js';
import { el, button, rich, practice } from './ui.js';
import { config } from './config.js';

const root = document.querySelector('main');

async function getData(path) {
  const { projectId, apiKey } = config.firebase;
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}?key=${apiKey}`);
  // Rules answer 403 for drafts and deleted quizzes.
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(res.status);
  return JSON.parse((await res.json()).fields.data.stringValue);
}

const fail = () => root.replaceChildren(el('p', { role: 'alert' }, 'Không tải được dữ liệu.'), button('Thử lại', () => location.reload()));

async function home() {
  const catalog = (await getData('catalog/published')) ?? [];
  const search = el('input', { type: 'search', placeholder: 'Tìm bài…', ariaLabel: 'Tìm bài' });
  const select = (label, key) => el('select', { ariaLabel: label }, el('option', { value: '' }, `Tất cả ${label.toLowerCase()}`),
    [...new Set(catalog.map((q) => q[key]))].sort((a, b) => a.localeCompare(b, 'vi')).map((v) => el('option', { value: v }, v)));
  const subject = select('Môn', 'subject');
  const topic = select('Chủ đề', 'topic');
  const results = el('div');

  function draw() {
    const needle = fold(search.value);
    const found = catalog.filter((q) =>
      (!subject.value || q.subject === subject.value) && (!topic.value || q.topic === topic.value) &&
      fold(`${q.title} ${q.subject} ${q.topic}`).includes(needle));
    found.sort((a, b) => `${a.subject}\n${a.topic}\n${a.title}`.localeCompare(`${b.subject}\n${b.topic}\n${b.title}`, 'vi'));
    let group;
    results.replaceChildren(...found.flatMap((q) => {
      const heading = `${q.subject} · ${q.topic}`;
      const nodes = heading === group ? [] : [el('h2', {}, heading)];
      group = heading;
      nodes.push(button(`${q.title} (${q.count} câu)`, () => open(q.id).catch(fail), { className: 'card' }));
      return nodes;
    }));
    if (!found.length) results.append(el('p', {}, 'Không có bài phù hợp.'));
  }
  search.oninput = subject.onchange = topic.onchange = draw;
  root.replaceChildren(el('div', { className: 'filters' }, search, subject, topic), results);
  draw();
}

async function open(id) {
  const quiz = await getData(`quizzes/${encodeURIComponent(id)}`);
  const back = () => home().catch(fail);
  if (!quiz) return root.replaceChildren(el('p', {}, 'Bài này không còn nữa.'), button('Quay lại', back));
  const max = quiz.questions.length;
  root.replaceChildren(
    button('← Quay lại', back, { className: 'link' }),
    rich('h2', quiz.title),
    el('p', {}, 'Chọn số câu:'),
    el('div', {}, [15, 25].map((n) => button(`${n} câu`, () => practice(root, quiz, n, back), { disabled: n > max })),
      button(`Tất cả (${max})`, () => practice(root, quiz, max, back))),
  );
}

home().catch(fail);
