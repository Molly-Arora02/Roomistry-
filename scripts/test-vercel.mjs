import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import vm from 'node:vm';

// 1. Verify Vercel static build output in public/ and api/_worker.mjs
for (const file of ['index.html', 'app.css', 'app.js', 'rtc.js', 'welcome-roommates.jpg', 'portrait-0.jpg', 'portrait-1.jpg', 'portrait-2.jpg', 'portrait-3.jpg']) {
  assert.ok(fs.existsSync('public/' + file), 'Missing public/' + file);
}
assert.ok(fs.existsSync('api/_worker.mjs'), 'Missing api/_worker.mjs');

// 2. Test Vercel Node (req, res) adapter in api/index.js with rewritten paths, headers, and multi-cookies
const { default: handler } = await import('../api/index.js');

function mockReq({ url, method = 'GET', headers = {}, body = '' }) {
  const stream = Readable.from(body ? [Buffer.from(body)] : []);
  stream.url = url;
  stream.method = method;
  stream.headers = headers;
  return stream;
}

function mockRes() {
  const headers = new Map();
  let payload = Buffer.alloc(0);
  return {
    statusCode: 200,
    setHeader(k, v) { headers.set(k.toLowerCase(), v); },
    getHeader(k) { return headers.get(k.toLowerCase()); },
    end(buf) { payload = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || ''); },
    result() {
      return {
        status: this.statusCode,
        headers,
        json: () => JSON.parse(payload.toString('utf8')),
        text: () => payload.toString('utf8'),
      };
    },
  };
}

// Even without env vars, Vercel adapter MUST NOT fall back to legacy oai-authenticated-user-id header auth.
{
  const req = mockReq({
    url: '/api/index?__roomistry_path=session',
    headers: { host: 'roomistry.vercel.app', 'x-forwarded-proto': 'https', 'oai-authenticated-user-id': 'spoofed' },
  });
  const res = mockRes();
  await handler(req, res);
  const out = res.result();
  assert.equal(out.status, 200);
  const data = out.json();
  assert.equal(data.backend, 'firebase');
  assert.equal(data.authenticated, false);
  assert.equal(data.authConfigured, false);
}

// Verify query parameters are preserved alongside __roomistry_path and HTTPS origin checks pass.
{
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;
  try {
    process.env.ROOMISTRY_BACKEND = 'firebase';
    process.env.FIREBASE_PROJECT_ID = 'roomistry-5b6d3';
    process.env.FIREBASE_WEB_API_KEY = 'fake-web-key';
    process.env.FIREBASE_CLIENT_EMAIL = 'roomistry-backend@roomistry-5b6d3.iam.gserviceaccount.com';
    // Invalid PEM should still keep /api/session ready=false without crashing
    process.env.FIREBASE_PRIVATE_KEY = '';
    const req = mockReq({
      url: '/api/index?__roomistry_path=session&extra=1',
      headers: { host: 'roomistry.vercel.app', 'x-forwarded-proto': 'https' },
    });
    const res = mockRes();
    await handler(req, res);
    assert.equal(res.result().status, 200);
    assert.equal(res.result().json().authConfigured, false);

    // Test POST origin check + multi-cookie response via /api/auth/signout
    process.env.FIREBASE_CLIENT_EMAIL = 'roomistry-backend@roomistry-5b6d3.iam.gserviceaccount.com';
    process.env.FIREBASE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----';
    const signoutReq = mockReq({
      url: '/api/index?__roomistry_path=auth/signout',
      method: 'POST',
      headers: { host: 'roomistry.vercel.app', 'x-forwarded-proto': 'https', origin: 'https://roomistry.vercel.app' },
      body: '{}',
    });
    const signoutRes = mockRes();
    await handler(signoutReq, signoutRes);
    const out = signoutRes.result();
    assert.equal(out.status, 200);
    assert.equal(out.json().ok, true);
    const cookies = out.headers.get('set-cookie');
    assert.ok(Array.isArray(cookies) && cookies.length === 2, 'Expected both auth cookies to be cleared');

    // Cross-origin POST must be rejected with 403
    const evilReq = mockReq({
      url: '/api/index?__roomistry_path=auth/signout',
      method: 'POST',
      headers: { host: 'roomistry.vercel.app', 'x-forwarded-proto': 'https', origin: 'https://evil.example' },
      body: '{}',
    });
    const evilRes = mockRes();
    await handler(evilReq, evilRes);
    assert.equal(evilRes.result().status, 403);
  } finally {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
  }
}

// 3. Verify UI bug fixes: edit-profile wizard step 2 habits + colon-ID action parsing + DOB validation
{
  const storage = new Map();
  const el = () => ({ innerHTML: '', textContent: '', classList: { add() {}, remove() {} }, querySelector() { return null; }, scrollIntoView() {} });
  const app = el(), modalEl = el(), toastEl = el();
  const ctx = vm.createContext({
    console, structuredClone, Date, URLSearchParams, URL, Math, Number, JSON, Set, Map, RegExp, encodeURIComponent, decodeURIComponent,
    FormData: class { constructor(form) { this.data = form; } get(k) { return this.data[k] ?? null; } has(k) { return Object.hasOwn(this.data, k); } },
    document: { querySelector: s => s === '#app' ? app : s === '#modal-root' ? modalEl : s === '#toast' ? toastEl : null, addEventListener() {} },
    window: { scrollTo() {} },
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    setTimeout: () => 1, clearTimeout() {}, crypto: globalThis.crypto,
  });
  const source = fs.readFileSync('ui/index.js', 'utf8').replace(/\ninit\(\);\s*$/, '');
  vm.runInContext(source, ctx);

  // Edit wizard step 2 should render the habit-table, and step 3 should render autobiography
  vm.runInContext("startWizard(false); state.step=2; showWizard();", ctx);
  assert.match(modalEl.innerHTML, /habit-table/);
  assert.doesNotMatch(modalEl.innerHTML, /Living autobiography/);
  vm.runInContext("state.step=3; showWizard();", ctx);
  assert.match(modalEl.innerHTML, /Living autobiography/);
  assert.doesNotMatch(modalEl.innerHTML, /habit-table/);

  // Invalid calendar rollover date should return -1
  assert.equal(vm.runInContext("ageOf('2000-02-31')", ctx), -1);

  // Colon-containing IDs (like fb:<hash>) must work in action()
  vm.runInContext("state.onboarding=null; state.matches=[{id:'fb:abc123',name:'Priya',occupation:'Engineer',area:'Saket',city:'New Delhi',min:12000,max:18000,habits:{},prefs:{},strict:{},bio:'Hi',interests:'Books'}];", ctx);
  const encoded = vm.runInContext("act('match-detail','fb:abc123')", ctx);
  assert.equal(encoded, 'match-detail:fb%3Aabc123');
  await vm.runInContext("action('match-detail:fb%3Aabc123')", ctx);
  assert.match(modalEl.innerHTML, /Priya/);
}

console.log('Vercel adapter and UI regression tests passed.');
