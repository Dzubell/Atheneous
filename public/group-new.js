import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-auth.js';
import { collection, doc, writeBatch } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-firestore.js';
import { el, button } from './ui.js';
import { auth, db, goSignIn, myName } from './account.js';
import { groupForm, newCode } from './groupform.js';

const root = document.querySelector('main');

async function create(values) {
  const uid = auth.currentUser.uid;
  const gid = doc(collection(db, 'groups')).id;
  const code = newCode();
  const batch = writeBatch(db);
  batch.set(doc(db, 'groups', gid), { ...values, ownerId: uid });
  batch.set(doc(db, 'groups', gid, 'secret', 'invite'), { code });
  batch.set(doc(db, 'invites', code), { groupId: gid });
  batch.set(doc(db, 'groups', gid, 'members', uid), { uid, name: await myName(), role: 'owner' });
  batch.set(doc(db, 'users', uid, 'groups', gid), {});
  await batch.commit();
  location.assign(`/groups.html?g=${gid}`);
}

onAuthStateChanged(auth, (user) => root.replaceChildren(el('div', { className: 'panel' },
  user
    ? [button('← Nhóm của tôi', () => location.assign('/groups.html'), { className: 'link' }),
      el('h1', {}, 'Tạo nhóm mới'),
      groupForm({ name: '', bio: '', privacy: 'private' }, 'Tạo nhóm', create)]
    : [el('p', {}, 'Đăng nhập để tạo nhóm.'), button('Đăng nhập', goSignIn)])));
