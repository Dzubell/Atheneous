// Needs Java. Run:
//   npm i --no-save firebase @firebase/rules-unit-testing
//   npx firebase-tools emulators:exec --only firestore --project demo-x "node rules.test.mjs"
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds as ok, assertFails as no } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';

const env = await initializeTestEnvironment({ projectId: 'demo-x', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
await env.clearFirestore();
const [a, b, c] = ['a', 'b', 'c'].map((u) => env.authenticatedContext(u).firestore());
const code = '0123456789';
const member = (uid, role) => ({ uid, name: uid, role, code });

await ok(setDoc(doc(a, 'quizzes/q'), { ownerId: 'a', data: '{}', rev: 1 }));
await no(getDoc(doc(b, 'quizzes/q')));

const batch = writeBatch(a);
batch.set(doc(a, 'groups/g'), { name: 'G', ownerId: 'a', code });
batch.set(doc(a, 'invites', code), { groupId: 'g' });
batch.set(doc(a, 'groups/g/members/a'), member('a', 'owner'));
await ok(batch.commit());

await no(getDoc(doc(b, 'groups/g')));
await no(setDoc(doc(b, 'groups/g/members/b'), member('b', 'mod')));
await no(setDoc(doc(b, 'groups/g/members/b'), { ...member('b', 'member'), code: 'ffffffffff' }));
await ok(setDoc(doc(b, 'groups/g/members/b'), member('b', 'member')));
await ok(setDoc(doc(c, 'groups/g/members/c'), member('c', 'member')));
await no(setDoc(doc(b, 'groups/g/quizzes/x'), { postedBy: 'b', data: '{}' }));
await no(updateDoc(doc(b, 'groups/g/members/b'), { role: 'mod' }));
await ok(setDoc(doc(a, 'groups/g/quizzes/x'), { postedBy: 'a', data: '{}' }));
await ok(getDoc(doc(b, 'groups/g/quizzes/x')));
await ok(updateDoc(doc(a, 'groups/g/members/b'), { role: 'mod' }));
await ok(setDoc(doc(b, 'groups/g/quizzes/y'), { postedBy: 'b', data: '{}' }));
await no(deleteDoc(doc(b, 'groups/g/quizzes/x')));
await no(deleteDoc(doc(b, 'groups/g/members/a')));
await ok(deleteDoc(doc(b, 'groups/g/members/c')));
await no(getDoc(doc(c, 'groups/g/quizzes/x')));

const end = writeBatch(a);
['groups/g/quizzes/x', 'groups/g/quizzes/y', 'groups/g/members/a', 'groups/g/members/b', `invites/${code}`, 'groups/g']
  .forEach((p) => end.delete(doc(a, p)));
await ok(end.commit());

await env.cleanup();
console.log('rules tests passed');
