// The "how many questions" screen, shared by the home and group pages.
import { saveScore, getScore } from './account.js';
import { el, button, rich, practice } from './ui.js';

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

export function setupQuiz(root, { id, quiz }, onBack) {
  const max = quiz.questions.length;
  const setup = () => {
    const count = (n, label) => el('button', { type: 'button', className: 'count-block', disabled: n > max, onclick: () => practice(root, quiz, n, setup, (percent) => record(id, percent)) },
      el('strong', {}, label ?? String(n)), el('span', {}, 'câu'));
    root.replaceChildren(
      el('div', { className: 'practice-top' }, button('← Quay lại', onBack, { className: 'link' })),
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
