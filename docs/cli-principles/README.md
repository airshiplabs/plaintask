# Plaintask CLI principles

The rules every `plaintask` command follows. Read this before you add or change a command. Each principle has a rule, the reason for it, and either the test that enforces it or a check a reviewer can pass or fail.

The method is from John Ousterhout's *A Philosophy of Software Design*: an interface says only what its user means, and the implementation takes the complexity.

- [Two guiding rules](two-guiding-rules.md)
- [A. The interface is small and says only what the person means](interface.md)
- [B. Complexity goes down into the core, not up to the person](complexity.md)
- [C. Output is plain, exact and safe for scripts](output.md)
- [D. Built for people and agents alike](agents.md)
- [Versions](versions.md)
- [Parity](parity.md)
- [The MCP server](mcp-server.md)
