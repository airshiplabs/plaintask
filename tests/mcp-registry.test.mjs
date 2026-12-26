// mcp-registry.test.mjs - the MCP Registry listing a person or agent reads from apps/cli, and the packed CLI tarball.
//   node --test tests/mcp-registry.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const CLI_DIR = path('../apps/cli');
const PACKAGE_JSON = path('../apps/cli/package.json');
const SERVER_JSON = path('../apps/cli/server.json');
const NAME = 'io.github.airshiplabs/plaintask';
const IDENTIFIER = 'plaintask';
const DESCRIPTION = 'Agents and people share a Markdown task list';
const WEBSITE = 'https://plaintask.ai';
const REPOSITORY = 'https://github.com/airshiplabs/plaintask';
const PACKED_FILES = ['package/LICENSE', 'package/README.md', 'package/dist/plaintask-mcp.mjs', 'package/dist/plaintask.mjs', 'package/package.json'];

function parseJson(text, label) {
  let value;
  assert.doesNotThrow(() => { value = JSON.parse(text); }, `${label} must be JSON`);
  return value;
}

function transportType(entry) {
  const transport = entry?.transport;
  return typeof transport === 'string' ? transport : transport?.type;
}

function argumentName(argument) {
  return argument?.name ?? argument?.value ?? argument?.valueHint;
}

/** Faults in one listing pair. Empty means names, identifier, versions, and required fields agree. */
function listingFaults(pkgText, serverText) {
  const faults = [];
  let pkg, server;
  try { pkg = JSON.parse(pkgText); } catch { return ['package.json is malformed JSON']; }
  try { server = JSON.parse(serverText); } catch { return ['server.json is malformed JSON']; }
  if (pkg.mcpName !== NAME) faults.push('missing mcpName');
  if (server.name !== NAME) faults.push('name mismatch');
  if (pkg.mcpName !== server.name) faults.push('mcpName and server.json name disagree');
  const entry = server.packages?.[0];
  if (!Array.isArray(server.packages) || server.packages.length !== 1) faults.push('one package entry is required');
  if (entry?.identifier !== IDENTIFIER) faults.push('identifier mismatch');
  if (pkg.version !== server.version || pkg.version !== entry?.version || server.version !== entry?.version) faults.push('version mismatch');
  if (typeof server.$schema !== 'string' || server.$schema.length === 0) faults.push('missing $schema');
  if (server.description !== DESCRIPTION) faults.push('description');
  if (server.websiteUrl !== WEBSITE) faults.push('websiteUrl');
  if (server.repository?.url !== REPOSITORY) faults.push('repository url');
  if (server.repository?.source !== 'github') faults.push('missing source');
  if (server.repository?.subfolder !== 'apps/cli') faults.push('repository subfolder');
  if (entry?.registryType !== 'npm') faults.push('registryType');
  if (entry?.registryBaseUrl !== 'https://registry.npmjs.org') faults.push('registryBaseUrl');
  if (transportType(entry) !== 'stdio') faults.push('non-stdio transport');
  if (entry?.runtimeHint !== 'npx') faults.push('runtimeHint');
  const runtime = entry?.runtimeArguments ?? [];
  const packaged = entry?.packageArguments ?? [];
  if (!runtime.some(argument => argumentName(argument) === '-y' && argument.type === 'named')) faults.push('named -y');
  if (!packaged.some(argument => argument.type === 'positional' && argumentName(argument) === 'mcp')) faults.push('missing positional mcp');
  for (const argument of [...runtime, ...packaged]) {
    const name = argumentName(argument);
    if (typeof name === 'string' && name.startsWith('-') && argument.type !== 'named') faults.push('named flag without type named');
  }
  const folder = packaged.find(argument => argumentName(argument) === '--folder');
  if (folder && (folder.type !== 'named' || folder.isRequired !== false)) faults.push('named flag without type named');
  return faults;
}

test('listing names and versions agree', () => {
  assert.equal(existsSync(PACKAGE_JSON), true, 'apps/cli/package.json must exist');
  assert.equal(existsSync(SERVER_JSON), true, 'apps/cli/server.json must exist');
  const pkgText = readFileSync(PACKAGE_JSON, 'utf8');
  const serverText = readFileSync(SERVER_JSON, 'utf8');
  const pkg = parseJson(pkgText, 'apps/cli/package.json');
  const server = parseJson(serverText, 'apps/cli/server.json');
  assert.equal(pkg.mcpName, NAME);
  assert.equal(server.name, NAME);
  assert.equal(server.packages?.[0]?.identifier, IDENTIFIER);
  assert.equal(server.version, pkg.version);
  assert.equal(server.packages?.[0]?.version, pkg.version);
  assert.deepEqual(listingFaults(pkgText, serverText), []);

  const cases = [
    { name: 'missing mcpName', pkg: { ...pkg, mcpName: undefined }, server },
    { name: 'name mismatch', pkg, server: { ...server, name: 'io.github.example/other' } },
    { name: 'identifier mismatch', pkg, server: { ...server, packages: [{ ...server.packages[0], identifier: 'other' }] } },
    { name: 'version mismatch', pkg, server: { ...server, version: '9.9.9', packages: [{ ...server.packages[0], version: '9.9.9' }] } },
    { name: 'missing source', pkg, server: { ...server, repository: { ...server.repository, source: undefined } } },
    { name: 'non-stdio transport', pkg, server: { ...server, packages: [{ ...server.packages[0], transport: { type: 'sse' } }] } },
    { name: 'missing positional mcp', pkg, server: { ...server, packages: [{ ...server.packages[0], packageArguments: (server.packages[0].packageArguments ?? []).filter(argument => argumentName(argument) !== 'mcp') }] } },
    { name: 'named flag without type named', pkg, server: { ...server, packages: [{ ...server.packages[0], runtimeArguments: [{ name: '-y' }] }] } },
  ];
  for (const row of cases) {
    const faults = listingFaults(JSON.stringify(row.pkg), JSON.stringify(row.server));
    assert.ok(faults.length > 0, row.name);
  }
  assert.ok(listingFaults(pkgText, '{').includes('server.json is malformed JSON'), 'malformed JSON');
});

test('packed CLI tarball keeps mcpName', () => {
  const packed = mkdtempSync(join(tmpdir(), 'plaintask-mcp-pack-'));
  try {
    // Pack a copy: apps/cli/build.mjs with no outfile deletes apps/cli/dist, and other tests pack that folder.
    const pkg = join(packed, 'cli');
    mkdirSync(join(pkg, 'dist'), { recursive: true });
    copyFileSync(PACKAGE_JSON, join(pkg, 'package.json'));
    copyFileSync(join(CLI_DIR, 'README.md'), join(pkg, 'README.md'));
    copyFileSync(join(CLI_DIR, 'LICENSE'), join(pkg, 'LICENSE'));
    symlinkSync(join(CLI_DIR, 'node_modules'), join(pkg, 'node_modules'), 'dir');
    execFileSync(process.execPath, [path('../apps/cli/build.mjs'), join(pkg, 'dist', 'plaintask.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] });
    const listed = JSON.parse(execFileSync('pnpm', ['pack', '--json', '--pack-destination', packed], { cwd: pkg, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    const filename = listed.filename ?? listed[0]?.filename;
    execFileSync('tar', ['-xzf', filename, '-C', packed]);
    const files = execFileSync('tar', ['-tzf', filename], { encoding: 'utf8' }).split('\n').filter(Boolean).sort();
    assert.deepEqual(files, PACKED_FILES);
    const manifest = parseJson(readFileSync(join(packed, 'package', 'package.json'), 'utf8'), 'packed package.json');
    assert.equal(manifest.mcpName, NAME);
  } finally {
    rmSync(packed, { recursive: true, force: true });
  }
});
