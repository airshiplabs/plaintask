import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { run } from '../specs/tlc.mjs';

function runWithJava(script) {
  const bin = mkdtempSync(join(tmpdir(), 'fake-java-'));
  const path = process.env.PATH;
  try {
    writeFileSync(join(bin, 'java'), `#!/bin/sh\n${script}\n`);
    chmodSync(join(bin, 'java'), 0o755);
    process.env.PATH = bin + delimiter + path;
    return run('ReleasePhases');
  } finally {
    process.env.PATH = path;
    rmSync(bin, { recursive: true, force: true });
  }
}

test('run() reports a java that exits non-zero without starting TLC as missing Java', () => {
  assert.throws(
    () => runWithJava('echo "Unable to locate a Java Runtime." >&2\nexit 1'),
    /cannot run java \(TLC needs Java 11 or later on PATH\): Unable to locate a Java Runtime\./,
  );
});

test('run() reports a check TLC fails as not ok, without throwing', () => {
  const result = runWithJava('echo "TLC2 Version 2.19 of 08 August 2024"\necho "Error: Invariant TypeOK is violated."\nexit 12');
  assert.equal(result.ok, false);
  assert.equal(result.graph, null);
  assert.match(result.output, /Invariant TypeOK is violated/);
});
