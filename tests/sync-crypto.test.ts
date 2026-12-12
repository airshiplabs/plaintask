// sync-crypto.test.ts - the recovery key words, the sealed account key, file boxes and file ids, against fixed vectors.
//   node --experimental-strip-types --test tests/sync-crypto.test.ts
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  BoxRefused, fileIdOf, openAccountKey, openFile, recoveryBits, recoveryWords, RecoveryWordsRefused, sealAccountKey, sealFile, syncKeys,
} from '../packages/core/src/sync-crypto.ts';

const FIXED_NONCE = { getRandomValues: <T extends Uint8Array>(array: T): T => array.fill(7), subtle: globalThis.crypto.subtle };

const refusedWith = (message: string) => (e: unknown) => {
  assert.ok(e instanceof RecoveryWordsRefused, 'expected a RecoveryWordsRefused, got ' + String(e));
  assert.equal(e.message, message);
  return true;
};

const ACCOUNT_KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const ZERO_WORDS = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art'.split(' ');
const LEGAL_WORDS = 'legal winner thank year wave sausage worth useful legal winner thank year wave sausage worth useful legal winner thank year wave sausage worth title'.split(' ');
const LETTER_WORDS = 'letter advice cage absurd amount doctor acoustic avoid letter advice cage absurd amount doctor acoustic avoid letter advice cage absurd amount doctor acoustic bless'.split(' ');
const ZOO_WORDS = 'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo vote'.split(' ');
const SEALED = 'AQcHBwcHBwcHBwcHB2AMLqZCRZlQS-HQhgctAf5WW0s5zg1UMN2lr81Y-XBIs3TKI6rx-zXb9uYYALDGGQ';
const INBOX_ID = 'MK3nG8dQm6ZikRFFxJgpOJgfcn6Wp9fdmqblxi7lQyI';
const INBOX_TEXT = '- [ ] Buy oat milk\n';
const INBOX_BOX = 'AQcHBwcHBwcHBwcHBxlDUyChHFek1O76qB98fjPPpEgD-Bu_-iUVawrzksDyVxhZBkjQ6WrJdVYYWqNoQILp8RHWXwT-8RCo';
const INBOX_REMOVAL_BOX = 'AQcHBwcHBwcHBwcHBxlDUyChHFek1O76qB98fjPPpEgDtEPzzXg8V4Aa5PoyDnxYS7lEMyI7';

describe('fixed vectors: 24 words, the sealed account key, a file box and a file id', () => {
  test('256 bits become the 24 words of the published BIP-39 vectors, and the words give the bits back', async () => {
    assert.deepEqual(await recoveryWords(FIXED_NONCE, new Uint8Array(32).fill(0x00)), ZERO_WORDS);
    assert.deepEqual(await recoveryWords(FIXED_NONCE, new Uint8Array(32).fill(0x7f)), LEGAL_WORDS);
    assert.deepEqual(await recoveryWords(FIXED_NONCE, new Uint8Array(32).fill(0x80)), LETTER_WORDS);
    assert.deepEqual(await recoveryWords(FIXED_NONCE, new Uint8Array(32).fill(0xff)), ZOO_WORDS);
    assert.deepEqual(await recoveryBits(FIXED_NONCE, LEGAL_WORDS), new Uint8Array(32).fill(0x7f));
    assert.deepEqual(await recoveryBits(FIXED_NONCE, LETTER_WORDS), new Uint8Array(32).fill(0x80));
  });

  test('the account key sealed under the words equals its vector, and the same words open it', async () => {
    assert.equal(await sealAccountKey(FIXED_NONCE, ACCOUNT_KEY, LEGAL_WORDS), SEALED);
    assert.deepEqual(await openAccountKey(FIXED_NONCE, SEALED, LEGAL_WORDS), ACCOUNT_KEY);
  });

  test('a file box and its file id equal their vectors and hold no plain path or text', async () => {
    const keys = await syncKeys(FIXED_NONCE, ACCOUNT_KEY);
    assert.equal(await fileIdOf(keys, 'Inbox.md'), INBOX_ID);
    assert.equal(await sealFile(keys, INBOX_ID, 1, { path: 'Inbox.md', text: INBOX_TEXT }), INBOX_BOX);
    assert.equal(await sealFile(keys, INBOX_ID, 2, { path: 'Inbox.md', text: null }), INBOX_REMOVAL_BOX);
    const bytes = Buffer.from(INBOX_BOX, 'base64url').toString('latin1');
    assert.equal(bytes.includes('Inbox'), false, 'the box shows the path');
    assert.equal(bytes.includes('oat milk'), false, 'the box shows the text');
  });

  test('Inbox.md and inbox.md give one file id, as do the two Unicode forms of one name, and another name gives another', async () => {
    const keys = await syncKeys(FIXED_NONCE, ACCOUNT_KEY);
    assert.equal(await fileIdOf(keys, 'inbox.md'), INBOX_ID);
    assert.equal(await fileIdOf(keys, 'Work/Café.md'), await fileIdOf(keys, 'Work/Café.md'));
    assert.notEqual(await fileIdOf(keys, 'Tasks.md'), INBOX_ID);
  });

  test('a box opens only for its own file id and version', async () => {
    const keys = await syncKeys(FIXED_NONCE, ACCOUNT_KEY);
    assert.deepEqual(await openFile(keys, INBOX_ID, 1, INBOX_BOX), { path: 'Inbox.md', text: INBOX_TEXT });
    assert.deepEqual(await openFile(keys, INBOX_ID, 2, INBOX_REMOVAL_BOX), { path: 'Inbox.md', text: null });
    await assert.rejects(openFile(keys, INBOX_ID, 2, INBOX_BOX), BoxRefused, 'a box sealed for version 1 opened as version 2');
    await assert.rejects(openFile(keys, await fileIdOf(keys, 'Tasks.md'), 1, INBOX_BOX), BoxRefused, 'a box for Inbox.md opened as Tasks.md');
  });

  test('a word not in the list is named by its place', async () => {
    const words = [...ZERO_WORDS.slice(0, 6), 'plaintask', ...ZERO_WORDS.slice(7)];
    await assert.rejects(recoveryBits(FIXED_NONCE, words), refusedWith('Word 7 is not a recovery key word.'));
  });

  test('words from the list with a wrong checksum are refused', async () => {
    const words = [...ZERO_WORDS.slice(0, 23), 'abandon'];
    await assert.rejects(recoveryBits(FIXED_NONCE, words), refusedWith('These words do not make a recovery key. Check each word.'));
  });

  test('valid words of another account do not open this account\'s key', async () => {
    await assert.rejects(openAccountKey(FIXED_NONCE, SEALED, ZOO_WORDS), { name: RecoveryWordsRefused.name, message: 'These words do not open this account\'s key.' });
  });
});
