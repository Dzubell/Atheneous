import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-auth.js';
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch }
  from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-firestore.js';
import { el, button } from './ui.js';
import { auth, db, goSignIn, myQuizzes } from './account.js';
import { setupQuiz } from './setup.js';

const root = document.querySelector('main');
const ROLES = { owner: 'Trưởng nhóm', mod: 'Mod', member: 'Thành viên' };
const uid = () => auth.currentUser.uid;
const groupRef = (gid) => doc(db, 'groups', gid);
const memberRef = (gid, id) => doc(db, 'groups', gid, 'members', id);
// The user's own list of groups; an entry can outlive a kick or a deleted group.
const myRef = (gid) => doc(db, 'users', uid(), 'groups', gid);
const newCode = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10);
const docs = async (...path) => (await getDocs(collection(db, ...path))).docs.map((d) => ({ id: d.id, ...d.data() }));
// null when the rules refuse: not a member, or the group is gone.
const read = (ref) => getDoc(ref).then((d) => d.data() ?? null, (e) => { if (e.code === 'permission-denied') return null; throw e; });

// shortcut: copied into the member doc at join time, a later rename does not update it.
async function myName() {
  const profile = (await getDoc(doc(db, 'users', uid()))).data();
  const user = auth.currentUser;
  return (profile?.displayName || user.displayName || user.email.split('@')[0]).slice(0, 80);
}

const fail = (err) => root.replaceChildren(el('p', { role: 'alert' }, err.message), button('Về danh sách nhóm', () => location.assign('/groups.html')));

// Runs an action once, disabling its button and reporting failures.
const act = (label, fn, props) => button(label, async (e) => {
  e.target.disabled = true;
  try { await fn(); } catch (err) { alert(err.message); }
  e.target.disabled = false;
}, props);

function form(label, submitText, maxLength, run) {
  const input = el('input', { required: true, maxLength });
  const submit = el('button', { type: 'submit' }, submitText);
  const node = el('form', { className: 'card' }, el('label', {}, label, input), submit);
  node.onsubmit = async (e) => {
    e.preventDefault();
    submit.disabled = true;
    try { await run(input.value.trim()); } catch (err) { alert(err.message); }
    submit.disabled = false;
  };
  return node;
}

async function create(name) {
  if (!name) return;
  const gid = doc(collection(db, 'groups')).id;
  const code = newCode();
  const batch = writeBatch(db);
  batch.set(groupRef(gid), { name, ownerId: uid(), code });
  batch.set(doc(db, 'invites', code), { groupId: gid });
  batch.set(memberRef(gid, uid()), { uid: uid(), name: await myName(), role: 'owner', code });
  batch.set(myRef(gid), {});
  await batch.commit();
  location.assign(`/groups.html?g=${gid}`);
}

async function join(typed) {
  const code = typed.toLowerCase();
  const invite = /^[0-9a-f]{10}$/.test(code) && (await getDoc(doc(db, 'invites', code))).data();
  if (!invite) throw new Error('Mã mời không đúng.');
  const gid = invite.groupId;
  if (!(await read(memberRef(gid, uid())))) await setDoc(memberRef(gid, uid()), { uid: uid(), name: await myName(), role: 'member', code });
  await setDoc(myRef(gid), {});
  location.assign(`/groups.html?g=${gid}`);
}

async function list() {
  const mine = await docs('users', uid(), 'groups');
  const groups = (await Promise.all(mine.map(async ({ id }) => {
    const group = await read(groupRef(id));
    if (!group) await deleteDoc(myRef(id));
    return group && { id, ...group };
  }))).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  root.replaceChildren(
    form('Tên nhóm mới', 'Tạo nhóm', 60, create),
    form('Mã mời', 'Vào nhóm', 10, join),
    ...groups.map((g) => el('section', { className: 'card' },
      el('h2', {}, g.name),
      el('p', {}, g.ownerId === uid() ? 'Bạn là trưởng nhóm' : ''),
      el('a', { href: `/groups.html?g=${g.id}` }, 'Mở nhóm →'))),
    ...(groups.length ? [] : [el('p', {}, 'Bạn chưa ở nhóm nào.')]));
}

async function removeGroup(gid, group) {
  const [quizzes, members] = await Promise.all([docs('groups', gid, 'quizzes'), docs('groups', gid, 'members')]);
  const refs = [...quizzes.map((q) => doc(db, 'groups', gid, 'quizzes', q.id)), ...members.map((m) => memberRef(gid, m.id))];
  // Batches hold 500 writes. The group goes last, so a failed run can be repeated by the owner.
  while (refs.length > 400) {
    const batch = writeBatch(db);
    refs.splice(0, 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
  const batch = writeBatch(db);
  [...refs, doc(db, 'invites', group.code), groupRef(gid), myRef(gid)].forEach((r) => batch.delete(r));
  await batch.commit();
}

async function show(gid) {
  const [group, me] = await Promise.all([read(groupRef(gid)), read(memberRef(gid, uid()))]);
  if (!group || !me) return fail(new Error('Bạn không ở trong nhóm này.'));
  const owner = me.role === 'owner';
  const poster = owner || me.role === 'mod';
  const reload = () => show(gid);
  const [rows, members, own] = await Promise.all([docs('groups', gid, 'quizzes'), docs('groups', gid, 'members'), poster ? myQuizzes() : []]);
  const quizzes = rows.map((r) => ({ id: r.id, postedBy: r.postedBy, quiz: JSON.parse(r.data) }))
    .sort((a, b) => a.quiz.title.localeCompare(b.quiz.title, 'vi'));

  let post;
  if (poster) {
    const select = el('select', {}, own.map((q) => el('option', { value: q.id }, q.quiz.title)));
    post = el('div', { className: 'card' },
      el('h2', {}, 'Đăng bài vào nhóm'),
      own.length
        ? [el('label', {}, 'Bài của tôi', select),
          act('Đăng', async () => {
            const { quiz } = own.find((q) => q.id === select.value);
            await setDoc(doc(collection(db, 'groups', gid, 'quizzes')), { postedBy: uid(), data: JSON.stringify(quiz) });
            await reload();
          }, { className: 'primary' })]
        : el('a', { href: '/mine.html' }, 'Tạo bài trước →'));
  }

  const manage = (m) => {
    if (m.id === uid() || m.role === 'owner') return [];
    return [
      owner && act(m.role === 'mod' ? 'Bỏ mod' : 'Cấp mod', async () => {
        await updateDoc(memberRef(gid, m.id), { role: m.role === 'mod' ? 'member' : 'mod' });
        await reload();
      }),
      (owner || (me.role === 'mod' && m.role === 'member')) && act('Mời ra', async () => {
        if (!confirm(`Mời ${m.name} ra khỏi nhóm? Họ vẫn vào lại được nếu còn mã mời.`)) return;
        await deleteDoc(memberRef(gid, m.id));
        await reload();
      }, { className: 'danger' }),
    ];
  };

  root.replaceChildren(...[
    el('div', { className: 'card' },
      button('← Nhóm của tôi', () => location.assign('/groups.html'), { className: 'link' }),
      el('h1', {}, group.name),
      el('p', {}, ROLES[me.role]),
      poster && el('p', {}, 'Mã mời: ', el('code', {}, group.code)),
      owner && act('Đổi mã mời', async () => {
        const code = newCode();
        const batch = writeBatch(db);
        batch.delete(doc(db, 'invites', group.code));
        batch.set(doc(db, 'invites', code), { groupId: gid });
        batch.update(groupRef(gid), { code });
        await batch.commit();
        await reload();
      }),
      owner
        ? act('Xóa nhóm', async () => {
          if (!confirm(`Xóa vĩnh viễn nhóm "${group.name}" và mọi bài trong nhóm?`)) return;
          await removeGroup(gid, group);
          location.assign('/groups.html');
        }, { className: 'danger' })
        : act('Rời nhóm', async () => {
          if (!confirm('Rời nhóm này?')) return;
          await deleteDoc(memberRef(gid, uid()));
          await deleteDoc(myRef(gid));
          location.assign('/groups.html');
        }, { className: 'danger' })),
    post,
    ...quizzes.map((row) => el('section', { className: 'card' },
      el('h2', {}, row.quiz.title),
      el('p', {}, `${row.quiz.subject} · ${row.quiz.topic} · ${row.quiz.questions.length} câu`),
      button('Làm bài', () => setupQuiz(root, row, () => reload().catch(fail)), { className: 'primary' }),
      (owner || (me.role === 'mod' && row.postedBy === uid())) && act('Gỡ khỏi nhóm', async () => {
        if (!confirm(`Gỡ "${row.quiz.title}" khỏi nhóm?`)) return;
        await deleteDoc(doc(db, 'groups', gid, 'quizzes', row.id));
        await reload();
      }, { className: 'danger' }))),
    !quizzes.length && el('p', {}, 'Nhóm chưa có bài nào.'),
    el('section', { className: 'card' }, el('h2', {}, `Thành viên (${members.length})`),
      members.map((m) => el('div', { className: 'row' }, el('span', {}, `${m.name} · ${ROLES[m.role]}`), manage(m)))),
  ].filter(Boolean));
}

onAuthStateChanged(auth, async (user) => {
  try {
    if (!user) return root.replaceChildren(el('p', {}, 'Đăng nhập để tạo hoặc vào nhóm.'), button('Đăng nhập', goSignIn));
    const gid = new URLSearchParams(location.search).get('g');
    await (gid && /^\w+$/.test(gid) ? show(gid) : list());
  } catch (err) { fail(err); }
});
