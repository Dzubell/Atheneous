// Needs Java 21+. Run:
//   npm i --no-save firebase @firebase/rules-unit-testing
//   npx firebase-tools emulators:exec --only firestore --project demo-x "node rules.test.mjs"
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds as ok, assertFails as no } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, collection, query, where, serverTimestamp, increment, Timestamp }
  from 'firebase/firestore';

const env = await initializeTestEnvironment({ projectId: 'demo-x', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
await env.clearFirestore();
const [a, b, c] = ['a', 'b', 'c'].map((u) => env.authenticatedContext(u).firestore());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const code = '0123456789';
const member = (uid, role = 'member', extra = {}) => ({ uid, name: uid, role, ...extra });

// A private group "g" owned by a, a public group "pub" owned by a.
async function createGroup(gid, privacy, groupCode) {
  const batch = writeBatch(a);
  batch.set(doc(a, 'groups', gid), { name: gid, bio: '', privacy, ownerId: 'a' });
  batch.set(doc(a, 'groups', gid, 'secret', 'invite'), { code: groupCode });
  batch.set(doc(a, 'invites', groupCode), { groupId: gid });
  batch.set(doc(a, 'groups', gid, 'members', 'a'), member('a', 'owner'));
  return batch.commit();
}

// Private quizzes
await ok(setDoc(doc(a, 'quizzes/q'), { ownerId: 'a', data: '{}', rev: 1 }));
await no(getDoc(doc(b, 'quizzes/q')));

// Group creation
await no(setDoc(doc(b, 'groups/x'), { name: 'x', bio: '', privacy: 'public', ownerId: 'a' }));
await no(setDoc(doc(b, 'groups/x'), { name: '', bio: '', privacy: 'public', ownerId: 'b' }));
await ok(createGroup('g', 'private', code));
await ok(createGroup('pub', 'public', 'abcdefabcd'));

// Visibility and discovery
await no(getDoc(doc(b, 'groups/g')));
await ok(getDoc(doc(b, 'groups/pub')));
await ok(getDocs(query(collection(b, 'groups'), where('privacy', '==', 'public'))));
await no(getDocs(collection(b, 'groups')));
await no(getDoc(doc(b, 'groups/pub/secret/invite')));
await ok(getDoc(doc(a, 'groups/g/secret/invite')));

// Joining
await no(setDoc(doc(b, 'groups/g/members/b'), member('b')));
await no(setDoc(doc(b, 'groups/g/members/b'), member('b', 'member', { code: 'ffffffffff' })));
await no(setDoc(doc(b, 'groups/g/members/b'), member('b', 'mod', { code })));
await ok(setDoc(doc(b, 'groups/g/members/b'), member('b', 'member', { code })));
await no(setDoc(doc(c, 'groups/pub/members/c'), member('c', 'mod')));
await ok(setDoc(doc(c, 'groups/pub/members/c'), member('c')));
await no(getDoc(doc(b, 'groups/g/secret/invite')));

// Settings and roles
await ok(updateDoc(doc(a, 'groups/g'), { privacy: 'public' }));
await ok(updateDoc(doc(a, 'groups/g'), { privacy: 'private' }));
await no(updateDoc(doc(b, 'groups/g'), { name: 'mine now' }));
await no(updateDoc(doc(b, 'groups/g/members/b'), { role: 'mod' }));
await no(updateDoc(doc(b, 'groups/g/members/b'), { muted: false }));

// Posts and votes
const post = { title: 'T', body: 'B', authorId: 'a', authorName: 'a', createdAt: serverTimestamp(), score: 0, pinned: false };
await no(setDoc(doc(b, 'groups/g/posts/p0'), { ...post, authorId: 'b', authorName: 'b' }));
await ok(setDoc(doc(a, 'groups/g/posts/p1'), post));
await no(setDoc(doc(a, 'groups/g/posts/p2'), { ...post, score: 5 }));
await ok(getDoc(doc(b, 'groups/g/posts/p1')));
await ok(updateDoc(doc(a, 'groups/g/posts/p1'), { pinned: true }));
await no(updateDoc(doc(b, 'groups/g/posts/p1'), { pinned: true }));
const vote = (db, v, delta, keep = true) => {
  const batch = writeBatch(db);
  const ref = doc(db, 'groups/g/votes/p1_b');
  if (keep) batch.set(ref, { postId: 'p1', uid: 'b', v });
  else batch.delete(ref);
  batch.update(doc(db, 'groups/g/posts/p1'), { score: increment(delta) });
  return batch.commit();
};
await no(vote(b, 1, 5));
await no(updateDoc(doc(b, 'groups/g/posts/p1'), { score: increment(1) }));
await no(setDoc(doc(b, 'groups/g/votes/p1_b'), { postId: 'p1', uid: 'b', v: 1 }));
await ok(vote(b, 1, 1));
await ok(vote(b, -1, -2));
await ok(vote(b, 0, 1, false));
await no(vote(c, 1, 1));
await ok(getDocs(query(collection(b, 'groups/g/votes'), where('uid', '==', 'b'))));
await no(getDocs(collection(b, 'groups/g/votes')));

// Chat
const say = (db, uid, text) => {
  const batch = writeBatch(db);
  batch.set(doc(collection(db, 'groups/g/messages')), { uid, name: uid, text, at: serverTimestamp() });
  batch.update(doc(db, 'groups/g/members', uid), { lastMsgAt: serverTimestamp() });
  return batch.commit();
};
await ok(say(b, 'b', 'hello'));
await no(say(b, 'b', 'too fast'));
await sleep(3100);
await no(say(b, 'b', 'x'.repeat(101)));
await ok(say(b, 'b', 'x'.repeat(100)));
await no(setDoc(doc(c, 'groups/g/messages/m'), { uid: 'c', name: 'c', text: 'not a member', at: serverTimestamp() }));
await ok(updateDoc(doc(a, 'groups/g/members/b'), { muted: true }));
await sleep(3100);
await no(say(b, 'b', 'muted'));
await ok(updateDoc(doc(a, 'groups/g/members/b'), { muted: false }));

// Message deletion: staff always, members only past 7 days
const fresh = await getDocs(collection(a, 'groups/g/messages'));
await no(deleteDoc(doc(b, 'groups/g/messages', fresh.docs[0].id)));
await ok(deleteDoc(fresh.docs[0].ref));
await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'groups/g/messages/old'),
  { uid: 'a', name: 'a', text: 'old', at: Timestamp.fromMillis(Date.now() - 8 * 24 * 3600 * 1000) }));
await ok(deleteDoc(doc(b, 'groups/g/messages/old')));

// Mod powers
await ok(updateDoc(doc(a, 'groups/g/members/b'), { role: 'mod' }));
await ok(setDoc(doc(b, 'groups/g/posts/p3'), { ...post, authorId: 'b', authorName: 'b' }));
await no(deleteDoc(doc(b, 'groups/g/posts/p1')));
await ok(deleteDoc(doc(b, 'groups/g/posts/p3')));
await ok(getDoc(doc(b, 'groups/g/secret/invite')));
await ok(setDoc(doc(c, 'groups/g/members/c'), member('c', 'member', { code })));
await ok(updateDoc(doc(b, 'groups/g/members/c'), { muted: true }));
await no(updateDoc(doc(b, 'groups/g/members/a'), { muted: true }));
await no(updateDoc(doc(b, 'groups/g/members/c'), { role: 'mod' }));
await ok(deleteDoc(doc(b, 'groups/g/members/c')));

// Leaving, kicking, deleting the group
await ok(deleteDoc(doc(c, 'groups/pub/members/c')));
await ok(deleteDoc(doc(a, 'groups/g/members/b')));
const end = writeBatch(a);
['groups/g/quizzes/none', 'groups/g/posts/p1', 'groups/g/messages/zzz', 'groups/g/members/a', 'groups/g/secret/invite', `invites/${code}`, 'groups/g']
  .forEach((p) => end.delete(doc(a, p)));
await ok(end.commit());

await env.cleanup();
console.log('rules tests passed');
