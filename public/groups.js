import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-auth.js';
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, query, where, limit }
  from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-firestore.js';
import { el, button, act, chip, fill } from './ui.js';
import { fold } from './quiz.js';
import { auth, db, goSignIn, myQuizzes, myName } from './account.js';
import { setupQuiz } from './setup.js';
import { groupForm, newCode } from './groupform.js';
import { blogPanel } from './blog.js';
import { chatPanel } from './chat.js';

const root = document.querySelector('main');
const ROLES = { owner: 'Trưởng nhóm', mod: 'Mod', member: 'Thành viên' };
const TABS = [['feed', 'Bảng tin'], ['quizzes', 'Bài tập'], ['chat', 'Chat'], ['members', 'Thành viên']];
const uid = () => auth.currentUser.uid;
const groupRef = (gid) => doc(db, 'groups', gid);
const memberRef = (gid, id) => doc(db, 'groups', gid, 'members', id);
const inviteRef = (gid) => doc(db, 'groups', gid, 'secret', 'invite');
// The user's own list of groups; an entry can outlive a kick or a deleted group.
const myRef = (gid) => doc(db, 'users', uid(), 'groups', gid);
const docs = async (...path) => (await getDocs(collection(db, ...path))).docs.map((d) => ({ id: d.id, ...d.data() }));
// null when the rules refuse: not a member, or the group is gone.
const read = (ref) => getDoc(ref).then((d) => d.data() ?? null, (e) => { if (e.code === 'permission-denied') return null; throw e; });
const byName = (a, b) => a.name.localeCompare(b.name, 'vi');
const page = (...kids) => root.replaceChildren(el('div', { className: 'panel' }, ...kids));
const fail = (err) => page(el('p', { role: 'alert' }, err.message), button('Về danh sách nhóm', () => location.assign('/groups.html')));
const privacyText = (g) => (g.privacy === 'public' ? 'Công khai' : 'Riêng tư');

// A public group needs no code. shortcut: a kicked member can rejoin a public group, add a ban list if that matters.
async function join(gid, code) {
  if (!(await read(memberRef(gid, uid())))) await setDoc(memberRef(gid, uid()), { uid: uid(), name: await myName(), role: 'member', ...(code && { code }) });
  await setDoc(myRef(gid), {});
  location.assign(`/groups.html?g=${gid}`);
}

async function joinByCode(typed) {
  const code = typed.toLowerCase();
  const invite = /^[0-9a-f]{10}$/.test(code) && (await getDoc(doc(db, 'invites', code))).data();
  if (!invite) throw new Error('Mã mời không đúng.');
  await join(invite.groupId, code);
}

let listTab = 'mine';
async function list() {
  const mine = await docs('users', uid(), 'groups');
  const have = new Set(mine.map((m) => m.id));
  const tabs = el('div', { className: 'segmented' });
  const found = el('div', { className: 'stack' });
  const card = (g, action) => el('section', { className: 'card' },
    el('h2', {}, g.name), el('p', { className: 'meta' }, privacyText(g)), g.bio && el('p', {}, g.bio), action);

  const view = async (tab) => {
    listTab = tab;
    tabs.replaceChildren(...[['mine', 'Nhóm của tôi'], ['explore', 'Khám phá']].map(([k, t]) => chip(t, k === tab, () => view(k).catch(fail))));
    found.replaceChildren(el('p', {}, 'Đang tải…'));
    if (tab === 'mine') {
      const groups = (await Promise.all(mine.map(async ({ id }) => {
        const g = await read(groupRef(id));
        if (!g) await deleteDoc(myRef(id));
        return g && { id, ...g };
      }))).filter(Boolean).sort(byName);
      return fill(found, ...groups.map((g) => card(g, el('a', { href: `/groups.html?g=${g.id}` }, 'Mở nhóm →'))),
        !groups.length && el('p', {}, 'Bạn chưa ở nhóm nào. Hãy tạo nhóm, nhập mã mời hoặc vào Khám phá.'));
    }
    // shortcut: lists the first 50 public groups, add server-side search past that.
    const snap = await getDocs(query(collection(db, 'groups'), where('privacy', '==', 'public'), limit(50)));
    const groups = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((g) => !have.has(g.id)).sort(byName);
    const search = el('input', { type: 'search', placeholder: 'Tìm nhóm…', ariaLabel: 'Tìm nhóm' });
    const grid = el('div', { className: 'stack' });
    const draw = () => {
      const shown = groups.filter((g) => fold(g.name).includes(fold(search.value)));
      fill(grid, ...shown.map((g) => card(g, act('Vào nhóm', () => join(g.id), { className: 'primary' }))),
        !shown.length && el('p', {}, 'Không có nhóm công khai nào phù hợp.'));
    };
    search.oninput = draw;
    draw();
    found.replaceChildren(search, grid);
  };

  const code = el('input', { required: true, maxLength: 10 });
  const submit = el('button', { type: 'submit' }, 'Vào nhóm');
  const codeForm = el('form', { className: 'card' }, el('label', {}, 'Có mã mời?', code), submit);
  codeForm.onsubmit = async (e) => {
    e.preventDefault();
    submit.disabled = true;
    try { await joinByCode(code.value.trim()); } catch (err) { alert(err.message); }
    submit.disabled = false;
  };
  page(button('+ Tạo nhóm', () => location.assign('/group-new.html'), { className: 'primary' }), codeForm, tabs, found);
  await view(listTab);
}

async function removeGroup(gid, code) {
  const parts = await Promise.all(['quizzes', 'posts', 'messages', 'members'].map((name) => getDocs(collection(db, 'groups', gid, name))));
  const refs = parts.flatMap((p) => p.docs.map((d) => d.ref));
  // Small batches keep the rules' document-read limit safe. The group goes last, so a failed run can be repeated.
  // Votes stay behind as unreachable leftovers: the rules let a user read only their own.
  while (refs.length > 100) {
    const batch = writeBatch(db);
    refs.splice(0, 100).forEach((r) => batch.delete(r));
    await batch.commit();
  }
  const batch = writeBatch(db);
  [...refs, inviteRef(gid), ...(code ? [doc(db, 'invites', code)] : []), groupRef(gid), myRef(gid)].forEach((r) => batch.delete(r));
  await batch.commit();
}

let tab = 'feed';
let stop = () => {};
let seq = 0;

async function show(gid) {
  stop();
  stop = () => {};
  const [group, me] = await Promise.all([read(groupRef(gid)), read(memberRef(gid, uid()))]);
  if (!group || !me) return fail(new Error('Bạn không ở trong nhóm này.'));
  const owner = me.role === 'owner';
  const staff = owner || me.role === 'mod';
  const invite = staff ? await read(inviteRef(gid)) : null;
  const reload = () => show(gid).catch(fail);
  const title = (q) => q.quiz.title;
  const quizRows = async () => (await docs('groups', gid, 'quizzes'))
    .map((r) => ({ id: r.id, postedBy: r.postedBy, quiz: JSON.parse(r.data) })).sort((a, b) => title(a).localeCompare(title(b), 'vi'));
  const openQuiz = async (id) => {
    const q = await read(doc(db, 'groups', gid, 'quizzes', id));
    if (!q) throw new Error('Bài này đã bị gỡ khỏi nhóm.');
    setupQuiz(root, { id, quiz: JSON.parse(q.data) }, reload);
  };

  const panels = {
    feed: async () => blogPanel({ gid, me, owner, staff, quizzes: staff ? await quizRows() : [], onQuiz: openQuiz }),
    chat: () => { const c = chatPanel({ gid, me, staff }); stop = c.stop; return c.node; },
    async quizzes() {
      const [rows, own] = await Promise.all([quizRows(), staff ? myQuizzes() : []]);
      const select = el('select', {}, own.map((q) => el('option', { value: q.id }, title(q))));
      return el('div', { className: 'stack' },
        staff && el('div', { className: 'card' }, el('h2', {}, 'Đăng bài vào nhóm'),
          own.length
            ? [el('label', {}, 'Bài của tôi', select), act('Đăng', async () => {
              await setDoc(doc(collection(db, 'groups', gid, 'quizzes')), { postedBy: uid(), data: JSON.stringify(own.find((q) => q.id === select.value).quiz) });
              await open('quizzes');
            }, { className: 'primary' })]
            : el('a', { href: '/mine.html' }, 'Tạo bài trước →')),
        ...rows.map((row) => el('section', { className: 'card' },
          el('h2', {}, title(row)),
          el('p', {}, `${row.quiz.subject} · ${row.quiz.topic} · ${row.quiz.questions.length} câu`),
          button('Làm bài', () => setupQuiz(root, row, reload), { className: 'primary' }),
          (owner || (me.role === 'mod' && row.postedBy === uid())) && act('Gỡ khỏi nhóm', async () => {
            if (!confirm(`Gỡ "${title(row)}" khỏi nhóm?`)) return;
            await deleteDoc(doc(db, 'groups', gid, 'quizzes', row.id));
            await open('quizzes');
          }, { className: 'danger' }))),
        !rows.length && el('p', {}, 'Nhóm chưa có bài nào.'));
    },
    async members() {
      const members = (await docs('groups', gid, 'members')).sort(byName);
      const manage = (m) => {
        if (m.id === uid() || m.role === 'owner') return [];
        const over = owner || (me.role === 'mod' && m.role === 'member');
        const set = (fields) => async () => { await updateDoc(memberRef(gid, m.id), fields); await open('members'); };
        return [
          owner && act(m.role === 'mod' ? 'Bỏ mod' : 'Cấp mod', set({ role: m.role === 'mod' ? 'member' : 'mod' })),
          over && act(m.muted ? 'Bật tiếng' : 'Tắt tiếng', set({ muted: !m.muted })),
          over && act('Mời ra', async () => {
            if (!confirm(`Mời ${m.name} ra khỏi nhóm?`)) return;
            await deleteDoc(memberRef(gid, m.id));
            await open('members');
          }, { className: 'danger' }),
        ];
      };
      return el('section', { className: 'card' }, el('h2', {}, `Thành viên (${members.length})`),
        members.map((m) => el('div', { className: 'row' }, el('span', {}, `${m.name} · ${ROLES[m.role]}${m.muted ? ' · tắt tiếng' : ''}`), manage(m))));
    },
  };

  const head = el('div', { className: 'stack' });
  let editing = false;
  const drawHead = () => fill(head,
    el('div', { className: 'card' },
      button('← Nhóm của tôi', () => location.assign('/groups.html'), { className: 'link' }),
      el('h1', {}, group.name),
      el('p', { className: 'meta' }, `${privacyText(group)} · ${ROLES[me.role]}`),
      group.bio && el('p', {}, group.bio),
      invite && el('p', {}, 'Mã mời: ', el('code', {}, invite.code)),
      owner && button('Cài đặt', () => { editing = !editing; drawHead(); }),
      owner && invite && act('Đổi mã mời', async () => {
        const code = newCode();
        const batch = writeBatch(db);
        batch.delete(doc(db, 'invites', invite.code));
        batch.set(doc(db, 'invites', code), { groupId: gid });
        batch.set(inviteRef(gid), { code });
        await batch.commit();
        await reload();
      }),
      owner
        ? act('Xóa nhóm', async () => {
          if (!confirm(`Xóa vĩnh viễn nhóm "${group.name}" và mọi thứ trong nhóm?`)) return;
          await removeGroup(gid, invite?.code);
          location.assign('/groups.html');
        }, { className: 'danger' })
        : act('Rời nhóm', async () => {
          if (!confirm('Rời nhóm này?')) return;
          await deleteDoc(memberRef(gid, uid()));
          await deleteDoc(myRef(gid));
          location.assign('/groups.html');
        }, { className: 'danger' })),
    editing && groupForm(group, 'Lưu', async (values) => { await updateDoc(groupRef(gid), values); await reload(); }));

  const tabBar = el('div', { className: 'segmented', role: 'group', ariaLabel: 'Mục của nhóm' });
  const body = el('div', { className: 'stack' });
  async function open(key) {
    const mine = ++seq;
    stop();
    stop = () => {};
    tab = key;
    tabBar.replaceChildren(...TABS.map(([k, t]) => chip(t, k === key, () => open(k).catch(fail))));
    body.replaceChildren(el('p', {}, 'Đang tải…'));
    const node = await panels[key]();
    // A slower tab must not overwrite one opened after it.
    if (mine === seq) body.replaceChildren(node);
    else if (key === 'chat') stop();
  }
  drawHead();
  page(head, tabBar, body);
  await open(tab);
}

onAuthStateChanged(auth, async (user) => {
  try {
    if (!user) return page(el('p', {}, 'Đăng nhập để tạo hoặc vào nhóm.'), button('Đăng nhập', goSignIn));
    const gid = new URLSearchParams(location.search).get('g');
    // Firestore document IDs may contain hyphens and other punctuation.
    // Treat the query value as an opaque ID; Firestore applies access rules.
    await (gid ? show(gid) : list());
  } catch (err) { fail(err); }
});
