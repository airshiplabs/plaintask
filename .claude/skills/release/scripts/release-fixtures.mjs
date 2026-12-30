import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';

export const STUBBED = [
  'gh',
  'cargo',
  'security',
  'xcrun',
  'pnpm',
  'npm',
  'sign_update',
  'generate_keys',
  'codesign',
  'ditto',
  'hdiutil',
];

// Replays the fixture whose key is the longest prefix of "<tool> <args>". A list fixture replays one reply per call, then repeats its last.
export const STUB = `import { appendFileSync, existsSync, readFileSync } from 'node:fs';
const line = process.argv.slice(2).join(' ');
const fixtures = JSON.parse(readFileSync(process.env.STUB_FIXTURES, 'utf8'));
const key = Object.keys(fixtures).filter((k) => line.startsWith(k)).sort((a, b) => b.length - a.length)[0];
const calls = existsSync(process.env.STUB_LOG) ? readFileSync(process.env.STUB_LOG, 'utf8').split('\\n').filter((l) => key && l.startsWith(key)).length : 0;
appendFileSync(process.env.STUB_LOG, line + '\\n');
const fixture = key ? fixtures[key] : { status: 1, stderr: 'stub: no fixture for ' + line };
const reply = Array.isArray(fixture) ? fixture[Math.min(calls, fixture.length - 1)] : fixture;
process.stdout.write(typeof reply.stdout === 'string' ? reply.stdout : JSON.stringify(reply.stdout ?? ''));
process.stderr.write(reply.stderr ?? '');
process.exitCode = reply.status ?? 0;
`;

export const MANIFESTS = {
  'apps/desktop/package.json': '{\n  "name": "@plaintask/desktop",\n  "version": "0.0.0"\n}\n',
  'apps/desktop/src-tauri/tauri.conf.json': '{\n  "productName": "Plaintask",\n  "version": "0.0.0"\n}\n',
  'apps/desktop/src-tauri/Cargo.toml': '[package]\nname = "plaintask"\nversion = "0.0.0"\n',
  'apps/desktop/src-tauri/Cargo.lock': '[[package]]\nname = "plaintask"\nversion = "0.0.0"\n',
};
export const CHANGELOG = 'apps/desktop/CHANGELOG.md';
/** The updates' EdDSA key: the app's Info.plist trusts its public half, and the stub sign_update signs with it. */
const SPARKLE_KEY = generateKeyPairSync('ed25519');
const SPARKLE_PUBLIC_KEY = Buffer.from(SPARKLE_KEY.publicKey.export({ format: 'jwk' }).x, 'base64url').toString(
  'base64',
);
export const INFO_PLIST = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<plist version="1.0">',
  '<dict>',
  '  <key>SUFeedURL</key>',
  '  <string>https://github.com/airshiplabs/plaintask/releases/latest/download/appcast.xml</string>',
  '  <key>SUPublicEDKey</key>',
  `  <string>${SPARKLE_PUBLIC_KEY}</string>`,
  '</dict>',
  '</plist>',
  '',
].join('\n');
/** What sign_update prints for `bytes`, signed with `key` from the login Keychain. */
export const signUpdate = (bytes, key = SPARKLE_KEY.privateKey) => ({
  stdout: `sparkle:edSignature="${sign(null, Buffer.from(bytes), key).toString('base64')}" sparkle:length="${bytes.length}"\n`,
});
// The empty template from .claude/skills/keep-a-changelog/FORMAT.md, for the desktop component.
export const EMPTY_CHANGELOG = [
  '# Changelog',
  '',
  'All notable changes to this project are documented in this file.',
  '',
  'The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),',
  'and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).',
  '',
  '## [Unreleased]',
  '',
  '[Unreleased]: https://github.com/airshiplabs/plaintask/commits/HEAD/apps/desktop',
  '',
].join('\n');

export const VERSION = '0.1.0';
export const DMG = `Plaintask_${VERSION}_aarch64.dmg`;
export const TAG = `desktop-v${VERSION}`;
export const DMG_BYTES = 'not a real disk image';

/** Writes dist/release/<V>/ as a finished build of `sha` would leave it. `verified` adds a passing verify.json, `qa` a passing qa.json. */
export function fakeBuild(
  repo,
  sha,
  { signature = 'developer-id', verified = true, dirty = false, qa = verified } = {},
) {
  const out = `dist/release/${VERSION}`;
  const bytes = DMG_BYTES;
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  repo.write(`${out}/${DMG}`, bytes);
  repo.write(`${out}/SHA256SUMS.txt`, `${sha256}  ${DMG}\n`);
  repo.write(
    `${out}/build.json`,
    JSON.stringify({
      version: VERSION,
      sha,
      dirty,
      signature,
      identity: 'Developer ID Application: Test (AB12CD34EF)',
      teamName: 'Test',
      teamId: 'AB12CD34EF',
      dmg: DMG,
      notary: { id: 'n-1', status: 'Accepted' },
      bytes: bytes.length,
      sha256,
    }),
  );
  if (verified)
    repo.write(
      `${out}/verify.json`,
      JSON.stringify({ version: VERSION, ok: true, sha256, checks: [{ id: 'dmg-sha256', ok: true, detail: sha256 }] }),
    );
  if (qa)
    repo.write(
      `${out}/qa.json`,
      JSON.stringify({
        version: VERSION,
        ok: true,
        verdict: 'ready',
        sha,
        sha256,
        blockers: [],
        issues: [7],
        recordedAt: '2026-11-22T09:00:00Z',
      }),
    );
  else rmSync(join(repo.work, `${out}/qa.json`), { force: true });
  return { sha256, bytes: bytes.length };
}

export const release = (isDraft, bytes) => ({
  stdout: {
    isDraft,
    url: `https://github.com/airshiplabs/plaintask/releases/tag/${TAG}`,
    tagName: TAG,
    publishedAt: '2026-11-22T10:00:00Z',
    assets: [
      { name: DMG, size: bytes },
      { name: 'SHA256SUMS.txt', size: 90 },
      { name: 'appcast.xml', size: 900 },
    ],
  },
});
