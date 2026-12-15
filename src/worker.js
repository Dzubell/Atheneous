import { validateQuiz, validateImport } from '../public/quiz.js';

const MAX_BODY = 5_000_000;
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const encode = (v) => new TextEncoder().encode(v);
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let jwks = { issuer: '', keys: [], at: 0 };
async function clerkKey(issuer, kid) {
  const stale = jwks.issuer !== issuer || Date.now() - jwks.at > 3_600_000;
  // Refetch for an unknown kid (key rotation), at most once a minute.
  if (stale || (!jwks.keys.some((k) => k.kid === kid) && Date.now() - jwks.at > 60_000)) {
    const res = await fetch(`${issuer}/.well-known/jwks.json`);
    if (!res.ok) throw new HttpError(503, 'Không kiểm tra được đăng nhập');
    jwks = { issuer, keys: (await res.json()).keys, at: Date.now() };
  }
  return jwks.keys.find((k) => k.kid === kid);
}

export async function requireAdmin(request, env) {
  const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  let header, claims, ok = false;
  try {
    const [h, p, sig] = token.split('.');
    header = JSON.parse(new TextDecoder().decode(unb64url(h)));
    claims = JSON.parse(new TextDecoder().decode(unb64url(p)));
    const jwk = header.alg === 'RS256' && (await clerkKey(env.CLERK_ISSUER, header.kid));
    if (jwk) {
      const key = await crypto.subtle.importKey('jwk', jwk, RSA, false, ['verify']);
      ok = await crypto.subtle.verify(RSA, key, unb64url(sig), encode(`${h}.${p}`));
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
  }
  const now = Date.now() / 1000;
  if (!ok || claims.iss !== env.CLERK_ISSUER || !(claims.exp > now - 5) || claims.nbf > now + 5 ||
      (claims.azp && !env.ALLOWED_ORIGINS.split(',').includes(claims.azp)))
    throw new HttpError(401, 'Chưa đăng nhập hoặc phiên đã hết hạn');
  if (claims.metadata?.role !== 'admin') throw new HttpError(403, 'Tài khoản không có quyền quản trị');
}

let google = { email: '', token: '', exp: 0 };
async function googleToken(env) {
  const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const now = Math.floor(Date.now() / 1000);
  if (google.email === account.client_email && google.exp > now + 60) return google.token;
  const part = (o) => b64url(encode(JSON.stringify(o)));
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: account.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })}`;
  const der = Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, RSA, false, ['sign']);
  const assertion = `${unsigned}.${b64url(await crypto.subtle.sign(RSA, key, encode(unsigned)))}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!res.ok) throw new Error(`Google auth ${res.status}`);
  const data = await res.json();
  google = { email: account.client_email, token: data.access_token, exp: now + data.expires_in };
  return google.token;
}

const docsPath = (env) => `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;

async function firestore(env, suffix, body) {
  const res = await fetch(`https://firestore.googleapis.com/v1/${docsPath(env)}${suffix}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${await googleToken(env)}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (res.status === 404 && !body) return null;
  const data = await res.json();
  if (!res.ok) {
    if (['FAILED_PRECONDITION', 'ABORTED', 'ALREADY_EXISTS', 'NOT_FOUND'].includes(data.error?.status))
      throw new HttpError(409, 'Dữ liệu vừa được người khác thay đổi. Hãy tải lại trang.');
    throw new Error(`Firestore ${res.status} ${data.error?.message}`);
  }
  return data;
}

const write = (env, path, fields, currentDocument) => ({
  update: {
    name: `${docsPath(env)}/${path}`,
    fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])),
  },
  currentDocument,
});

const withIds = (quiz) => ({ ...quiz, questions: quiz.questions.map((q) => ({ ...q, id: q.id ?? crypto.randomUUID() })) });

async function listQuizzes(env) {
  const quizzes = [];
  let page = '';
  // shortcut: downloads every quiz in full, add a summary index past a few hundred quizzes.
  do {
    const data = await firestore(env, `/quizzes?pageSize=100${page}`);
    for (const d of data?.documents ?? [])
      quizzes.push({ id: d.name.split('/').pop(), status: d.fields.status.stringValue, updateTime: d.updateTime, quiz: JSON.parse(d.fields.data.stringValue) });
    page = data?.nextPageToken ? `&pageToken=${encodeURIComponent(data.nextPageToken)}` : '';
  } while (page);
  return quizzes;
}

// change = { status?, quiz? } updates the quiz; change = null deletes it.
async function save(env, id, updateTime, change) {
  const doc = await firestore(env, `/quizzes/${id}`);
  if (!doc) throw new HttpError(404, 'Không tìm thấy bài');
  if (doc.updateTime !== updateTime) throw new HttpError(409, 'Bài vừa được người khác thay đổi. Hãy tải lại trang.');
  const oldStatus = doc.fields.status.stringValue;
  const status = change?.status ?? oldStatus;
  const quiz = change?.quiz ?? JSON.parse(doc.fields.data.stringValue);
  const writes = [change
    ? write(env, `quizzes/${id}`, { status, data: JSON.stringify(withIds(quiz)) }, { updateTime })
    : { delete: `${docsPath(env)}/quizzes/${id}`, currentDocument: { updateTime } }];

  const visible = change && status === 'published';
  if (visible || oldStatus === 'published') {
    const catalog = await firestore(env, '/catalog/published');
    const entries = JSON.parse(catalog?.fields.data.stringValue ?? '[]').filter((e) => e.id !== id);
    if (visible) entries.push({ id, title: quiz.title, subject: quiz.subject, topic: quiz.topic, count: quiz.questions.length });
    const data = JSON.stringify(entries);
    if (encode(data).length > 1_000_000) throw new HttpError(413, 'Danh mục đã đầy');
    writes.push(write(env, 'catalog/published', { data }, catalog ? { updateTime: catalog.updateTime } : { exists: false }));
  }
  await firestore(env, ':commit', { writes });
}

async function readBody(request) {
  const tooBig = new HttpError(413, 'Dữ liệu quá lớn (tối đa 5 MB)');
  if (Number(request.headers.get('Content-Length')) > MAX_BODY) throw tooBig;
  const text = await request.text();
  if (encode(text).length > MAX_BODY) throw tooBig;
  try {
    const body = JSON.parse(text);
    if (body && typeof body === 'object') return body;
  } catch {}
  throw new HttpError(400, 'JSON không hợp lệ');
}

const invalid = (errors) => Response.json({ errors }, { status: 400 });

async function handle(request, env) {
  await requireAdmin(request, env);
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/api\/quizzes(?:\/([\w-]{1,64}))?$/);
  if (!match) throw new HttpError(404, 'Không tìm thấy');
  const id = match[1];

  if (!id && request.method === 'GET') return Response.json({ quizzes: await listQuizzes(env) });
  if (!id && request.method === 'POST') {
    const { quizzes, errors } = validateImport(await readBody(request));
    if (errors.length) return invalid(errors);
    // One commit: the whole file is saved or nothing is.
    const writes = quizzes.map((quiz) =>
      write(env, `quizzes/${crypto.randomUUID()}`, { status: 'draft', data: JSON.stringify(withIds(quiz)) }, { exists: false }));
    await firestore(env, ':commit', { writes });
    return Response.json({ created: writes.length }, { status: 201 });
  }
  if (id && request.method === 'PUT') {
    const body = await readBody(request);
    const change = {};
    if (body.status !== undefined) {
      if (!['draft', 'published'].includes(body.status)) throw new HttpError(400, 'Trạng thái không hợp lệ');
      change.status = body.status;
    }
    if (body.quiz !== undefined) {
      const { quiz, errors } = validateQuiz(body.quiz);
      if (errors.length) return invalid(errors);
      change.quiz = quiz;
    }
    await save(env, id, body.updateTime, change);
    return Response.json({});
  }
  if (id && request.method === 'DELETE') {
    await save(env, id, url.searchParams.get('updateTime'), null);
    return Response.json({});
  }
  throw new HttpError(405, 'Không hỗ trợ');
}

export default {
  async fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await handle(request, env);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      return Response.json({ error: e instanceof HttpError ? e.message : 'Lỗi máy chủ' }, { status: e.status ?? 500 });
    }
  },
};
