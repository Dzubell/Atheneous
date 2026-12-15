import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateImport, validateQuiz, score, fold } from './public/quiz.js';
import worker from './src/worker.js';

const sample = JSON.parse(readFileSync(new URL('./sample-import.json', import.meta.url)));
assert.deepEqual(validateImport(sample).errors, []);
const broken = structuredClone(sample);
broken.quizzes[0].questions[0].answer = 9;
assert.match(validateImport(broken).errors[0], /^quizzes\[0\]\.questions\[0\]\.answer/);
assert.ok(validateQuiz(null).errors.length);

const tf = validateImport(sample).quizzes[0].questions[1];
const right = tf.statements.map((s) => s.answer);
const wrong = (n) => right.map((v, i) => (i < n ? !v : v));
assert.deepEqual([4, 3, 2, 1, 0].map((n) => score(tf, wrong(n), 'tiered')), [0, 0.1, 0.25, 0.5, 1]);
assert.deepEqual([4, 3, 2, 1, 0].map((n) => score(tf, wrong(n), 'per_statement')), [0, 0.25, 0.5, 0.75, 1]);
assert.equal(fold('Đại Số'), 'dai so');

// Fake Clerk, Google and Firestore.
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
const clerk = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);
const google = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);
const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', google.privateKey)).toString('base64');
const jwk = { ...(await crypto.subtle.exportKey('jwk', clerk.publicKey)), kid: 'k1' };
const env = {
  FIREBASE_PROJECT_ID: 'p', CLERK_ISSUER: 'https://clerk.test', ALLOWED_ORIGINS: 'https://site.test',
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'a@b', private_key: `-----BEGIN PRIVATE KEY-----\n${pkcs8}\n-----END PRIVATE KEY-----\n` }),
};
const db = new Map();
let clock = 0;
globalThis.fetch = async (url, init = {}) => {
  if (url.endsWith('jwks.json')) return Response.json({ keys: [jwk] });
  if (url.includes('oauth2')) return Response.json({ access_token: 't', expires_in: 3600 });
  const path = new URL(url).pathname.split('/documents')[1];
  if (path === ':commit') {
    const { writes } = JSON.parse(init.body);
    const key = (w) => (w.update?.name ?? w.delete).split('/documents/')[1];
    for (const w of writes) {
      const old = db.get(key(w));
      const c = w.currentDocument;
      if (c.exists === false ? old : old?.updateTime !== c.updateTime)
        return Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 400 });
    }
    for (const w of writes)
      if (w.delete) db.delete(key(w));
      else db.set(key(w), { ...w.update, updateTime: `t${++clock}` });
    return Response.json({});
  }
  const name = path.slice(1);
  if (name === 'quizzes') return Response.json({ documents: [...db].filter(([k]) => k.startsWith('quizzes/')).map(([, v]) => v) });
  return db.has(name) ? Response.json(db.get(name)) : Response.json({}, { status: 404 });
};

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function token(extra = {}, header = { alg: 'RS256', kid: 'k1' }) {
  const body = `${b64(header)}.${b64({ iss: env.CLERK_ISSUER, exp: Date.now() / 1000 + 60, azp: 'https://site.test', metadata: { role: 'admin' }, ...extra })}`;
  return `${body}.${Buffer.from(await crypto.subtle.sign(RSA, clerk.privateKey, Buffer.from(body))).toString('base64url')}`;
}
async function call(method, path, body, jwt) {
  const headers = jwt === null ? {} : { Authorization: `Bearer ${jwt ?? (await token())}` };
  const res = await worker.fetch(new Request(`https://site.test/api/${path}`, { method, headers, body: body && JSON.stringify(body) }), env);
  return { status: res.status, ...(await res.json()) };
}

assert.equal((await call('GET', 'quizzes', null, null)).status, 401);
assert.equal((await call('GET', 'quizzes', null, await token({ exp: 1 }))).status, 401);
assert.equal((await call('GET', 'quizzes', null, await token({ iss: 'https://evil.test' }))).status, 401);
assert.equal((await call('GET', 'quizzes', null, await token({ azp: 'https://evil.test' }))).status, 401);
assert.equal((await call('GET', 'quizzes', null, await token({}, { alg: 'none', kid: 'k1' }))).status, 401);
assert.equal((await call('GET', 'quizzes', null, (await token()).slice(0, -8) + 'AAAAAAAA')).status, 401);
assert.equal((await call('GET', 'quizzes', null, await token({ metadata: {} }))).status, 403);

assert.equal((await call('POST', 'quizzes', broken)).status, 400);
assert.equal(db.size, 0);
assert.equal((await call('POST', 'quizzes', sample)).status, 201);
const catalog = () => JSON.parse(db.get('catalog/published')?.fields.data.stringValue ?? '[]');
const first = async () => (await call('GET', 'quizzes')).quizzes[0];
let row = await first();
assert.equal(row.status, 'draft');
assert.equal(catalog().length, 0);
assert.ok(row.quiz.questions[0].id);

assert.equal((await call('PUT', `quizzes/${row.id}`, { updateTime: row.updateTime, status: 'published' })).status, 200);
assert.equal(catalog().length, 1);
assert.equal((await call('PUT', `quizzes/${row.id}`, { updateTime: row.updateTime, status: 'draft' })).status, 409);

const published = await first();
await call('PUT', `quizzes/${row.id}`, { updateTime: published.updateTime, quiz: { ...published.quiz, title: 'Mới' } });
row = await first();
assert.equal(row.status, 'published');
assert.equal(catalog()[0].title, 'Mới');
assert.equal(row.quiz.questions[0].id, published.quiz.questions[0].id);

assert.equal((await call('DELETE', `quizzes/${row.id}?updateTime=${row.updateTime}`)).status, 200);
assert.equal(catalog().length, 0);
assert.equal(db.has(`quizzes/${row.id}`), false);
console.log('all tests passed');
