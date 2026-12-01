import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skipWithoutJava } from '../specs/tlc.mjs';

test('a test that runs TLC skips with a reason on a machine with no Java runtime', () => {
  assert.match(skipWithoutJava({ PATH: '' }), /no Java runtime found/);
});

test('a test that runs TLC does not skip in CI, so a CI job with no Java runtime fails', () => {
  assert.equal(skipWithoutJava({ PATH: '', CI: 'true' }), false);
});
