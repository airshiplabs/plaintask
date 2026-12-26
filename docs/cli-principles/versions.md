# Versions

Part of [Plaintask CLI principles](README.md).

`plaintask --version` prints the version, which follows Semantic Versioning. `apps/cli/CHANGELOG.md` lists each release.

A change to any of these breaks a script or an agent that worked before, so its changelog entry starts with `**Breaking:**`:

- the name of a command or a flag, and the arguments it takes
- the exit codes 0, 1 and 2, and which one a result gets
- the line a command prints when it worked
- the fields of `view --json`
- the files `~/.config/plaintask/folder` and `~/.config/plaintask/app-folder`

The wording of an error, and of `--help`, may change in any release.
