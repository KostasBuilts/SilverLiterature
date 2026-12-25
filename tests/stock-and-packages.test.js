// Run with:  npm test
//
// Drives the real app over HTTP against a throwaway database.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

// Before the app is loaded, which reads these once. Empty SSL settings keep
// the session cookie usable over plain http even if .env turns https on.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-test-'));
Object.assign(process.env, {
  DB_PATH: path.join(dir, 'test.db'),
  SESSION_SECRET: 'test-secret-'.repeat(4),
  SSL_KEY_FILE: '',
  SSL_CERT_FILE: '',
});

const db = require('../src/db');
const auth = require('../src/auth');
const app = require('../src/app');

let server;
let base;
let cookie = '';
let householdId;
let firstIssue;
let secondIssue;

const tokenIn = (html) => html.match(/name="_token" value="([^"]+)"/)[1];

async function send(method, url, fields) {
  const res = await fetch(base + url, {
    method,
    redirect: 'manual',
    headers: { cookie, ...(fields && { 'content-type': 'application/x-www-form-urlencoded' }) },
    body: fields && new URLSearchParams(fields).toString(),
  });
  const set = res.headers.getSetCookie()[0];
  if (set) cookie = set.split(';')[0];
  return res;
}

// Every change needs the form token the page was rendered with.
async function post(url, fields) {
  const token = tokenIn(await (await send('GET', '/')).text());
  return send('POST', url, { ...fields, _token: token });
}

const stockOf = async (id) => (await db.query('SELECT stock FROM publication_issues WHERE id = @id', { id }))[0].stock;
const statusOf = async (id) => (await db.query('SELECT status FROM packages WHERE id = @id', { id }))[0].status;

async function prepare(issueId) {
  const res = await post(`/households/${householdId}/prepare`, { include: String(issueId), [`qty-${issueId}`]: '2' });
  assert.equal(res.status, 302);
  return Number(res.headers.get('location').split('done=')[1]);
}

test.before(async () => {
  db.open();
  await db.query(
    `INSERT INTO users (username, password_hash, full_name, role) VALUES ('admin', @hash, 'Test Admin', 'admin')`,
    { hash: await auth.hashPassword('correct horse battery') }
  );
  [{ id: householdId }] = await db.query(`INSERT INTO households (name) VALUES ('Test House') RETURNING id`);
  const [{ id: publicationId }] = await db.query(
    `INSERT INTO publications (name, language, kind, is_periodical) VALUES ('Bible', 'English', 'Other', 0) RETURNING id`
  );
  await db.query(`INSERT INTO standing_orders (household_id, publication_id, quantity) VALUES (@householdId, @publicationId, 2)`, { householdId, publicationId });

  // Two issues, so there is always a next one to make up after the first is given.
  const issue = (label, sortOrder) => db.query(
    `INSERT INTO publication_issues (publication_id, label, sort_order, stock) VALUES (@publicationId, @label, @sortOrder, 10) RETURNING id`,
    { publicationId, label, sortOrder }
  );
  firstIssue = (await issue('One', 1))[0].id;
  secondIssue = (await issue('Two', 2))[0].id;

  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;

  const page = await send('GET', '/login');
  const res = await send('POST', '/login', { username: 'admin', password: 'correct horse battery', _token: tokenIn(await page.text()) });
  assert.equal(res.status, 302);
});

test.after(async () => {
  server.close();
  await db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('stock: a count someone else changed meanwhile is not overwritten', async () => {
  // The page showed 10; a package then took 2.
  await db.query('UPDATE publication_issues SET stock = 8 WHERE id = @id', { id: firstIssue });

  const res = await post('/stock', { [`stock-${firstIssue}`]: '12', [`was-${firstIssue}`]: '10' });

  assert.equal(res.status, 409);
  assert.equal(await stockOf(firstIssue), 8);
});

test('stock: a count that is still what the page showed is saved and logged', async () => {
  const res = await post('/stock', { [`stock-${firstIssue}`]: '12', [`was-${firstIssue}`]: '8' });

  assert.equal(res.status, 302);
  assert.equal(await stockOf(firstIssue), 12);
  const [entry] = await db.query(`SELECT summary FROM activity_log WHERE action = 'stock.changed'`);
  assert.match(entry.summary, /8 → 12$/);
});

test('stock: an emptied box is refused, not saved as zero', async () => {
  const res = await post('/stock', { [`stock-${firstIssue}`]: '', [`was-${firstIssue}`]: '12' });

  assert.equal(res.status, 400);
  assert.equal(await stockOf(firstIssue), 12);
});

test('packages: a failed delivery can still be delivered', async () => {
  const id = await prepare(firstIssue);
  assert.equal((await post(`/packages/${id}/failed`, { reason: 'Nobody home' })).status, 302);
  assert.equal(await statusOf(id), 'failed');

  assert.equal((await post(`/packages/${id}/delivered`, {})).status, 302);
  assert.equal(await statusOf(id), 'delivered');
  assert.equal((await post(`/packages/${id}/cancelled`, {})).status, 409); // already closed
});

test('packages: cancelling a failed delivery puts the copies back once', async () => {
  // The first issue is now given; make the second one up.
  const before = await stockOf(secondIssue);

  const id = await prepare(secondIssue);
  assert.equal(await stockOf(secondIssue), before - 2);
  await post(`/packages/${id}/failed`, { reason: 'Nobody home' });

  assert.equal((await post(`/packages/${id}/cancelled`, {})).status, 302);
  assert.equal(await stockOf(secondIssue), before);

  assert.equal((await post(`/packages/${id}/cancelled`, {})).status, 409);
  assert.equal(await stockOf(secondIssue), before);
});

test('packages: a failed package stays on the deliver page until it is dealt with', async () => {
  const id = await prepare(secondIssue);
  await post(`/packages/${id}/failed`, { reason: 'Nobody home' });

  const page = await (await send('GET', '/deliver')).text();
  assert.match(page, new RegExp(`href="/packages/${id}"`));
  assert.match(page, /Not delivered/);
  await post(`/packages/${id}/cancelled`, {});
});

test('pack: the page offers exactly what is due, and refuses an issue out of turn', async () => {
  const page = await (await send('GET', '/')).text();
  assert.match(page, new RegExp(`name="include" value="${secondIssue}"`));
  assert.doesNotMatch(page, new RegExp(`name="include" value="${firstIssue}"`)); // already given

  const [{ id: third }] = await db.query(
    `INSERT INTO publication_issues (publication_id, label, sort_order, stock)
     SELECT publication_id, 'Three', 3, 10 FROM publication_issues WHERE id = @secondIssue RETURNING id`,
    { secondIssue }
  );
  const res = await post(`/households/${householdId}/prepare`, { include: String(third), [`qty-${third}`]: '1' });
  assert.equal(res.status, 409);
  assert.equal(await stockOf(third), 10);
});

test('packages: a mistaken Delivered can be undone, even with a newer package waiting', async () => {
  const id = await prepare(secondIssue);
  await post(`/packages/${id}/delivered`, {});
  assert.equal((await post(`/packages/${id}/reopen`, {})).status, 302);
  assert.equal(await statusOf(id), 'prepared');

  await post(`/packages/${id}/delivered`, {});
  const [{ id: third }] = await db.query(`SELECT id FROM publication_issues WHERE label = 'Three'`);
  const newer = await prepare(third);
  assert.equal((await post(`/packages/${id}/reopen`, {})).status, 302);
  assert.equal((await post(`/packages/${id}/reopen`, {})).status, 409); // already undone
  await post(`/packages/${newer}/cancelled`, {});
});

test('stock: removing a past month moves households on, and adding it again brings it back', async () => {
  const [{ id: magazine }] = await db.query(
    `INSERT INTO publications (name, language, kind, is_periodical) VALUES ('Awake', 'English', 'Awake', 1) RETURNING id`
  );
  await db.query('INSERT INTO standing_orders (household_id, publication_id) VALUES (@householdId, @magazine)', { householdId, magazine });
  const add = (month, stock) => post(`/publications/${magazine}/issues`, { month: String(month), year: '2026', stock: String(stock) });
  await add(8, 5);
  await add(9, 6);
  const due = require('../src/due');
  const next = async () => (await due.forHousehold(householdId)).find((d) => d.publication === 'Awake');
  const august = (await next()).issueId;
  assert.equal((await next()).issueLabel, 'August 2026');

  assert.match(await (await send('GET', `/issues/${august}/remove`)).text(), /1 household has not had it/);
  assert.equal((await post(`/issues/${august}/remove`, {})).status, 302);
  assert.equal((await next()).issueLabel, 'September 2026');
  assert.doesNotMatch(await (await send('GET', '/stock')).text(), new RegExp(`id="s${august}"`));

  assert.equal((await add(9, 99)).status, 400); // still there, so refused and left alone
  assert.equal((await next()).stock, 6);
  assert.equal((await add(8, 3)).status, 302);
  assert.deepEqual([(await next()).issueId, (await next()).stock], [august, 3]);
});

test('stock: a book has no month to remove, so its only issue cannot be hidden', async () => {
  assert.equal((await post(`/issues/${firstIssue}/remove`, {})).status, 404);
});

test('sign-in: returns to the page asked for, never to an icon the browser fetched', async () => {
  const mine = cookie;
  cookie = '';
  const ask = async (url, accept) => {
    const res = await fetch(base + url, { redirect: 'manual', headers: { cookie, accept } });
    const set = res.headers.getSetCookie()[0];
    if (set) cookie = set.split(';')[0];
  };
  await ask('/stock', 'text/html');
  await ask('/favicon.ico', 'image/*');
  const page = await send('GET', '/login');
  const res = await send('POST', '/login', { username: 'admin', password: 'correct horse battery', _token: tokenIn(await page.text()) });
  cookie = mine;
  assert.equal(res.headers.get('location'), '/stock');
});
