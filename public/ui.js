// DOM helpers and the practice session, shared by the practice and editor pages.
import { score, shuffle } from './quiz.js';

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

export const button = (label, onclick, props = {}) => el('button', { type: 'button', textContent: label, onclick, ...props });

// replaceChildren that skips false and null, so `cond && el(...)` is safe.
export const fill = (node, ...kids) => node.replaceChildren(...kids.flat().filter((c) => c != null && c !== false));

// Runs an action once, disabling its button and reporting failures.
export const act = (label, fn, props) => button(label, async (e) => {
  e.target.disabled = true;
  try { await fn(); } catch (err) { alert(err.message); }
  e.target.disabled = false;
}, props);

// One-of filter button; state via aria-pressed.
export function chip(label, pressed, onclick) {
  const b = button(label, onclick, { className: 'chip' });
  b.setAttribute('aria-pressed', String(pressed));
  return b;
}

export function math(node) {
  window.renderMathInElement?.(node, { delimiters: [{ left: '$', right: '$', display: false }], throwOnError: false, trust: false });
  return node;
}

// Short form of the quiz document id, shown to the user.
export const shortId = (id) => id.slice(0, 8);

// Quiz text is always inserted as text nodes, never as HTML.
export const rich = (tag, text, props = {}) => math(el(tag, props, text));

export function practice(root, quiz, count, onExit, onFinish) {
  const questions = shuffle(quiz.questions).slice(0, count);
  let index = 0;
  let total = 0;

  function show() {
    const q = questions[index];
    const result = el('div', { className: 'result', role: 'status' });
    const inputs = [];
    let body;
    if (q.type === 'multiple_choice') {
      body = el('fieldset', {}, el('legend', { className: 'sr' }, 'Chọn một đáp án'),
        shuffle(q.choices.map((text, i) => ({ text, i }))).map(({ text, i }) => {
          const input = el('input', { type: 'radio', name: 'choice', value: i });
          inputs.push(input);
          return el('label', { className: 'option' }, input, rich('span', text));
        }));
    } else {
      body = el('div', {}, q.statements.map((s, i) => el('fieldset', { className: 'statement' },
        rich('legend', `${'abcd'[i]}) ${s.text}`),
        [true, false].map((v) => {
          const input = el('input', { type: 'radio', name: `s${i}`, value: String(v) });
          inputs.push(input);
          return el('label', { className: 'option' }, input, v ? 'Đúng' : 'Sai');
        }))));
    }
    const submit = el('button', { type: 'submit' }, 'Trả lời');
    const form = el('form', {}, body, submit, result);
    form.onsubmit = (e) => {
      e.preventDefault();
      const picked = inputs.filter((i) => i.checked);
      if (picked.length < (q.type === 'multiple_choice' ? 1 : 4)) {
        result.textContent = 'Hãy trả lời đầy đủ trước.';
        return;
      }
      const answer = q.type === 'multiple_choice' ? Number(picked[0].value) : picked.map((i) => i.value === 'true');
      const points = score(q, answer, quiz.trueFalseScoring);
      total += points;
      // ✓ on right options, ✗ on a wrong pick: icon and border, not color alone.
      inputs.forEach((i) => {
        i.disabled = true;
        const right = q.type === 'multiple_choice'
          ? Number(i.value) === q.answer
          : i.value === String(q.statements[Number(i.name.slice(1))].answer);
        if (right) i.closest('label').classList.add('is-correct');
        else if (i.checked) i.closest('label').classList.add('is-wrong');
      });
      submit.remove();
      const verdict = points === 1 ? '✓ Chính xác' : points > 0 ? `◐ Đúng một phần (+${points} điểm)` : '✗ Chưa đúng';
      result.className = `result ${points === 1 ? 'good' : points > 0 ? 'partial' : 'bad'}`;
      result.replaceChildren(el('strong', {}, verdict));
      if (q.type === 'multiple_choice') result.append(rich('p', `Đáp án đúng: ${q.choices[q.answer]}`));
      else result.append(el('ul', {}, q.statements.map((s, i) =>
        el('li', {}, `${'abcd'[i]}) ${s.answer ? 'Đúng' : 'Sai'} ${s.answer === answer[i] ? '✓ bạn chọn đúng' : '✗ bạn chọn sai'}`))));
      if (q.explanation) result.append(rich('p', q.explanation));
      const next = button(index + 1 < questions.length ? 'Câu tiếp theo' : 'Xem điểm', () => {
        index++;
        if (index < questions.length) show();
        else finish();
      });
      result.append(next);
      next.focus();
    };
    const bar = el('div');
    bar.style.width = `${(index / questions.length) * 100}%`;
    root.replaceChildren(
      el('div', { className: 'practice-top' },
        button('← Thoát', onExit, { className: 'link' }),
        el('span', { className: 'counter' }, `Câu ${index + 1}/${questions.length}`)),
      el('div', { className: 'progress', ariaHidden: 'true' }, bar),
      el('div', { className: 'card q-card' }, rich('h2', q.text, { tabIndex: -1 }), form),
    );
    root.querySelector('h2').focus();
  }

  function finish() {
    const percent = Math.round((total / questions.length) * 100);
    onFinish?.(percent);
    const ring = el('div', { className: 'ring' }, el('div', {}, `${percent}%`));
    ring.style.setProperty('--p', percent);
    root.replaceChildren(el('div', { className: 'card result-card' },
      el('h2', {}, 'Kết quả'),
      ring,
      el('p', { className: 'score' }, `${Math.round(total * 100) / 100} / ${questions.length} điểm`),
      button('Làm lại', () => practice(root, quiz, count, onExit, onFinish)),
      button('Quay lại', onExit, { className: 'link' }),
    ));
  }

  show();
}
