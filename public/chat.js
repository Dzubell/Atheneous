import { collection, doc, query, orderBy, limit, where, onSnapshot, getDocs, writeBatch, deleteDoc, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/11.9.0/firebase-firestore.js';
import { el, button } from './ui.js';
import { auth, db } from './account.js';

const WEEK = 7 * 24 * 60 * 60 * 1000;

// Shows the 128 newest messages live. Returns the node and a stop() that ends the live listener.
export function chatPanel({ gid, me, staff }) {
  const uid = auth.currentUser.uid;
  const col = collection(db, 'groups', gid, 'messages');
  const log = el('div', { className: 'chat-log', role: 'log' });
  const status = el('p', { className: 'hint', role: 'status' });

  const draw = (snap) => {
    const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
    log.replaceChildren(...snap.docs.map((d) => el('p', { className: d.data().uid === uid ? 'mine' : '' },
      el('strong', {}, `${d.data().name}: `), d.data().text,
      staff && button('Xóa', () => deleteDoc(d.ref).catch((e) => alert(e.message)), { className: 'link' }))).reverse());
    if (atBottom) log.scrollTop = log.scrollHeight;
  };
  const stop = onSnapshot(query(col, orderBy('at', 'desc'), limit(128)), draw,
    () => { status.textContent = 'Không tải được chat.'; });

  // The rules only allow deleting messages past 7 days. 100 per visit is enough to keep up.
  getDocs(query(col, where('at', '<', new Date(Date.now() - WEEK)), limit(100))).then((old) => {
    if (old.empty) return;
    const batch = writeBatch(db);
    old.docs.forEach((d) => batch.delete(d.ref));
    return batch.commit();
  }).catch(() => {});

  const input = el('input', { required: true, maxLength: 100, placeholder: 'Nhắn tin (tối đa 100 ký tự)', ariaLabel: 'Tin nhắn' });
  const send = el('button', { type: 'submit' }, 'Gửi');
  const form = el('form', { className: 'chat-form' }, input, send);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    send.disabled = true;
    try {
      // lastMsgAt lets the rules enforce the 3 second gap between two messages.
      const batch = writeBatch(db);
      batch.set(doc(col), { uid, name: me.name, text, at: serverTimestamp() });
      batch.update(doc(db, 'groups', gid, 'members', uid), { lastMsgAt: serverTimestamp() });
      await batch.commit();
      input.value = '';
      status.textContent = '';
    } catch (err) {
      status.textContent = err.code === 'permission-denied' ? 'Không gửi được: cần cách nhau 3 giây, hoặc bạn đang bị tắt tiếng.' : err.message;
    }
    send.disabled = false;
    input.focus();
  };
  return { node: el('div', { className: 'card' }, log, status, me.muted ? el('p', {}, 'Bạn đang bị tắt tiếng.') : form), stop };
}
