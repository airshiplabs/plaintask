import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

const startServer = t => {
  const server = spawn(process.execPath, [join(root, 'scripts/serve.mjs'), 'packages/design-system', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => server.kill());
  return new Promise((res, rej) => {
    let out = '';
    server.stdout.on('data', d => { out += d; const m = out.match(/http:\/\/127\.0\.0\.1:(\d+)\//); if (m) res(Number(m[1])); });
    server.stderr.on('data', d => { out += d; });
    server.once('exit', code => rej(new Error('scripts/serve.mjs exited with ' + code + ': ' + out.trim())));
  });
};

test('two servers asked for port 0 at once each listen on their own port and answer', async t => {
  const ports = await Promise.all([startServer(t), startServer(t)]);
  assert.notEqual(ports[0], ports[1]);
  for (const port of ports) assert.equal((await fetch('http://127.0.0.1:' + port + '/tokens.css')).status, 200);
});
