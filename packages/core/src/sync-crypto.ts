// sync-crypto.ts - Pro sync encryption: the keys an account key gives, file ids, and the boxes that carry each file.
// docs/sync-protocol.md holds the formats. Core does no I/O, so the caller gives WebCrypto as a SyncCrypto.
import { RECOVERY_WORDS } from './recovery-words.ts';

type CryptoKeyHandle = object;

export interface SyncSubtle {
  importKey(format: 'raw', keyData: Uint8Array<ArrayBuffer>, algorithm: string | { readonly name: string; readonly hash?: string }, extractable: boolean, usages: string[]): Promise<CryptoKeyHandle>;
  deriveBits(algorithm: { readonly name: 'HKDF'; readonly hash: string; readonly salt: Uint8Array<ArrayBuffer>; readonly info: Uint8Array<ArrayBuffer> }, key: CryptoKeyHandle, length: number): Promise<ArrayBuffer>;
  encrypt(algorithm: { readonly name: 'AES-GCM'; readonly iv: Uint8Array<ArrayBuffer>; readonly additionalData: Uint8Array<ArrayBuffer> }, key: CryptoKeyHandle, data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer>;
  decrypt(algorithm: { readonly name: 'AES-GCM'; readonly iv: Uint8Array<ArrayBuffer>; readonly additionalData: Uint8Array<ArrayBuffer> }, key: CryptoKeyHandle, data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer>;
  sign(algorithm: 'HMAC', key: CryptoKeyHandle, data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer>;
  digest(algorithm: 'SHA-256', data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer>;
}

/** WebCrypto, as `globalThis.crypto` gives it in Node 22, WKWebView and Workers. */
export interface SyncCrypto {
  getRandomValues<T extends Uint8Array<ArrayBuffer>>(array: T): T;
  readonly subtle: SyncSubtle;
}

/** The keys one account key gives. Make them once with `syncKeys`. */
export interface SyncKeys {
  readonly crypto: SyncCrypto;
  readonly content: CryptoKeyHandle;
  readonly path: CryptoKeyHandle;
}

/** What a box holds: a file's path and its text, or null text for a removal. */
export interface SyncFile { readonly path: string; readonly text: string | null }

/** A box that does not open: another key, another file id or version, or bytes changed on the way. */
export class BoxRefused extends Error {}

/** Recovery key words that do not make a recovery key, or do not open this account's key. The message says which. */
export class RecoveryWordsRefused extends Error {
  override name = 'RecoveryWordsRefused';
}

const ACCOUNT_KEY_BYTES = 32;
const NONCE_BYTES = 12;
const BOX_VERSION = 1;
const INFO = { content: 'plaintask sync v1 content', path: 'plaintask sync v1 path', recovery: 'plaintask sync v1 recovery' } as const;
const ACCOUNT_KEY_AAD = 'pt1|account-key';
const RECOVERY_KEY_WORDS = 24;
const WORD_BITS = 11;

const REPLACEMENT = 0xfffd;

/** The UTF-8 bytes of `text`. A lone surrogate becomes U+FFFD, as TextEncoder makes it. */
export function utf8(text: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(text.length * 3);
  let at = 0;
  for (const char of text) {
    let c = char.codePointAt(0)!;
    if (c >= 0xd800 && c <= 0xdfff) c = REPLACEMENT;
    if (c < 0x80) bytes[at++] = c;
    else if (c < 0x800) { bytes[at++] = 0xc0 | c >> 6; bytes[at++] = 0x80 | c & 63; }
    else if (c < 0x10000) { bytes[at++] = 0xe0 | c >> 12; bytes[at++] = 0x80 | c >> 6 & 63; bytes[at++] = 0x80 | c & 63; }
    else { bytes[at++] = 0xf0 | c >> 18; bytes[at++] = 0x80 | c >> 12 & 63; bytes[at++] = 0x80 | c >> 6 & 63; bytes[at++] = 0x80 | c & 63; }
  }
  return bytes.slice(0, at);
}

/** The text of UTF-8 bytes this module wrote. AES-GCM has already checked them, so they are not checked again. */
function textOf(bytes: Uint8Array): string {
  const codes: number[] = [];
  let text = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i]!;
    const n = b < 0x80 ? 1 : b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : 2;
    let c = n === 1 ? b : b & (0xff >> (n + 1));
    for (let k = 1; k < n; k++) c = c << 6 | (bytes[i + k]! & 63);
    codes.push(c);
    i += n;
    if (codes.length === 4096) { text += String.fromCodePoint(...codes); codes.length = 0; }
  }
  return text + String.fromCodePoint(...codes);
}

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function toBase64url(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const left = bytes.length - i;
    text += BASE64URL[(n >> 18) & 63]! + BASE64URL[(n >> 12) & 63]! + (left > 1 ? BASE64URL[(n >> 6) & 63]! : '') + (left > 2 ? BASE64URL[n & 63]! : '');
  }
  return text;
}

export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) throw new BoxRefused('This is not base64url text.');
  const bytes = new Uint8Array(Math.floor(text.length * 3 / 4));
  let bits = 0, value = 0, at = 0;
  for (const char of text) {
    value = (value << 6) | BASE64URL.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[at++] = (value >> bits) & 255;
    }
  }
  return bytes;
}

/** 32 random bytes: a new account key. */
export function newAccountKey(crypto: SyncCrypto): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(ACCOUNT_KEY_BYTES));
}

async function hkdf(crypto: SyncCrypto, secret: Uint8Array<ArrayBuffer>, info: string): Promise<Uint8Array<ArrayBuffer>> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: utf8(info) }, base, 256));
}

export async function aesKey(crypto: SyncCrypto, secret: Uint8Array<ArrayBuffer>, info: string): Promise<CryptoKeyHandle> {
  return crypto.subtle.importKey('raw', await hkdf(crypto, secret, info), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** The content key and the path key of an account key. */
export async function syncKeys(crypto: SyncCrypto, accountKey: Uint8Array<ArrayBuffer>): Promise<SyncKeys> {
  const [content, path] = await Promise.all([
    aesKey(crypto, accountKey, INFO.content),
    hkdf(crypto, accountKey, INFO.path).then(bytes => crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])),
  ]);
  return { crypto, content, path };
}

/** The form of a path that names one file however its case or its Unicode is written. */
export const pathKey = (path: string): string => path.normalize('NFC').toLowerCase();

/** One id per file, the same on every device: `Inbox.md` and `inbox.md`, or two Unicode forms of one name, are one file. */
export async function fileIdOf(keys: SyncKeys, path: string): Promise<string> {
  return toBase64url(new Uint8Array(await keys.crypto.subtle.sign('HMAC', keys.path, utf8(pathKey(path)))));
}

/** Seals `plain` under `key` with a new nonce: the version byte, the nonce and the AES-GCM output, as base64url. */
export async function seal(crypto: SyncCrypto, key: CryptoKeyHandle, aad: string, plain: Uint8Array<ArrayBuffer>): Promise<string> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: utf8(aad) }, key, plain));
  const box = new Uint8Array(1 + NONCE_BYTES + sealed.length);
  box[0] = BOX_VERSION;
  box.set(nonce, 1);
  box.set(sealed, 1 + NONCE_BYTES);
  return toBase64url(box);
}

/** What `seal` sealed. Throws BoxRefused when the box does not open under this key and `aad`. */
export async function unseal(crypto: SyncCrypto, key: CryptoKeyHandle, aad: string, box: string): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = fromBase64url(box);
  if (bytes.length <= 1 + NONCE_BYTES || bytes[0] !== BOX_VERSION) throw new BoxRefused('This box is not a Pro sync box.');
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(1, 1 + NONCE_BYTES), additionalData: utf8(aad) }, key, bytes.slice(1 + NONCE_BYTES)));
  } catch (cause) {
    throw new BoxRefused('This box does not open with this account\'s key.', { cause });
  }
}

const fileAad = (fileId: string, version: number) => 'pt1|' + fileId + '|' + version;

/** A file's box for one version of one file id. Only that id and version open it. */
export async function sealFile(keys: SyncKeys, fileId: string, version: number, file: SyncFile): Promise<string> {
  return seal(keys.crypto, keys.content, fileAad(fileId, version), utf8(JSON.stringify({ p: file.path, t: file.text })));
}

/** The file in a box. Throws BoxRefused when the box is not this file id's at this version. */
export async function openFile(keys: SyncKeys, fileId: string, version: number, box: string): Promise<SyncFile> {
  const plain = textOf(await unseal(keys.crypto, keys.content, fileAad(fileId, version), box));
  let read: unknown;
  try { read = JSON.parse(plain); } catch (cause) { throw new BoxRefused('This box holds no file.', { cause }); }
  const { p, t } = (read ?? {}) as { p?: unknown; t?: unknown };
  if (typeof p !== 'string' || (t !== null && typeof t !== 'string')) throw new BoxRefused('This box holds no file.');
  return { path: p, text: t };
}

const deviceAad = (deviceId: string) => 'pt1|device|' + deviceId;

/** A device's name, sealed so only that device id's entry opens it. */
export async function sealDeviceName(keys: SyncKeys, deviceId: string, name: string): Promise<string> {
  return seal(keys.crypto, keys.content, deviceAad(deviceId), utf8(name));
}

/** The device's name in a box. Throws BoxRefused when the box is not this device id's. */
export async function openDeviceName(keys: SyncKeys, deviceId: string, box: string): Promise<string> {
  return textOf(await unseal(keys.crypto, keys.content, deviceAad(deviceId), box));
}

const bitAt = (bytes: Uint8Array, i: number) => (bytes[i >> 3]! >> (7 - (i & 7))) & 1;

async function checksum(crypto: SyncCrypto, bits: Uint8Array<ArrayBuffer>): Promise<number> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bits))[0]!;
}

/** The 24 recovery key words of 32 bytes: the bytes and the first byte of their SHA-256, 11 bits a word (BIP-39). */
export async function recoveryWords(crypto: SyncCrypto, bits: Uint8Array<ArrayBuffer>): Promise<string[]> {
  if (bits.length !== ACCOUNT_KEY_BYTES) throw new RangeError('A recovery key holds 32 bytes.');
  const all = new Uint8Array(ACCOUNT_KEY_BYTES + 1);
  all.set(bits);
  all[ACCOUNT_KEY_BYTES] = await checksum(crypto, bits);
  return Array.from({ length: RECOVERY_KEY_WORDS }, (_, word) => {
    let index = 0;
    for (let i = 0; i < WORD_BITS; i++) index = (index << 1) | bitAt(all, word * WORD_BITS + i);
    return RECOVERY_WORDS[index]!;
  });
}

/** The 32 bytes that 24 recovery key words hold. Throws RecoveryWordsRefused for a word not in the list or a bad checksum. */
export async function recoveryBits(crypto: SyncCrypto, words: readonly string[]): Promise<Uint8Array<ArrayBuffer>> {
  const indexes = words.map((word, i) => {
    const index = RECOVERY_WORDS.indexOf(word.trim().toLowerCase());
    if (index < 0) throw new RecoveryWordsRefused('Word ' + (i + 1) + ' is not a recovery key word.');
    return index;
  });
  const refused = new RecoveryWordsRefused('These words do not make a recovery key. Check each word.');
  if (indexes.length !== RECOVERY_KEY_WORDS) throw refused;
  const all = new Uint8Array(ACCOUNT_KEY_BYTES + 1);
  indexes.forEach((index, word) => {
    for (let i = 0; i < WORD_BITS; i++) {
      const at = word * WORD_BITS + i;
      all[at >> 3]! |= ((index >> (WORD_BITS - 1 - i)) & 1) << (7 - (at & 7));
    }
  });
  const bits = all.slice(0, ACCOUNT_KEY_BYTES);
  if (all[ACCOUNT_KEY_BYTES] !== await checksum(crypto, bits)) throw refused;
  return bits;
}

const recoveryKey = async (crypto: SyncCrypto, words: readonly string[]) => aesKey(crypto, await recoveryBits(crypto, words), INFO.recovery);

/** The account key sealed under the recovery key words, as the server stores it. */
export async function sealAccountKey(crypto: SyncCrypto, accountKey: Uint8Array<ArrayBuffer>, words: readonly string[]): Promise<string> {
  return seal(crypto, await recoveryKey(crypto, words), ACCOUNT_KEY_AAD, accountKey);
}

/** The account key in `sealed`. Throws RecoveryWordsRefused when the words are not a recovery key, or not this account's. */
export async function openAccountKey(crypto: SyncCrypto, sealed: string, words: readonly string[]): Promise<Uint8Array<ArrayBuffer>> {
  const key = await recoveryKey(crypto, words);
  try {
    return await unseal(crypto, key, ACCOUNT_KEY_AAD, sealed);
  } catch (cause) {
    throw new RecoveryWordsRefused('These words do not open this account\'s key.', { cause });
  }
}
