// Apply the full rules to touched sources without reformatting unrelated files.
import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
}

const base = process.env.CHECK_BASE || git('merge-base', 'origin/main', 'HEAD');
const changed = git('diff', '--name-only', '--no-renames', '--diff-filter=AMT', '-z', base, '--');
const untracked = git('ls-files', '--others', '--exclude-standard', '-z');
const files = (changed + untracked)
  .split('\0')
  .filter((path) => /\.[cm]?[jt]sx?$/.test(path) && lstatSync(path).isFile())
  .map((path) => './' + path);

if (files.length) {
  const [tool, ...flags] = process.argv.slice(2);
  execFileSync(tool, [...flags, ...files], { stdio: 'inherit' });
} else {
  console.log('No changed JavaScript or TypeScript files.');
}
