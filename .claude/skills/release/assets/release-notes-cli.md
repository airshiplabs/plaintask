{{changelogSection}}

## Install

```sh
npm install --global {{package}}@{{version}}
```

Or download `{{fileName}}`, one file with no dependencies, and put it on your `PATH` as `plaintask`:

```sh
curl -fLO https://github.com/{{repo}}/releases/download/{{tag}}/{{fileName}}
chmod +x {{fileName}}
```

`plaintask --version` prints `{{version}}`.

## Requirements

Node 22 or later.

## Verify

```text
{{checksums}}
```

Download `{{checksumsName}}` next to `{{fileName}}` and `{{tarball}}`, then run `shasum -a 256 -c {{checksumsName}}`.
