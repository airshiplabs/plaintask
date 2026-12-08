// main.ts - the `plaintask` command: hands the process's arguments and environment to run() and prints what it returns.
import { run } from './cli.ts';

const result = await run(process.argv.slice(2), process.env, new Date(), { input: process.stdin, output: process.stdout, err: process.stderr });
process.stdout.write(result.out);
process.stderr.write(result.err);
process.exitCode = result.code;
