// connect.ts - what a person gives an agent app so it can start the Plaintask MCP server. Settings shows it and
// `plaintask connect` prints it.
const COMMAND = 'plaintask-mcp';

/** Installs the `plaintask` and `plaintask-mcp` commands. */
export const INSTALL_COMMAND = 'npm install --global plaintask';

/** The MCP config most agent apps read. */
export const AGENT_APP_CONFIG = JSON.stringify({ mcpServers: { plaintask: { command: COMMAND } } }, null, 2);

/** The same config in the form Codex reads. */
export const CODEX_CONFIG = '[mcp_servers.plaintask]\ncommand = "' + COMMAND + '"';
