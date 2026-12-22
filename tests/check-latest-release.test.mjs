// check-latest-release.test.mjs - the decision that the latest GitHub release is the Sparkle feed.
//   node --test tests/check-latest-release.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APPCAST_ASSET, assessFeedStatus, assessLatestRelease, FEED_URL, judgeLatest, readFeedStatus,
} from '../scripts/check-latest-release.mjs';

const desktop = {
  tag_name: 'desktop-v0.10.0',
  assets: [{ name: 'Plaintask_0.10.0_aarch64.dmg' }, { name: APPCAST_ASSET }, { name: 'SHA256SUMS.txt' }],
};

const cli = {
  tag_name: 'cli-v0.7.0',
  assets: [{ name: 'plaintask-0.7.0.tgz' }, { name: 'plaintask.mjs' }, { name: 'SHA256SUMS.txt' }],
};

test('a desktop release that carries appcast.xml passes when the feed returns 200', () => {
  const result = judgeLatest({ release: desktop, feedStatus: 200 });
  assert.equal(result.ok, true);
  assert.equal(result.tag, 'desktop-v0.10.0');
  assert.match(result.message, /desktop-v0\.10\.0/);
  assert.match(result.message, /returned 200/);
});

test('a CLI release marked latest fails and says to mark the newest desktop release latest again', () => {
  const result = judgeLatest({ release: cli, feedStatus: 200 });
  assert.equal(result.ok, false);
  assert.match(result.message, /cli-v0\.7\.0/);
  assert.match(result.message, /does not start with desktop-v/);
  assert.match(result.message, /gh release edit <desktop-vN> --latest/);
});

test('a desktop tag with no appcast.xml asset fails', () => {
  const release = { tag_name: 'desktop-v1.0.0', assets: [{ name: 'Plaintask_1.0.0_aarch64.dmg' }] };
  const result = assessLatestRelease(release);
  assert.equal(result.ok, false);
  assert.match(result.message, /desktop-v1\.0\.0 has no appcast\.xml/);
  assert.match(result.message, /Mark the newest desktop release latest again/);
});

test('a tag that only contains desktop-v later, or a missing release, fails', () => {
  assert.equal(assessLatestRelease({ tag_name: 'not-desktop-v1.0.0', assets: [{ name: APPCAST_ASSET }] }).ok, false);
  assert.match(assessLatestRelease(null).message, /\(no tag\)/);
  assert.match(assessLatestRelease({ assets: [{ name: APPCAST_ASSET }] }).message, /\(no tag\)/);
});

test('the feed URL must return 200 after redirects', () => {
  assert.deepEqual(assessFeedStatus(200), { ok: true });
  const missing = assessFeedStatus(404);
  assert.equal(missing.ok, false);
  assert.match(missing.message, new RegExp(FEED_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(missing.message, /returned 404 after redirects, not 200/);
});

test('HEAD 200 is enough, and a rejected HEAD falls through to GET', async () => {
  const calls = [];
  const okHead = async (url, options) => {
    calls.push([options.method, url]);
    return { status: 200 };
  };
  assert.equal(await readFeedStatus(FEED_URL, okHead), 200);
  assert.deepEqual(calls, [['HEAD', FEED_URL]]);

  const headRejected = async (_url, options) => {
    if (options.method === 'HEAD') throw new Error('HEAD not allowed');
    return { status: 200 };
  };
  assert.equal(await readFeedStatus(FEED_URL, headRejected), 200);

  const bothMiss = async (_url, options) => ({ status: options.method === 'HEAD' ? 405 : 404 });
  assert.equal(await readFeedStatus(FEED_URL, bothMiss), 404);
});
