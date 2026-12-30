# Plaintask CLI {{version}} release report

| Field | Value |
| --- | --- |
| Release | {{releaseUrl}} |
| Published | {{publishedAt}} |
| npm | `{{package}}@{{version}}` |
| Tag | `{{tag}}` |
| Commit | `{{sha}}` |
| Release pull request | {{prUrl}} |

## Assets

| File | Size | SHA-256 |
| --- | --- | --- |
| `{{tarball}}` | {{bytes}} bytes | `{{sha256}}` |
| `{{fileName}}` | | `{{fileSha256}}` |

npm integrity of the tarball: `{{integrity}}`.

The assets downloaded from the published release have the SHA-256 values above. The release is not the repository's latest release.

## Update feed

{{feedCheck}}

## Homebrew tap

{{homebrew}}

## Verification

| Check | Result | Detail |
| --- | --- | --- |
{{checks}}

## Not covered by this report

On a machine that has never had the CLI, run `npm install --global {{package}}@{{version}}`, then `plaintask --version`. It is the only test of the copy npm serves, through the registry a new user reaches.

Pass: it prints `{{version}}`. Fail: npm cannot find the package, or the command prints another version.
