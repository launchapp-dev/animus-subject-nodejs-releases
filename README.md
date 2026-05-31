# animus-subject-nodejs-releases

Node.js releases subject backend plugin for Animus.

This plugin exposes the official Node.js release index as `nodejs.release` subjects. It is useful for runtime upgrade tracking, LTS/security release monitoring, and CI platform matrix planning.

## Install

```bash
animus plugin install launchapp-dev/animus-subject-nodejs-releases
```

## Usage

```bash
animus subject list --kind nodejs.release --limit 5 --json
```

```bash
animus subject get --kind nodejs.release --id 'nodejs.release:v24.16.0' --json
```

Version-only IDs are accepted for `get`:

```bash
animus subject get --kind nodejs.release --id '24.16.0' --json
```

## Configuration

All configuration is optional.

| Variable | Default | Description |
| --- | --- | --- |
| `NODEJS_INDEX_URL` | `https://nodejs.org/download/release/index.json` | Node.js release index JSON URL. |
| `NODEJS_RELEASE_BASE_URL` | `https://nodejs.org/download/release` | Node.js release base URL. |
| `NODEJS_MAJOR` | unset | Node.js major version filter, such as `24`. |
| `NODEJS_LTS` | unset | LTS release filter. Accepts `true` or `false`. |
| `NODEJS_SECURITY` | unset | Security release filter. Accepts `true` or `false`. |
| `NODEJS_FILE` | unset | Release file/platform filter, such as `linux-x64`, `osx-arm64-tar`, or `win-x64-msi`. |
| `NODEJS_LOCAL_QUERY` | unset | Local text filter over release records. |
| `NODEJS_LIMIT` | `100` | Maximum release count from 1 to 500. |

## Development

```bash
npm install
npm run typecheck
npm test
npm run build
npm run manifest
```

## Source

- Node.js release index: https://nodejs.org/download/release/index.json
- Node.js release directory: https://nodejs.org/download/release/
- Node.js releases on GitHub: https://github.com/nodejs/node/releases
