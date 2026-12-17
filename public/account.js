// Firebase init and the avatar menu, shared by both pages. The admin link is only a shortcut; firestore.rules is the real check.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut }
  from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-firestore.js';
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

// Fills account.html; other pages have no such element.
function renderAccount(user, admin) {
  const page = document.querySelector('main[data-page=account]');
  if (!page) return;
  page.replaceChildren(user
    ? el('div', { className: 'card profile' },
      el('div', { className: 'avatar' }, avatar(user)),
      el('h1', {}, nameOf(user)),
      el('p', {}, user.email),
      el('p', {}, admin ? 'Quản trị viên' : 'Học sinh'),
      button('Đăng xuất', () => signOut(auth)))
    : el('div', { className: 'card profile' }, el('p', {}, 'Đăng nhập để xem hồ sơ.'), button('Đăng nhập bằng Google', signIn)));
}

export async function report(quizId) {
  await auth.authStateReady();
  // The popup needs the click itself, so the student presses the flag again after signing in.
  if (!auth.currentUser) return signIn();
  const reason = prompt('Bài này sai ở đâu? (ví dụ: câu 3 sai đáp án)');
  if (reason === null) return;
  try {
    await setDoc(doc(db, 'reports', `${quizId}_${auth.currentUser.uid}`), { quizId, reason: reason.trim().slice(0, 500), at: serverTimestamp() });
    alert('Đã gửi báo lỗi. Cảm ơn bạn!');
  } catch (err) {
    alert(err.code === 'permission-denied' ? 'Không gửi được. Có thể bạn đã báo bài này rồi.' : err.message);
  }
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    renderAccount(null);
    return slot.replaceChildren(button('Đăng nhập', signIn));
  }
  // A failed role check only hides the link.
  const admin = await isAdmin(user).catch(() => false);
  if (auth.currentUser !== user) return;
  const menu = el('div', { className: 'menu', id: 'account-menu', popover: 'auto' },
    el('a', { href: 'account.html' }, 'Hồ sơ'),
    admin && el('a', { href: 'admin.html' }, 'Quản trị'),
    button('Đăng xuất', () => signOut(auth)));
  const toggle = button('', null, { className: 'avatar', ariaLabel: `Tài khoản ${nameOf(user)}` });
  toggle.popoverTargetElement = menu;
  toggle.append(avatar(user));
  slot.replaceChildren(toggle, menu);
  renderAccount(user, admin);
});
