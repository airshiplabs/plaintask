#!/usr/bin/env node
// check-latest-release.mjs - fails unless the latest GitHub release is the Sparkle update feed.
// Installed apps read appcast.xml from releases/latest (apps/desktop/src-tauri/Info.plist, SUFeedURL).
//   node scripts/check-latest-release.mjs
// Exit 0: the latest tag starts with desktop-v, that release has an appcast.xml asset, and the feed
// URL returned 200 after redirects. Exit 1: it does not. The reason is on stderr.
// assessLatestRelease, assessFeedStatus, judgeLatest and readFeedStatus are the decision. main talks to GitHub.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const REPO = 'airshiplabs/plaintask';
export const LATEST_API = `repos/${REPO}/releases/latest`;
export const FEED_URL = `https://github.com/${REPO}/releases/latest/download/appcast.xml`;
export const DESKTOP_TAG_PREFIX = 'desktop-v';
export const APPCAST_ASSET = 'appcast.xml';

const RECOVERY = 'Mark the newest desktop release latest again: gh release edit <desktop-vN> --latest';
const FEED_TIMEOUT_MS = 30_000;

/** @param {{ tag_name?: string, assets?: { name?: string }[] } | null | undefined} release */
export function assessLatestRelease(release) {
  const tag = typeof release?.tag_name === 'string' ? release.tag_name : '';
  if (!tag.startsWith(DESKTOP_TAG_PREFIX)) {
    const shown = tag === '' ? '(no tag)' : tag;
    return {
      ok: false,
      message: `The latest release is ${shown}, which does not start with ${DESKTOP_TAG_PREFIX}. Installed apps read ${APPCAST_ASSET} from the latest release, so their update check fails. ${RECOVERY}`,
    };
  }
  const names = Array.isArray(release.assets)
    ? release.assets.map((asset) => asset?.name).filter((name) => typeof name === 'string')
    : [];
  if (!names.includes(APPCAST_ASSET)) {
    const listed = names.length > 0 ? names.join(', ') : 'none';
    return {
      ok: false,
      message: `The latest release ${tag} has no ${APPCAST_ASSET} asset (assets: ${listed}). Installed apps cannot read the Sparkle feed. ${RECOVERY}`,
    };
  }
  return { ok: true, tag };
}

/** @param {number} status HTTP status after redirects. */
export function assessFeedStatus(status) {
  if (status === 200) return { ok: true };
  return {
    ok: false,
    message: `${FEED_URL} returned ${status} after redirects, not 200. Installed apps cannot read the Sparkle feed. ${RECOVERY}`,
  };
}

/** The latest release and the feed URL, judged together. */
export function judgeLatest({ release, feedStatus }) {
  const assessed = assessLatestRelease(release);
  if (!assessed.ok) return assessed;
  const feed = assessFeedStatus(feedStatus);
  if (!feed.ok) return feed;
  return {
    ok: true,
    tag: assessed.tag,
    message: `latest release ${assessed.tag} carries ${APPCAST_ASSET}, and ${FEED_URL} returned 200`,
  };
}

/**
 * Status the feed check judges. A HEAD that returns 200 is enough. Any other HEAD result, including a
 * rejected HEAD, is ignored and the GET status decides. Redirects are followed.
 * @param {typeof fetch} [fetchImpl]
 */
export async function readFeedStatus(url, fetchImpl = globalThis.fetch) {
  const request = (method) => ({ method, redirect: 'follow', signal: AbortSignal.timeout(FEED_TIMEOUT_MS) });
  try {
    const head = await fetchImpl(url, request('HEAD'));
    if (head.status === 200) return 200;
  } catch {
    // A HEAD the host rejects is not the feed's status. GET decides.
  }
  const get = await fetchImpl(url, request('GET'));
  return get.status;
}

function latestReleaseJson() {
  try {
    return execFileSync('gh', ['api', LATEST_API], { encoding: 'utf8' });
  } catch (error) {
    const detail = `${error.stderr ?? error.message ?? ''}`.trim();
    throw new Error(`gh api ${LATEST_API} failed: ${detail}`);
  }
}

async function main() {
  let release;
  try {
    release = JSON.parse(latestReleaseJson());
  } catch (error) {
    console.error(error instanceof SyntaxError ? `gh api ${LATEST_API} did not return JSON` : error.message);
    process.exitCode = 1;
    return;
  }
  let feedStatus;
  try {
    feedStatus = await readFeedStatus(FEED_URL);
  } catch (error) {
    console.error(`${FEED_URL} could not be read: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  const result = judgeLatest({ release, feedStatus });
  if (!result.ok) {
    console.error(result.message);
    process.exitCode = 1;
    return;
  }
  console.log(result.message);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
