#!/usr/bin/env node
// sync-server.mjs - a stand-in for the Pro sync server: every route of docs/sync-protocol.md over real HTTP and
// WebSocket on 127.0.0.1, kept in memory. It stores what a device sends and nothing else, so what it holds is sealed.
// It checks no subscription and sends no email: an email named as a customer gets a sign-in code, which `codeFor` reads.
//   import { startSyncServer } from './sync-server.mjs'      for a test
//   node sync-server.mjs __daemon <launch.json>              started by control-sync.mjs, which is the command to use
// It leaves out the hourly limits on codes, and keeps only the newest version of each file.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const MIB = 1024 * 1024;
const CODE_LIFE_MS = 10 * 60 * 1000,
  CODE_TRIES = 5;
const SIGNED_OUT = 'This device was signed out of Pro sync. Sign in again.';
const SIGNED_OUT_CLOSE = 4401;
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
};
const WEBSOCKET_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const customerOf = (email) => 'cus_' + sha256(email).slice(0, 14);

class Refused extends Error {
  constructor(status, code, message, more = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.more = more;
  }
}

function frame(opcode, payload) {
  const head =
    payload.length < 126
      ? Buffer.from([0x80 | opcode, payload.length])
      : Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 0xff]);
  return Buffer.concat([head, payload]);
}
const closeFrame = (code) => frame(0x8, Buffer.from([code >> 8, code & 0xff]));

function readFrames(socket) {
  let held = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    held = Buffer.concat([held, chunk]);
    for (;;) {
      if (held.length < 2) return;
      const opcode = held[0] & 0x0f,
        masked = (held[1] & 0x80) !== 0;
      let length = held[1] & 0x7f,
        at = 2;
      if (length === 126) {
        if (held.length < 4) return;
        length = held.readUInt16BE(2);
        at = 4;
      } else if (length === 127) {
        if (held.length < 10) return;
        length = Number(held.readBigUInt64BE(2));
        at = 10;
      }
      const end = at + (masked ? 4 : 0) + length;
      if (held.length < end) return;
      const payload = Buffer.from(held.subarray(end - length, end));
      if (masked) for (let i = 0; i < length; i++) payload[i] ^= held[at + (i % 4)];
      held = held.subarray(end);
      if (opcode === 0x9) socket.write(frame(0xa, payload));
      if (opcode === 0x8) {
        socket.end(frame(0x8, payload.subarray(0, 2)));
        return;
      }
    }
  });
}

/** Starts the server. `customers` are the emails that have a subscription; a page of a pull holds at most `pageBytes` of boxes. */
export async function startSyncServer({
  customers = ['pro@example.com'],
  pageBytes = 8 * MIB,
  maxBody = 8 * MIB,
  port = 0,
  say = () => {},
} = {}) {
  const accounts = new Map(),
    codes = new Map(),
    connections = new Set();
  const paying = new Set(customers.map((email) => email.toLowerCase()));

  const accountOf = (email) => {
    const id = customerOf(email);
    if (!accounts.has(id))
      accounts.set(id, { email, sealed: null, seq: 0, files: new Map(), devices: new Map(), sockets: new Map() });
    return accounts.get(id);
  };
  const deviceOf = (token) => {
    const [version, customer, secret, ...rest] = String(token ?? '').split('.');
    const account = version === 'pt1' && rest.length === 0 ? accounts.get(customer) : undefined;
    const found = account && [...account.devices].find(([, device]) => device.secretSha256 === sha256(secret ?? ''));
    if (!found) throw new Refused(401, 'bad_token', 'This token is not a device of any account.');
    if (!found[1].signedIn) throw new Refused(401, 'signed_out', SIGNED_OUT);
    found[1].lastSeen = Date.now();
    return { account, id: found[0] };
  };
  const tell = (account, device, message, thenClose) => {
    for (const socket of account.sockets.get(device) ?? []) {
      socket.write(frame(0x1, Buffer.from(JSON.stringify(message))));
      if (thenClose) socket.end(closeFrame(thenClose));
    }
  };

  const routes = {
    'POST /v1/sign-in-code': ({ body }) => {
      const email = String(body.email ?? '')
        .trim()
        .toLowerCase();
      if (!email.includes('@')) throw new Refused(400, 'bad_email', 'This is not an email address.');
      if (!paying.has(email)) throw new Refused(404, 'no_customer', 'No Plaintask Pro subscription uses this email.');
      const code = String(randomInt(0, 1000000)).padStart(6, '0');
      codes.set(email, { code, made: Date.now(), left: CODE_TRIES });
      say('sign-in code for ' + email + ': ' + code);
      return [202, {}];
    },
    'POST /v1/sign-in': ({ body }) => {
      const email = String(body.email ?? '')
          .trim()
          .toLowerCase(),
        code = String(body.code ?? '');
      if (!/^\d{6}$/.test(code)) throw new Refused(400, 'bad_code', 'A sign-in code has 6 digits.');
      const waiting = codes.get(email);
      if (!waiting || Date.now() - waiting.made > CODE_LIFE_MS) {
        codes.delete(email);
        throw new Refused(410, 'code_expired', 'This code has expired. Ask for a new code.');
      }
      if (waiting.code !== code) {
        waiting.left -= 1;
        if (waiting.left === 0) codes.delete(email);
        throw new Refused(401, 'wrong_code', 'This code is wrong.', { left: waiting.left });
      }
      codes.delete(email);
      const account = accountOf(email),
        device = 'dev_' + randomBytes(4).toString('hex'),
        secret = randomBytes(32).toString('base64url');
      account.devices.set(device, { secretSha256: sha256(secret), name: null, signedIn: true, lastSeen: Date.now() });
      say('device ' + device + ' signed in to ' + email);
      return [200, { token: 'pt1.' + customerOf(email) + '.' + secret, device }];
    },
    'GET /v1/account-key': ({ account }) => {
      if (account.sealed === null) throw new Refused(404, 'none', 'No device has stored an account key.');
      return [200, { sealed: account.sealed }];
    },
    'PUT /v1/account-key': ({ account, body }) => {
      if (account.sealed !== null) throw new Refused(409, 'taken', 'A sealed account key is already stored.');
      if (typeof body.sealed !== 'string' || !body.sealed) throw new Refused(400, 'bad_request', 'sealed is a box.');
      account.sealed = body.sealed;
      return [201, {}];
    },
    'GET /v1/uploads': ({ account, query }) => {
      const after = Number(query.get('after') ?? 0);
      if (!Number.isInteger(after) || after < 0) throw new Refused(400, 'bad_request', 'after is a sequence number.');
      const newer = [...account.files].filter(([, file]) => file.seq > after).sort(([, a], [, b]) => a.seq - b.seq);
      const page = [];
      let bytes = 0,
        more = false;
      for (const seq of new Set(newer.map(([, file]) => file.seq))) {
        const upload = newer.filter(([, file]) => file.seq === seq),
          size = upload.reduce((sum, [, file]) => sum + file.box.length, 0);
        if (page.length > 0 && bytes + size > pageBytes) {
          more = true;
          break;
        }
        page.push(...upload);
        bytes += size;
      }
      return [
        200,
        {
          seq: more ? page.at(-1)[1].seq : account.seq,
          files: page.map(([id, file]) => ({ id, version: file.version, device: file.device, box: file.box })),
          more,
        },
      ];
    },
    'POST /v1/uploads': ({ account, id: device, body }) => {
      const files = body.files;
      const sound =
        Array.isArray(files) &&
        files.length > 0 &&
        files.every(
          (file) =>
            typeof file?.id === 'string' &&
            Number.isInteger(file.base) &&
            file.base >= 0 &&
            typeof file.box === 'string',
        );
      if (!sound) throw new Refused(400, 'bad_request', 'files is a list of { id, base, box }.');
      const stale = files
        .filter((file) => (account.files.get(file.id)?.version ?? 0) !== file.base)
        .map((file) => file.id);
      if (stale.length > 0)
        throw new Refused(409, 'stale', 'A file changed on the server since this Mac read it.', { files: stale });
      account.seq += 1;
      for (const file of files)
        account.files.set(file.id, { version: file.base + 1, device, box: file.box, seq: account.seq });
      for (const other of account.devices.keys()) if (other !== device) tell(account, other, { seq: account.seq });
      return [200, { seq: account.seq }];
    },
    'GET /v1/devices': ({ account, id: self }) => [
      200,
      {
        devices: [...account.devices].map(([id, device]) => ({
          id,
          name: device.name,
          signedIn: device.signedIn,
          lastSeen: device.lastSeen,
          current: id === self,
        })),
      },
    ],
  };
  const deviceRoute = ({ method, account, body }, id, rest) => {
    const device = account.devices.get(id);
    if (!device) throw new Refused(404, 'no_device', 'No such Mac.');
    if (method === 'PUT' && rest === '/name') {
      if (typeof body.name !== 'string' || !body.name) throw new Refused(400, 'bad_request', 'name is a box.');
      device.name = body.name;
      return [204, null];
    }
    if (method === 'DELETE' && rest === '') {
      device.signedIn = false;
      tell(account, id, { error: 'signed_out', message: SIGNED_OUT }, SIGNED_OUT_CLOSE);
      say('device ' + id + ' was signed out');
      return [204, null];
    }
    throw new Refused(404, 'not_found', 'No such route.');
  };

  const read = (req) =>
    new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size <= maxBody) chunks.push(chunk);
      });
      req.on('end', () => {
        if (size > maxBody) reject(new Refused(413, 'too_large', 'An upload is at most 8 MiB.'));
        else resolve(Buffer.concat(chunks).toString('utf8'));
      });
      req.on('error', reject);
    });
  const answer = async (req) => {
    const url = new URL(req.url, 'http://x'),
      key = req.method + ' ' + url.pathname;
    const text = await read(req);
    let body = {};
    if (text)
      try {
        body = JSON.parse(text);
      } catch {
        throw new Refused(400, 'bad_request', 'The body is not JSON.');
      }
    if (typeof body !== 'object' || body === null)
      throw new Refused(400, 'bad_request', 'The body is not a JSON object.');
    const open = key === 'POST /v1/sign-in-code' || key === 'POST /v1/sign-in';
    const asked = {
      method: req.method,
      query: url.searchParams,
      body,
      ...(open ? {} : deviceOf((req.headers.authorization ?? '').replace(/^Bearer /, ''))),
    };
    if (routes[key]) return { who: asked.id, out: routes[key](asked) };
    const named = url.pathname.match(/^\/v1\/devices\/([^/]+)(\/name)?$/);
    if (named) return { who: asked.id, out: deviceRoute(asked, decodeURIComponent(named[1]), named[2] ?? '') };
    throw new Refused(404, 'not_found', 'No such route.');
  };

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS).end();
      return;
    }
    let status, body, who;
    try {
      const { who: device, out } = await answer(req);
      [status, body] = out;
      who = device;
    } catch (error) {
      if (!(error instanceof Refused)) {
        status = 500;
        body = { error: 'server_error', message: String(error?.message ?? error) };
      } else {
        status = error.status;
        body = { error: error.code, message: error.message, ...error.more };
      }
    }
    say(req.method + ' ' + req.url + (who ? ' ' + who : '') + ' -> ' + status + (body?.error ? ' ' + body.error : ''));
    if (body === null) res.writeHead(status, CORS).end();
    else res.writeHead(status, { ...CORS, 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  server.on('connection', (socket) => {
    connections.add(socket);
    socket.on('close', () => connections.delete(socket));
  });
  server.on('upgrade', (req, socket) => {
    const token = String(req.headers['sec-websocket-protocol'] ?? '')
      .split(',')[0]
      .trim();
    let asked;
    try {
      if (new URL(req.url, 'http://x').pathname !== '/v1/upload-notices' || !req.headers['sec-websocket-key'])
        throw new Refused(404, 'not_found', 'No such route.');
      asked = deviceOf(token);
    } catch (error) {
      say('WebSocket ' + req.url + ' -> ' + (error.status ?? 500) + ' ' + (error.code ?? 'server_error'));
      socket.end(
        'HTTP/1.1 ' + (error.status === 404 ? '404 Not Found' : '401 Unauthorized') + '\r\nconnection: close\r\n\r\n',
      );
      return;
    }
    const accept = createHash('sha1')
      .update(req.headers['sec-websocket-key'] + WEBSOCKET_GUID)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ' +
        accept +
        '\r\nsec-websocket-protocol: ' +
        token +
        '\r\n\r\n',
    );
    const { account, id } = asked;
    if (!account.sockets.has(id)) account.sockets.set(id, new Set());
    account.sockets.get(id).add(socket);
    socket.on('close', () => account.sockets.get(id).delete(socket));
    socket.on('error', () => {});
    readFrames(socket);
    say('WebSocket /v1/upload-notices ' + id + ' -> 101');
  });

  const listen = (at) =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(at, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
  await listen(port);
  const bound = server.address().port;
  let reachable = true;

  return {
    origin: 'http://127.0.0.1:' + bound,
    port: bound,
    codeFor: (email) => codes.get(email.trim().toLowerCase())?.code ?? null,
    dump: () => ({
      accounts: [...accounts].map(([customer, account]) => ({
        customer,
        email: account.email,
        seq: account.seq,
        sealedAccountKey: account.sealed,
        devices: [...account.devices].map(([id, device]) => ({
          id,
          ...device,
          sockets: account.sockets.get(id)?.size ?? 0,
        })),
        files: [...account.files].map(([id, file]) => ({ id, ...file })),
      })),
      waitingCodes: codes.size,
      reachable,
    }),
    async offline() {
      if (!reachable) return;
      reachable = false;
      const closed = new Promise((resolve) => server.close(resolve));
      for (const socket of connections) socket.destroy();
      await closed;
      say('offline: connections dropped, port ' + bound + ' refuses');
    },
    async online() {
      if (reachable) return;
      await listen(bound);
      reachable = true;
      say('online: port ' + bound + ' answers');
    },
    async close() {
      const closed = new Promise((resolve) => server.close(resolve));
      for (const socket of connections) socket.destroy();
      if (reachable) await closed;
    },
  };
}

async function daemon(launchFile) {
  const opts = JSON.parse(fs.readFileSync(launchFile, 'utf8'));
  const say = (line) => fs.appendFileSync(opts.log, new Date().toISOString() + '  ' + line + '\n');
  const sync = await startSyncServer({
    customers: opts.customers,
    ...(opts.pageBytes && { pageBytes: opts.pageBytes }),
    say,
  });
  const token = randomBytes(16).toString('hex');
  const commands = {
    code: ([email]) => sync.codeFor(email) ?? null,
    dump: () => sync.dump(),
    offline: async () => {
      await sync.offline();
      return 'offline';
    },
    online: async () => {
      await sync.online();
      return 'online';
    },
  };
  const control = http.createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    if (req.headers['x-verify-token'] !== token) {
      res.writeHead(403).end();
      return;
    }
    const { command, args = [] } = JSON.parse(text);
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ value: await commands[command](args) }));
  });
  await new Promise((resolve) => control.listen(0, '127.0.0.1', resolve));
  const stop = () => {
    void sync.close().then(() => process.exit(0));
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  say('started ' + sync.origin + ' for ' + opts.customers.join(', '));
  fs.writeFileSync(
    opts.serverFile,
    JSON.stringify(
      {
        origin: sync.origin,
        control: 'http://127.0.0.1:' + control.address().port + '/',
        token,
        pid: process.pid,
        customers: opts.customers,
      },
      null,
      2,
    ),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '__daemon') await daemon(process.argv[3]);
