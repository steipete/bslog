# bslog

[![CI](https://img.shields.io/github/actions/workflow/status/steipete/bslog/ci.yml?branch=main&style=flat-square&label=ci)](https://github.com/steipete/bslog/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@steipete/bslog?style=flat-square)](https://www.npmjs.com/package/@steipete/bslog)
[![Bun](https://img.shields.io/badge/Bun-1.5.0-000000?style=flat-square&logo=bun)](https://bun.sh)
[![License](https://img.shields.io/github/license/steipete/bslog?style=flat-square)](LICENSE)

bslog is a command-line client for querying [Better Stack](https://betterstack.com) logs. It provides direct commands for common searches, a GraphQL-inspired query syntax for structured filtering, and raw ClickHouse SQL when needed.

```sh
bslog errors my-app-production --since 1h --limit 20
bslog search "timeout" my-app-production --where service=api --format json
```

## Install

The `bslog` executable starts Bun. Use a current [Bun](https://bun.sh) runtime, then install with npm or Bun.

```sh
npm install --global @steipete/bslog
```

```sh
bun add --global @steipete/bslog
```

If an early Bun 1.0 release reports a missing `stripVTControlCharacters` import, upgrade Bun. The packaged CLI starts on Bun 1.0.4.

With Node.js 24 and the global npm install, you can also run the entrypoint directly.

```sh
node "$(npm root --global)/@steipete/bslog/dist/index.js" --help
```

## Quick start

Create a Better Stack Telemetry API token and Query API credentials, then export them in your shell:

```sh
export BETTERSTACK_API_TOKEN="your-telemetry-token"
export BETTERSTACK_QUERY_USERNAME="your-query-username"
export BETTERSTACK_QUERY_PASSWORD="your-query-password"
```

List your sources and fetch recent logs from one of them:

```sh
bslog sources list
bslog tail my-app-production --since 15m --limit 20
```

Structured queries need both credential types because bslog resolves source names through the Telemetry API before querying log data. See [Authentication](docs/authentication.md) for credential setup and regional Query API hosts.

## Everyday queries

```sh
bslog errors my-app-production --since 1h
bslog warnings my-app-production --until 2026-08-02T12:00:00Z
bslog search "authentication failed" my-app-production
bslog tail my-app-production --follow
```

`--since` and `--until` accept relative values such as `30m`, `1h`, `2d`, and `1w`, plus dates understood by the JavaScript runtime. Add `--fields dt,message,requestId` to select fields or `--where key=value` to filter structured JSON values.

Output is available as `pretty`, `json`, `table`, or `csv`. A `--jq` filter switches output to JSON and runs the result through the local `jq` executable.

Normal queries search both hot and archived storage, so bounded historical searches include archived matches. `--limit` still caps the rows returned. Use `--hot-only` when low latency matters more than archived results. `tail --follow` is always hot-only because it polls for new entries.

## Structured queries

```sh
bslog query "{ logs(level: 'error', since: '1h', limit: 50) { dt, message, requestId } }" --source my-app-production
```

Queries support `limit`, `level`, `subsystem`, `since`, `until`, `between`, `search`, `where`, and `source`. Fields may use dot or bracket paths such as `metadata.proxy[0].status`.

For queries that are already written in ClickHouse SQL, use `bslog sql`. Raw SQL talks directly to the Query API and does not resolve a source name first.

## Multiple sources and traces

Pass comma-separated sources to merge results in descending timestamp order. Each merged row includes its source name.

```sh
bslog tail --sources api-production,worker-production --since 30m
bslog trace req-123 --sources api-production,worker-production
```

Follow mode tracks a timestamp for each source. It can miss rows during bursts or when entries share a timestamp. `trace` applies the request ID as a `requestId` structured-field filter.

## Configuration

bslog stores non-secret settings in `~/.bslog/config.json` by default. Set `BSLOG_CONFIG_DIR` to a non-empty directory path to store `config.json` elsewhere. Use `bslog config` to set a default source, query limit, log level, or regional Query API URL. To choose the display format, pass `--format` to the command. Credentials are read from environment variables.

Back up and repair an invalid `config.json` before changing settings. The file must contain a JSON object. If present, `queryHistory` must be an array of strings. Queries can still run when history cannot be saved, and bslog leaves the damaged file untouched.

See the [CLI reference](docs/cli-reference.md) for every command, shared option, configuration key, time format, output mode, and built-in source alias.

## Development

Use Bun 1.5.0, the version pinned in `package.json` and CI. See [how queries run](docs/spec.md) for the source layout and polling semantics.

```sh
bun install --frozen-lockfile
bun run ci
```

`bun run ci` checks formatting, linting, types, tests, and the npm bundle. Run `bun run build` to create a standalone executable at `dist/bslog` for your platform.

Commit the regenerated `dist/index.js` when source or build-tool changes affect the npm bundle. GitHub CI rebuilds it and verifies that the entrypoint is tracked and matches the committed version. The standalone executable is a local build artifact.

Run the config isolation tests with `bun test src/__tests__/unit/config.test.ts`. They use disposable home and configuration directories.

## License

[MIT](LICENSE) © Peter Steinberger.
