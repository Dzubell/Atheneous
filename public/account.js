// Firebase init and the avatar menu, shared by both pages. The admin link is only a shortcut; firestore.rules is the real check.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut }
  from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-auth.js';
import { getFirestore, doc, getDoc } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-firestore.js';
import { el, button } from './ui.js';
import { config } from './config.js';

const app = initializeApp(config.firebase);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const isAdmin = async (user) => (await getDoc(doc(db, 'admins', user.uid))).exists();
export const signIn = () => signInWithPopup(auth, new GoogleAuthProvider()).catch((e) => alert(e.message));

const slot = document.querySelector('#user');
const nameOf = (user) => user.displayName ?? user.email;
const avatar = (user) => user.photoURL
  ? el('img', { src: user.photoURL, alt: '', referrerPolicy: 'no-referrer' })
  : el('span', { ariaHidden: 'true' }, nameOf(user).slice(0, 1).toUpperCase());

function profile(user, admin) {
  const dialog = el('dialog', { className: 'card profile' },
    el('div', { className: 'avatar' }, avatar(user)),
    el('h2', {}, nameOf(user)),
    el('p', {}, user.email),
    el('p', {}, admin ? 'Quản trị viên' : 'Học sinh'),
    button('Đóng', () => dialog.close()));
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

onAuthStateChanged(auth, async (user) => {
  if (!user) return slot.replaceChildren(button('Đăng nhập', signIn));
  // A failed role check only hides the link.
  const admin = await isAdmin(user).catch(() => false);
  if (auth.currentUser !== user) return;
  const menu = el('div', { className: 'menu', id: 'account-menu', popover: 'auto' },
    button('Hồ sơ', () => { menu.hidePopover(); profile(user, admin); }),
    admin && el('a', { href: 'admin.html' }, 'Quản trị'),
    button('Đăng xuất', () => signOut(auth)));
  const toggle = button('', null, { className: 'avatar', ariaLabel: `Tài khoản ${nameOf(user)}` });
  toggle.popoverTargetElement = menu;
  toggle.append(avatar(user));
  slot.replaceChildren(toggle, menu);
});
