import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { basename, join } from 'node:path';

export async function mobileFile(command, file, args, state, p) {
  const name = basename(file);
  if (command.startsWith('read_')) {
    if (state.fail.read) throw state.fail.read;
    if (!(await fsp.stat(p.tasks).catch(() => null))?.isDirectory()) return null;
    let bytes;
    try {
      bytes = await fsp.readFile(file);
    } catch (e) {
      if (e.code === 'ENOENT') return '';
      throw 'Could not open ' + name + ': ' + e.message;
    }
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw 'Could not open ' + name + ': stream did not contain valid UTF-8';
    }
  }
  if (state.fail.write) throw state.fail.write;
  if (typeof args.text !== 'string') throw command + ' needs text';
  const temp = join(p.tasks, '.' + name + '.' + randomBytes(8).toString('hex') + '.plaintask-tmp'),
    made = !fs.existsSync(file);
  try {
    await fsp.writeFile(temp, args.text);
    await fsp.rename(temp, file);
  } catch (e) {
    await fsp.rm(temp, { force: true }).catch(() => {});
    throw 'Could not save ' + name + ': ' + e.message;
  }
  return made;
}
