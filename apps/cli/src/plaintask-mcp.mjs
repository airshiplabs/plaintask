#!/usr/bin/env node
// plaintask-mcp.mjs - the `plaintask-mcp` command: `plaintask mcp` as one word, so an agent app config needs no arguments.
process.argv.splice(2, 0, 'mcp');
await import(new URL('plaintask.mjs', import.meta.url).href);
