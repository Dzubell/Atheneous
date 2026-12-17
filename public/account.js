// Firebase init and the avatar menu, shared by both pages. The admin link is only a shortcut; firestore.rules is the real check.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, sendPasswordResetEmail }
  from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-firestore.js';
import { el, button } from './ui.js';
import { config } from './config.js';

const app = initializeApp(config.firebase);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const isAdmin = async (user) => (await getDoc(doc(db, 'admins', user.uid))).exists();
// All sign-ins happen on account.html, which then sends the user back to `next`.
export const goSignIn = () => location.assign(`/account.html?next=${encodeURIComponent(location.pathname)}`);

const slot = document.querySelector('#user');
const nameOf = (user) => user.displayName || user.email;
const avatar = (user) => user.photoURL
  ? el('img', { src: user.photoURL, alt: '', referrerPolicy: 'no-referrer' })
  : el('span', { ariaHidden: 'true' }, nameOf(user).slice(0, 1).toUpperCase());

const ERRORS = {
  'auth/invalid-credential': 'Email hoặc mật khẩu không đúng.',
  'auth/email-already-in-use': 'Email này đã có tài khoản. Hãy đăng nhập.',
  'auth/weak-password': 'Mật khẩu cần ít nhất 6 ký tự.',
  'auth/invalid-email': 'Email không hợp lệ.',
  'auth/too-many-requests': 'Thử quá nhiều lần. Đợi một lát rồi thử lại.',
};

// Only a path on this site, so a crafted link cannot send the user elsewhere.
function goNext() {
  const next = new URL(new URLSearchParams(location.search).get('next') || location.pathname, location.origin);
  // With no `next`, this reloads the page, which also picks up the name saved after sign-up.
  location.assign(next.origin === location.origin ? next.pathname : location.pathname);
}

function loginForm(signingUp = false, typed = '') {
  const input = (label, props) => {
    const node = el('input', { required: true, ...props });
    return [el('label', {}, label, node), node];
  };
  const [nameRow, name] = input('Họ tên', { autocomplete: 'name', maxLength: 80 });
  const [emailRow, email] = input('Email', { type: 'email', autocomplete: 'email', value: typed });
  const [passRow, password] = input('Mật khẩu', { type: 'password', minLength: 6, autocomplete: signingUp ? 'new-password' : 'current-password' });
  const status = el('p', { role: 'status' });
  const run = async (action) => {
    status.textContent = '';
    try { await action(); goNext(); } catch (e) { status.textContent = ERRORS[e.code] ?? e.message; }
  };
  const submit = el('button', { type: 'submit' }, signingUp ? 'Tạo tài khoản' : 'Đăng nhập');
  const form = el('form', {}, signingUp && nameRow, emailRow, passRow, submit);
  form.onsubmit = async (e) => {
    e.preventDefault();
    submit.disabled = true;
    await run(async () => {
      if (!signingUp) return signInWithEmailAndPassword(auth, email.value, password.value);
      const { user } = await createUserWithEmailAndPassword(auth, email.value, password.value);
      await updateProfile(user, { displayName: name.value.trim() });
    });
    submit.disabled = false;
  };
  // Same message whether or not the address has an account.
  const reset = async () => {
    if (!email.reportValidity()) return;
    try {
      await sendPasswordResetEmail(auth, email.value);
      status.textContent = 'Nếu email đã đăng ký, bạn sẽ nhận được thư đặt lại mật khẩu.';
    } catch (e) { status.textContent = ERRORS[e.code] ?? e.message; }
  };
  return el('div', { className: 'card profile login' },
    el('h1', {}, signingUp ? 'Tạo tài khoản' : 'Đăng nhập'),
    form,
    status,
    !signingUp && button('Quên mật khẩu?', reset, { className: 'link' }),
    button(signingUp ? 'Đã có tài khoản? Đăng nhập' : 'Chưa có tài khoản? Đăng ký',
      () => document.querySelector('main').replaceChildren(loginForm(!signingUp, email.value)), { className: 'link' }),
    el('p', { className: 'or' }, 'hoặc'),
    button('Tiếp tục với Google', () => run(() => signInWithPopup(auth, new GoogleAuthProvider()))));
}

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
    : loginForm());
}

export async function report(quizId) {
  await auth.authStateReady();
  if (!auth.currentUser) return goSignIn();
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
    // The account page already shows the form.
    return slot.replaceChildren(...(document.querySelector('main[data-page=account]') ? [] : [button('Đăng nhập', goSignIn)]));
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
