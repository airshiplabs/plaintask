// components.mjs - what differs between the things this skill releases: the desktop app and the CLI.
// release.mjs reads every path, name and rule that depends on the component from here. No I/O and no globals.
import { MANIFESTS, NEXT_TASK } from './plan.mjs';

/** The npm package a CLI release publishes, and the files it ships. */
export const CLI_PACKAGE = 'plaintask';
export const CLI_DIR = 'apps/cli';
export const CLI_FILE = 'plaintask.mjs';
export const cliTarball = (version) => `plaintask-${version}.tgz`;
/** What `tar -tzf` lists for the npm tarball, sorted. Anything else in it fails verify. */
export const CLI_TARBALL_FILES = Object.freeze([
  'package/LICENSE',
  'package/README.md',
  'package/dist/plaintask-mcp.mjs',
  `package/dist/${CLI_FILE}`,
  'package/package.json',
]);

// Temporary until https://github.com/airshiplabs/plaintask/issues/196 — the CLI may list only this pinned native lock addon.
const CLI_ALLOWED_RUNTIME_DEPENDENCIES = Object.freeze({ '@deepseek-ai/node-addon-system': '0.1.2' });

/** The first dependency that is missing, wrong version, or not on the allowlist; null when `dependencies` matches exactly. */
export function offendingCliDependency(dependencies) {
  const deps = dependencies ?? {};
  for (const [name, expected] of Object.entries(CLI_ALLOWED_RUNTIME_DEPENDENCIES)) {
    if (deps[name] !== expected) return name;
  }
  for (const name of Object.keys(deps)) {
    if (!Object.hasOwn(CLI_ALLOWED_RUNTIME_DEPENDENCIES, name)) return name;
  }
  return null;
}

/**
 * One record per component.
 * - `changelog`: the keep-a-changelog file the release cuts; its directory gives the tag prefix.
 * - `manifests`: the files that record the version.
 * - `paths`: a commit that touches none of these is not part of the component's release.
 * - `tasks`: the brief each phase names next.
 * - `latest`: whether GitHub marks the release latest. Only the desktop release may be: the app reads its updates from
 *   the repository's latest release.
 * - `outPrefix`: put before the version in dist/release/<outPrefix><version>.
 * - `skipChecks`: preflight setup checks that do not apply.
 */
export const COMPONENTS = Object.freeze({
  desktop: Object.freeze({
    id: 'desktop',
    changelog: 'apps/desktop/CHANGELOG.md',
    manifests: MANIFESTS,
    // build.mjs bundles the core and copies from the design system.
    paths: Object.freeze(['apps/desktop', 'packages/core', 'packages/design-system']),
    title: (version) => `Plaintask macOS ${version}`,
    tasks: NEXT_TASK,
    latest: true,
    outPrefix: '',
    skipChecks: Object.freeze(['publish-workflow']),
    tools: Object.freeze([
      'git',
      'gh',
      'pnpm',
      'cargo',
      'rustc',
      'xcrun',
      'codesign',
      'security',
      'hdiutil',
      'spctl',
      'syspolicy_check',
      'ditto',
      'plutil',
      'lipo',
    ]),
    gates: Object.freeze([
      ['gate-typecheck', 'pnpm', ['--filter', '@plaintask/desktop', 'typecheck']],
      ['gate-rust', 'pnpm', ['--filter', '@plaintask/desktop', 'check:rust']],
    ]),
  }),
  cli: Object.freeze({
    id: 'cli',
    changelog: `${CLI_DIR}/CHANGELOG.md`,
    manifests: Object.freeze([
      { kind: 'package.json', path: `${CLI_DIR}/package.json` },
      { kind: 'server.json', path: `${CLI_DIR}/server.json` },
    ]),
    // build.mjs bundles the core. The lock file is left out: the CLI has no runtime dependency.
    paths: Object.freeze([CLI_DIR, 'packages/core']),
    title: (version) => `Plaintask CLI ${version}`,
    // No QA phase: verify installs the npm tarball and runs the command, which is the whole product.
    tasks: Object.freeze({ ...NEXT_TASK, verified: NEXT_TASK['qa-passed'] }),
    latest: false,
    outPrefix: 'cli-v',
    skipChecks: Object.freeze([
      'host',
      'signing-identity',
      'signing-probe',
      'notary-profile',
      'sparkle-key',
      'sparkle-pubkey',
    ]),
    tools: Object.freeze(['git', 'gh', 'pnpm', 'npm', 'tar']),
    gates: Object.freeze([['gate-typecheck', 'pnpm', ['--filter', `./${CLI_DIR}`, 'typecheck']]]),
  }),
});
