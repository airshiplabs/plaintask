#!/usr/bin/env node
// control-sync.mjs - two Macs and a Pro sync server on this machine, one shell command per step. The server is the
// stand-in in sync-server.mjs; each Mac is a desktop page run of control-desktop.mjs built to use that server, with
// its own task folder, its own sync records and its own Settings window.
//   node .claude/skills/verify-sync/scripts/control-sync.mjs <command> [--run <id>]     run id default "sync" or $VERIFY_RUN
//
//   up [--email <email>] [--page-bytes <n>]
//                          starts the server and the desktop runs <id>-a ("Mac A", the seeded Inbox.md) and <id>-b ("Mac B",
//                          an empty task folder). --email is the one email with a subscription; default pro@example.com
//   sign-in a|b [--email <email>]
//                          signs that Mac in through its Settings window with real clicks and keys. The account's first Mac
//                          shows the 24 recovery words, which this keeps in the run's scratch folder; a later Mac types them
//   code [<email>]         the sign-in code waiting for the email, as the email would carry it; exit 1 when none waits
//   same [--timeout <ms>]  waits until both task folders hold the same synced files with the same bytes, and prints them;
//                          exit 1 with each difference when they still differ after the timeout (default 30000)
//   files a|b              each synced file in that Mac's task folder: bytes and sha256
//   server dump            everything the server holds, as JSON: boxes, sealed keys, device records
//   server log             each request the server answered
//   server offline|online  drops every connection and refuses new ones, as a network that is down does; or answers again
//   down                   stops the server and both desktop runs, deletes scratch state, keeps evidence
//
// Drive a Mac with control-desktop.mjs and --run <id>-a or --run <id>-b; add --window settings for its Settings window.
// Exit 0: done. 1: the check failed. 2: usage error.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), '../../../..');
const VERIFY = join(ROOT, '.verify');
const DESKTOP = join(ROOT, '.claude/skills/verify-desktop/scripts/control-desktop.mjs');
const SERVER = join(dirname(SELF), 'sync-server.mjs');
const MACS = { a: 'Mac A', b: 'Mac B' };
const WAIT = 15000;

class Refusal extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}
const usage = (message) =>
  new Refusal(
    message +
      '\n\n' +
      fs
        .readFileSync(SELF, 'utf8')
        .split('\n')
        .slice(4, 23)
        .map((line) => line.replace(/^\/\/ ?/, ''))
        .join('\n'),
    2,
  );
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const commandOf = (pid) => {
  try {
    return execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};

function paths(run) {
  const dir = join(VERIFY, run),
    scratch = join(dir, 'scratch'),
    evidence = join(dir, 'evidence');
  return {
    scratch,
    evidence,
    launch: join(scratch, 'server-launch.json'),
    serverFile: join(scratch, 'server.json'),
    words: join(scratch, 'recovery-words.txt'),
    log: join(evidence, 'server.log'),
    transcript: join(evidence, 'transcript.log'),
    tasks: (mac) => join(VERIFY, run + '-' + mac, 'scratch', 'Tasks'),
  };
}

function parse(argv) {
  const flags = {},
    args = [];
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (!word.startsWith('--')) {
      args.push(word);
      continue;
    }
    if (!['run', 'email', 'page-bytes', 'timeout'].includes(word.slice(2))) throw usage('no flag ' + word);
    if (++i >= argv.length) throw usage(word + ' needs a value');
    flags[word.slice(2)] = argv[i];
  }
  const run = flags.run ?? process.env.VERIFY_RUN ?? 'sync';
  if (!/^[A-Za-z0-9_-]{1,38}$/.test(run)) throw usage('run id "' + run + '" must be 1 to 38 letters, digits, - or _');
  return { command: args[0], args: args.slice(1), flags, run };
}

function serverOf(p, run) {
  if (!fs.existsSync(p.serverFile)) throw new Refusal('run "' + run + '" is not up. Run `up --run ' + run + '` first.');
  return JSON.parse(fs.readFileSync(p.serverFile, 'utf8'));
}

async function ask(p, run, command, args = []) {
  const server = serverOf(p, run);
  let answer;
  try {
    answer = await fetch(server.control, {
      method: 'POST',
      headers: { 'x-verify-token': server.token },
      body: JSON.stringify({ command, args }),
    });
  } catch {
    throw new Refusal('the sync server of run "' + run + '" does not answer. Run `down --run ' + run + '`, then `up`.');
  }
  if (answer.status !== 200)
    throw new Refusal(
      'the process at ' + server.control + " is not this run's sync server (HTTP " + answer.status + ')',
    );
  return (await answer.json()).value;
}

function desktop(run, mac, args, { quiet = false, allowed = [0] } = {}) {
  const ran = spawnSync(process.execPath, [DESKTOP, ...args, '--run', run + '-' + mac], { encoding: 'utf8' });
  if (!allowed.includes(ran.status))
    throw new Refusal(
      (ran.stdout + ran.stderr).trim() + '\ncontrol-desktop ' + args.join(' ') + ' failed on ' + MACS[mac],
      ran.status || 1,
    );
  if (!quiet && ran.stdout.trim())
    console.log(
      ran.stdout
        .trim()
        .split('\n')
        .map((line) => '  ' + line)
        .join('\n'),
    );
  return { code: ran.status, out: ran.stdout.trim() };
}

function macOf(args) {
  if (!MACS[args[0]] || args.length !== 1) throw usage('name the Mac: a or b');
  return args[0];
}

function syncedFiles(folder) {
  const found = {};
  const walk = (dir, prefix) => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : 1))) {
      const rel = prefix + item.name;
      if (item.isDirectory()) {
        if (!item.name.startsWith('.') || rel === '.plaintask') walk(join(dir, item.name), rel + '/');
        continue;
      }
      if (!item.isFile() || (item.name.startsWith('.') && !prefix.startsWith('.plaintask/'))) continue;
      if (!prefix.startsWith('.plaintask/') && !/\.md$/i.test(item.name)) continue;
      const bytes = fs.readFileSync(join(dir, item.name));
      found[rel] = bytes.length + ' bytes, sha256 ' + sha(bytes).slice(0, 12);
    }
  };
  if (fs.existsSync(folder)) walk(folder, '');
  return found;
}
const listing = (files) =>
  Object.entries(files)
    .map(([path, what]) => path + '  ' + what)
    .join('\n') || '(no synced files)';

const commands = {
  async up({ run, flags }, p) {
    if (fs.existsSync(p.scratch))
      throw new Refusal(
        'run "' +
          run +
          '" already has scratch state at ' +
          p.scratch +
          '. Run `down --run ' +
          run +
          '` first, or pick another --run id.',
      );
    const email = (flags.email ?? 'pro@example.com').toLowerCase();
    fs.mkdirSync(p.scratch, { recursive: true });
    fs.mkdirSync(p.evidence, { recursive: true });
    fs.writeFileSync(
      p.launch,
      JSON.stringify({
        run,
        customers: [email],
        log: p.log,
        serverFile: p.serverFile,
        ...(flags['page-bytes'] && { pageBytes: Number(flags['page-bytes']) }),
      }),
    );
    const daemon = spawn(process.execPath, [SERVER, '__daemon', p.launch], { detached: true, stdio: 'ignore' });
    daemon.unref();
    for (const end = Date.now() + WAIT; !fs.existsSync(p.serverFile); await sleep(50)) {
      if (!alive(daemon.pid) || Date.now() > end) {
        fs.rmSync(p.scratch, { recursive: true, force: true });
        throw new Refusal('the sync server did not start within ' + WAIT + ' ms');
      }
    }
    const { origin } = serverOf(p, run);
    console.log('server: ' + origin + ' (stand-in for the Pro sync server; ' + email + ' has a subscription)');
    try {
      for (const mac of Object.keys(MACS)) {
        const { out } = desktop(
          run,
          mac,
          ['launch', '--sync', origin, '--mac', MACS[mac], ...(mac === 'a' ? [] : ['--no-inbox'])],
          { quiet: true },
        );
        console.log(
          MACS[mac] +
            ': run ' +
            run +
            '-' +
            mac +
            ', ' +
            out
              .split('\n')
              .filter((line) => /^(folder|Inbox\.md|build): /.test(line))
              .join(', '),
        );
      }
    } catch (error) {
      await commands.down({ run }, p, true);
      throw error;
    }
    console.log(
      [
        'evidence: ' +
          p.evidence +
          " (server.log), and each Mac's own under .verify/" +
          run +
          '-a and .verify/' +
          run +
          '-b',
        'next: sign-in a --run ' + run + ', then sign-in b --run ' + run + ', then same --run ' + run,
      ].join('\n'),
    );
    return 'server ' + origin + ', runs ' + run + '-a and ' + run + '-b';
  },

  async 'sign-in'({ run, args, flags }, p) {
    const mac = macOf(args),
      email = (flags.email ?? serverOf(p, run).customers[0]).toLowerCase(),
      settings = ['--window', 'settings'];
    console.log(MACS[mac] + ' signs in as ' + email + ' in its Settings window:');
    desktop(run, mac, ['click', ...settings, '--selector', '#sync-tab']);
    desktop(run, mac, ['wait', ...settings, '--role', 'button', '--name', 'Sign in…']);
    desktop(run, mac, ['click', ...settings, '--role', 'button', '--name', 'Sign in…']);
    desktop(run, mac, ['fill', ...settings, '--selector', '#sync-email', '--value', email]);
    desktop(run, mac, ['click', ...settings, '--role', 'button', '--name', 'Send code']);
    desktop(run, mac, ['wait', ...settings, '--selector', '#sync-code']);
    const code = await ask(p, run, 'code', [email]);
    if (!code) throw new Refusal('the server holds no sign-in code for ' + email + ', so no email would have come');
    desktop(run, mac, ['fill', ...settings, '--selector', '#sync-code', '--value', code], { quiet: true });
    desktop(run, mac, ['click', ...settings, '--role', 'button', '--name', 'Sign in']);
    desktop(run, mac, ['wait', ...settings, '--selector', '[data-words], #sync-words']);
    const shown = desktop(run, mac, ['text', ...settings, '--selector', '[data-words] li'], {
      quiet: true,
      allowed: [0, 1],
    });
    if (shown.code === 0) {
      const words = shown.out.split('\n');
      if (words.length !== 24) throw new Refusal('Settings showed ' + words.length + ' recovery words, not 24');
      fs.writeFileSync(p.words, words.join(' ') + '\n', { mode: 0o600 });
      console.log(
        "  Settings showed 24 recovery words: this is the account's first Mac. Kept for the next Mac in " + p.words,
      );
      desktop(run, mac, ['click', ...settings, '--role', 'checkbox', '--name', 'I wrote these words down']);
    } else {
      if (!fs.existsSync(p.words))
        throw new Refusal(
          'Settings asks ' +
            MACS[mac] +
            " for the recovery key, and this run kept none: sign the account's first Mac in with `sign-in` first",
        );
      console.log('  Settings asks for the recovery key: the account has a Mac already');
      desktop(
        run,
        mac,
        ['fill', ...settings, '--selector', '#sync-words', '--value', fs.readFileSync(p.words, 'utf8').trim()],
        { quiet: true },
      );
      desktop(run, mac, ['click', ...settings, '--role', 'button', '--name', 'Open']);
      desktop(run, mac, ['wait', ...settings, '--selector', '[data-start]']);
      desktop(run, mac, ['click', ...settings, '--role', 'button', '--name', 'Start syncing']);
    }
    desktop(run, mac, ['wait', ...settings, '--selector', '[data-macs] li']);
    const macs = desktop(run, mac, ['text', ...settings, '--selector', '[data-macs] li'], { quiet: true })
      .out.split('\n')
      .map((line) => line.replace(/\s+/g, ' '));
    console.log('  Settings lists: ' + macs.join(' | '));
    return MACS[mac] + ' signed in as ' + email;
  },

  async code({ run, args, flags }, p) {
    if (args.length > 1) throw usage('code takes one email');
    const email = args[0] ?? flags.email ?? serverOf(p, run).customers[0],
      code = await ask(p, run, 'code', [email]);
    if (!code) throw new Refusal('no sign-in code waits for ' + email);
    console.log(code);
    return 'code for ' + email;
  },

  async same({ run, flags }, p) {
    const limit = flags.timeout === undefined ? 30000 : Number(flags.timeout),
      started = Date.now();
    if (!Number.isFinite(limit) || limit < 0) throw usage('--timeout is a number of ms');
    serverOf(p, run);
    for (; ; await sleep(200)) {
      const a = syncedFiles(p.tasks('a')),
        b = syncedFiles(p.tasks('b'));
      const differ = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter((path) => a[path] !== b[path]);
      if (!differ.length) {
        console.log(
          'both Macs hold the same ' +
            Object.keys(a).length +
            ' synced file(s) after ' +
            (Date.now() - started) +
            ' ms:\n' +
            listing(a),
        );
        return Object.keys(a).length + ' file(s) the same on both Macs';
      }
      if (Date.now() - started > limit)
        throw new Refusal(
          'the Macs still differ after ' +
            limit +
            ' ms:\n' +
            differ
              .map((path) => path + '\n  Mac A: ' + (a[path] ?? 'absent') + '\n  Mac B: ' + (b[path] ?? 'absent'))
              .join('\n'),
        );
    }
  },

  async files({ run, args }, p) {
    const mac = macOf(args);
    serverOf(p, run);
    console.log(listing(syncedFiles(p.tasks(mac))));
    return MACS[mac] + "'s synced files";
  },

  async server({ run, args }, p) {
    const [what] = args;
    if (args.length !== 1 || !['dump', 'log', 'offline', 'online'].includes(what))
      throw usage('server takes dump, log, offline or online');
    if (what === 'log') {
      serverOf(p, run);
      process.stdout.write(fs.readFileSync(p.log, 'utf8'));
      return 'server log';
    }
    const value = await ask(p, run, what);
    console.log(what === 'dump' ? JSON.stringify(value, null, 2) : 'the server is ' + value);
    return 'server ' + what;
  },

  async down({ run }, p, quiet = false) {
    const say = quiet ? () => {} : (line) => console.log(line);
    for (const mac of Object.keys(MACS)) {
      const { out } = desktop(run, mac, ['cleanup'], { quiet: true });
      say(MACS[mac] + ': ' + out.split('\n')[0]);
    }
    if (fs.existsSync(p.serverFile)) {
      const { pid } = JSON.parse(fs.readFileSync(p.serverFile, 'utf8'));
      if (alive(pid) && commandOf(pid).includes(p.launch)) process.kill(pid, 'SIGTERM');
      for (const end = Date.now() + 3000; alive(pid) && Date.now() < end; await sleep(50));
      if (alive(pid) && commandOf(pid).includes(p.launch)) process.kill(pid, 'SIGKILL');
    }
    if (!fs.existsSync(p.scratch)) say('run "' + run + '" has no scratch state: no server to stop');
    else {
      fs.rmSync(p.scratch, { recursive: true, force: true });
      say('stopped the sync server and removed ' + p.scratch);
    }
    say('evidence kept: ' + p.evidence);
    return 'down';
  },
};

try {
  const asked = parse(process.argv.slice(2));
  if (!asked.command || asked.command === 'help') {
    console.log(usage('').message.trim());
    process.exit(0);
  }
  if (!commands[asked.command]) throw usage('unknown command "' + asked.command + '"');
  const p = paths(asked.run);
  const record = (line) => {
    if (fs.existsSync(p.evidence)) fs.appendFileSync(p.transcript, new Date().toISOString() + '  ' + line + '\n');
  };
  const words = asked.command + (asked.args.length ? ' ' + asked.args.join(' ') : '');
  try {
    const done = await commands[asked.command](asked, p);
    record('agent  ' + words + ' -> ' + done);
  } catch (error) {
    record('agent  ' + words + ' -> FAILED: ' + String(error.message).split('\n').at(-1));
    throw error;
  }
} catch (error) {
  if (!(error instanceof Refusal)) throw error;
  console.error(error.message);
  process.exit(error.code);
}
