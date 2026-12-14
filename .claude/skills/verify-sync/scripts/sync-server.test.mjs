// sync-server.test.mjs - the stand-in Pro sync server through the app's own client (packages/core/src/sync-server.ts)
// and two real sync engines, over real HTTP and WebSocket: each route of docs/sync-protocol.md answers as the document says.
//   node --experimental-strip-types --test .claude/skills/verify-sync/scripts/sync-server.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { SyncOffline, SyncRefused, syncServer } from '../../../../packages/core/src/sync-server.ts';
import { memoryMac } from '../../../../tests/sync-memory.ts';
import { startSyncServer } from './sync-server.mjs';

const EMAIL = 'pro@example.com';

async function started(t, options) {
  const server = await startSyncServer(options);
  t.after(() => server.close());
  const client = syncServer(server.origin, { fetch: (url, init) => fetch(url, init), WebSocket });
  const signIn = async () => {
    await client.requestCode(EMAIL);
    return client.signIn(EMAIL, server.codeFor(EMAIL));
  };
  return { server, client, signIn };
}

const refusal = (status, code) => error => error instanceof SyncRefused && error.status === status && error.code === code;

async function until(what, check, limit = 40000) {
  for (const end = Date.now() + limit; ; await new Promise(resolve => setTimeout(resolve, 50))) {
    if (await check()) return;
    if (Date.now() > end) assert.fail('after ' + limit + ' ms, still not so: ' + what);
  }
}

test('a customer signs in with the code sent, a wrong code counts down, and another email is no customer', async t => {
  const { server, client } = await started(t);
  await assert.rejects(client.requestCode('nobody@example.com'), refusal(404, 'no_customer'));
  await assert.rejects(client.requestCode('not an email'), refusal(400, 'bad_email'));
  await assert.rejects(client.signIn(EMAIL, '123456'), refusal(410, 'code_expired'));
  assert.equal(server.codeFor(EMAIL), null);

  await client.requestCode(EMAIL);
  const code = server.codeFor(EMAIL), wrong = code === '000000' ? '000001' : '000000';
  assert.match(code, /^\d{6}$/);
  await assert.rejects(client.signIn(EMAIL, wrong), error => refusal(401, 'wrong_code')(error) && error.left === 4);
  await assert.rejects(client.signIn(EMAIL, '12'), refusal(400, 'bad_code'));
  const { token, device } = await client.signIn(EMAIL, code);
  assert.match(token, /^pt1\.cus_[0-9a-f]+\.[A-Za-z0-9_-]{43}$/);
  assert.match(device, /^dev_/);
  await assert.rejects(client.signIn(EMAIL, code), refusal(410, 'code_expired'), 'a code worked twice');
  assert.ok(!JSON.stringify(server.dump()).includes(token.split('.')[2]), 'the server kept the token\'s secret');

  await client.requestCode(EMAIL);
  for (let left = 4; left >= 0; left--) await assert.rejects(client.signIn(EMAIL, server.codeFor(EMAIL) === '000000' ? '000001' : '000000'), error => error.left === left);
  await assert.rejects(client.signIn(EMAIL, '000000'), refusal(410, 'code_expired'), 'the fifth wrong code did not drop the code');
});

test('the first sealed account key stored wins', async t => {
  const { client, signIn } = await started(t);
  const a = await signIn(), b = await signIn();
  assert.equal(await client.accountKey(a.token), null);
  assert.equal(await client.storeAccountKey(a.token, 'sealed-by-a'), 'stored');
  assert.equal(await client.storeAccountKey(b.token, 'sealed-by-b'), 'taken');
  assert.equal(await client.accountKey(b.token), 'sealed-by-a');
  await assert.rejects(client.accountKey('pt1.cus_none.secret'), refusal(401, 'bad_token'));
});

test('an upload stores base + 1 or nothing, and a pull gives the newest version of each file in pages that keep an upload whole', async t => {
  const { client, signIn } = await started(t, { pageBytes: 10 });
  const a = await signIn(), b = await signIn();
  assert.deepEqual(await client.upload(a.token, [{ id: 'one', base: 0, box: 'box-one-v1' }, { id: 'two', base: 0, box: 'box-two-v1' }]), { seq: 1 });
  assert.deepEqual(await client.upload(b.token, [{ id: 'one', base: 1, box: 'box-one-v2' }]), { seq: 2 });

  await assert.rejects(client.upload(a.token, [{ id: 'three', base: 0, box: 'box-three' }, { id: 'one', base: 1, box: 'late' }, { id: 'two', base: 0, box: 'late' }]),
    error => refusal(409, 'stale')(error) && assert.deepEqual([...error.files].sort(), ['one', 'two']) === undefined);
  assert.deepEqual(await client.pull(a.token, 2), { seq: 2, files: [], more: false }, 'a stale upload stored one of its files');

  const first = await client.pull(a.token, 0);
  assert.deepEqual(first, { seq: 1, files: [{ id: 'two', version: 1, device: a.device, box: 'box-two-v1' }], more: true });
  assert.deepEqual(await client.pull(a.token, first.seq), { seq: 2, files: [{ id: 'one', version: 2, device: b.device, box: 'box-one-v2' }], more: false });
});

test('an upload over 8 MiB is refused as too large', async t => {
  const { client, signIn } = await started(t, { maxBody: 2000 });
  const { token } = await signIn();
  await assert.rejects(client.upload(token, [{ id: 'big', base: 0, box: 'x'.repeat(4000) }]), refusal(413, 'too_large'));
  assert.deepEqual(await client.pull(token, 0), { seq: 0, files: [], more: false });
});

test('another device hears each upload, and a device signed out hears 4401, is refused everywhere and stays listed', async t => {
  const { client, signIn } = await started(t);
  const a = await signIn(), b = await signIn();
  const heard = [], closed = [], own = [];
  const notices = await client.notices(b.token, seq => heard.push(seq), code => closed.push(code));
  const mine = await client.notices(a.token, seq => own.push(seq), () => {});
  t.after(() => { notices.close(); mine.close(); });
  await client.upload(a.token, [{ id: 'one', base: 0, box: 'box' }]);
  await until('device b heard upload 1', () => heard.length === 1);
  assert.deepEqual(heard, [1]);
  assert.deepEqual(own, [], 'a device heard its own upload');

  await client.nameDevice(a.token, b.device, 'sealed-name');
  await assert.rejects(client.signOutDevice(a.token, 'dev_none'), refusal(404, 'no_device'));
  await client.signOutDevice(a.token, b.device);
  await until('device b heard the sign out', () => closed.length === 1);
  assert.deepEqual(closed, [4401]);
  await assert.rejects(client.pull(b.token, 0), refusal(401, 'signed_out'));
  await assert.rejects(client.notices(b.token, () => {}, () => {}), SyncOffline);
  const listed = await client.devices(a.token);
  assert.deepEqual(listed.map(({ id, name, signedIn, current }) => ({ id, name, signedIn, current })),
    [{ id: a.device, name: null, signedIn: true, current: true }, { id: b.device, name: 'sealed-name', signedIn: false, current: false }]);
});

test('offline the client cannot reach the server, and online it answers again with what it held', async t => {
  const { server, client, signIn } = await started(t);
  const { token } = await signIn();
  const closed = [];
  await client.notices(token, () => {}, code => closed.push(code));
  await client.upload(token, [{ id: 'one', base: 0, box: 'box' }]);
  await server.offline();
  await assert.rejects(client.pull(token, 0), SyncOffline);
  await until('the notice socket closed', () => closed.length === 1);
  assert.notEqual(closed[0], 4401);
  await server.online();
  assert.deepEqual((await client.pull(token, 0)).files.map(file => file.id), ['one']);
});

test('two sync engines keep one folder the same through the server, which holds no path and no task', async t => {
  const { server, client, signIn } = await started(t);
  const joined = { 'mac-a': await signIn(), 'mac-b': await signIn() };
  const through = { client, join: name => joined[name] };
  const files = { 'Inbox.md': '- [ ] Call the plumber\n', 'Work/Acme.md': '- [ ] Send the quote\n' };
  const a = await memoryMac(through, { name: 'mac-a', files }), b = await memoryMac(through, { name: 'mac-b' });
  t.after(async () => { await a.stop(); await b.stop(); });
  await a.start();
  await b.start();
  await until('mac-b has mac-a\'s files', () => JSON.stringify(b.folder.files()) === JSON.stringify(files));

  await b.edit('Inbox.md', '- [ ] Call the plumber\n- [ ] Order tiles\n');
  await until('mac-a has mac-b\'s edit', () => a.folder.text('Inbox.md') === '- [ ] Call the plumber\n- [ ] Order tiles\n');

  const held = JSON.stringify(server.dump());
  for (const plain of ['plumber', 'tiles', 'Inbox', 'Acme', 'quote']) assert.ok(!held.includes(plain), 'the server holds "' + plain + '" in plain text');
  assert.equal(server.dump().accounts[0].files.length, 2);
  assert.deepEqual(a.signOuts.concat(b.signOuts), []);
});
