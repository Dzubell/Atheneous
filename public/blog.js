import { collection, doc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, query, where, orderBy, limit, serverTimestamp, increment }
  from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-firestore.js';
import { el, button, act, chip, fill } from './ui.js';
import { auth, db } from './account.js';

// Announcements by the owner and mods, with one up or down vote per member per post.
export async function blogPanel({ gid, me, owner, staff, quizzes, onQuiz }) {
  const uid = auth.currentUser.uid;
  const postsCol = collection(db, 'groups', gid, 'posts');
  const postRef = (id) => doc(postsCol, id);
  let posts = [];
  const votes = new Map();
  let sort = 'new';

  async function load() {
    // shortcut: only the 50 newest posts load and "Hay nhất" sorts inside them, add paging past that.
    const [snap, mine] = await Promise.all([
      getDocs(query(postsCol, orderBy('createdAt', 'desc'), limit(50))),
      getDocs(query(collection(db, 'groups', gid, 'votes'), where('uid', '==', uid))),
    ]);
    posts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    votes.clear();
    mine.docs.forEach((d) => votes.set(d.data().postId, d.data().v));
  }

  // The vote and the post score change in one batch; the rules reject any score that does not match the votes.
  async function vote(post, v) {
    const old = votes.get(post.id) ?? 0;
    const next = old === v ? 0 : v;
    const ref = doc(db, 'groups', gid, 'votes', `${post.id}_${uid}`);
    const batch = writeBatch(db);
    if (next) batch.set(ref, { postId: post.id, uid, v: next });
    else batch.delete(ref);
    batch.update(postRef(post.id), { score: increment(next - old) });
    await batch.commit();
    post.score += next - old;
    if (next) votes.set(post.id, next);
    else votes.delete(post.id);
    draw();
  }

  const card = (p) => {
    const arrow = (v, label, text) => {
      const b = button(text, () => vote(p, v).catch((e) => alert(e.message)), { ariaLabel: label });
      b.setAttribute('aria-pressed', String(votes.get(p.id) === v));
      return b;
    };
    const change = (fn) => async () => { await fn(); await load(); draw(); };
    return el('section', { className: 'card post' },
      el('div', { className: 'votes' }, arrow(1, 'Bình chọn lên', '▲'), el('strong', {}, String(p.score)), arrow(-1, 'Bình chọn xuống', '▼')),
      el('div', {},
        p.pinned && el('p', { className: 'meta' }, 'Đã ghim'),
        el('h2', {}, p.title),
        el('p', { className: 'meta' }, `${p.authorName} · ${p.createdAt?.toDate().toLocaleDateString('vi') ?? ''}`),
        el('p', { className: 'post-body' }, p.body),
        p.quizId && button('Làm bài được giao', () => onQuiz(p.quizId).catch((e) => alert(e.message)), { className: 'primary' }),
        staff && act(p.pinned ? 'Bỏ ghim' : 'Ghim', change(() => updateDoc(postRef(p.id), { pinned: !p.pinned }))),
        (owner || (staff && p.authorId === uid)) && act('Xóa', change(async () => {
          if (confirm(`Xóa bài "${p.title}"?`)) await deleteDoc(postRef(p.id));
        }), { className: 'danger' })));
  };

  const list = el('div', { className: 'stack' });
  function draw() {
    const shown = [...posts].sort((a, b) => (b.pinned - a.pinned) || (sort === 'top' ? b.score - a.score : 0));
    fill(list,
      el('div', { className: 'segmented' },
        chip('Mới', sort === 'new', () => { sort = 'new'; draw(); }),
        chip('Hay nhất', sort === 'top', () => { sort = 'top'; draw(); })),
      ...shown.map(card),
      !shown.length && el('p', {}, 'Chưa có bài viết nào.'));
  }

  function composer() {
    const title = el('input', { required: true, maxLength: 100 });
    const body = el('textarea', { required: true, maxLength: 2000, rows: 4 });
    const pick = el('select', {}, el('option', { value: '' }, 'Không gắn bài tập'),
      quizzes.map((q) => el('option', { value: q.id }, q.quiz.title)));
    const form = el('form', { className: 'card' }, el('h2', {}, 'Đăng bài viết'),
      el('label', {}, 'Tiêu đề', title), el('label', {}, 'Nội dung', body), el('label', {}, 'Gắn bài tập', pick),
      el('button', { type: 'submit' }, 'Đăng'));
    form.onsubmit = async (e) => {
      e.preventDefault();
      const submit = form.querySelector('[type=submit]');
      submit.disabled = true;
      try {
        if (!title.value.trim() || !body.value.trim()) throw new Error('Cần có tiêu đề và nội dung.');
        await setDoc(doc(postsCol), {
          title: title.value.trim(), body: body.value.trim(), authorId: uid, authorName: me.name,
          createdAt: serverTimestamp(), score: 0, pinned: false, ...(pick.value && { quizId: pick.value }),
        });
        form.reset();
        await load();
        draw();
      } catch (err) { alert(err.message); }
      submit.disabled = false;
    };
    return form;
  }

  await load();
  draw();
  return el('div', { className: 'stack' }, staff && composer(), list);
}
