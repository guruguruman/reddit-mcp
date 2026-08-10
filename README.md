# reddit-mcp

Thin CLI and MCP wrapper for the official Reddit Data API.

This project is intentionally small: `src/client.ts` owns Reddit OAuth and API
access, while the CLI and MCP server share the same client and tool modules.

## Scope

- Uses Reddit's OAuth Data API at `https://oauth.reddit.com/`.
- Supports public read-only `search`, `list`, and `get` operations.
- Requires a unique `REDDIT_USER_AGENT` and either `REDDIT_ACCESS_TOKEN` or
  `REDDIT_CLIENT_ID` plus `REDDIT_CLIENT_SECRET`.
- Does not scrape Reddit HTML, write/vote/save/submit, retain deleted content,
  or provide a dataset-building catch-all API.

Official docs:

- [Reddit Data API Wiki](https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki)
- [reddit.com API documentation](https://www.reddit.com/dev/api/)
- [Reddit OAuth2 wiki](https://github.com/reddit-archive/reddit/wiki/OAuth2)

## Setup

```bash
bun install
cp .env.example .env
bun run check
bun run test
```

Required `.env` for upstream calls:

```bash
REDDIT_API_BASE_URL=https://oauth.reddit.com/
REDDIT_TOKEN_URL=https://www.reddit.com/api/v1/access_token
REDDIT_USER_AGENT=node:reddit-mcp:0.1.0 (by /u/yourname)
REDDIT_ACCESS_TOKEN=
REDDIT_CLIENT_ID=
REDDIT_CLIENT_SECRET=
REDDIT_REQUEST_TIMEOUT_MS=15000
```

## CLI

```bash
bun run cli -- config
bun run cli -- health
bun run cli -- search --query "agent tools" --subreddit LocalLLaMA --sort relevance --limit 10
bun run cli -- list --kind hot --subreddit popular --limit 10
bun run cli -- list --kind top --subreddit MachineLearning --time-range week --limit 10
bun run cli -- get --id t3_<post-id>
bun run cli -- get --id https://www.reddit.com/r/redditdev/comments/<post-id>/title/
```

CLI output is JSON on stdout. Diagnostics and errors go to stderr.

## MCP

Local stdio transport:

```bash
bun run mcp:stdio
```

Streamable HTTP transport for local/remote testing:

```bash
PORT=3000 bun run mcp:http
```

Inspector:

```bash
bun run inspect
```

## Tools

- `config`: inspect local wrapper settings without upstream calls.
- `health`: check OAuth/API reachability when configured.
- `search`: search public Reddit posts globally or within one subreddit.
- `list`: list public posts from `hot`, `new`, `top`, `rising`, or
  `controversial`.
- `get`: fetch one public post or comment by fullname, bare post id, or comments
  URL.

## Testing

```bash
bun run check
bun run test
```

Mock tests cover OAuth token exchange, request construction, normalization,
validation, and MCP server creation. Live smoke needs Reddit credentials and
should stay small to respect rate limits.

## Container runtime

The HTTP server binds to loopback by default. A container bind to all interfaces
requires an explicit `MCP_ALLOWED_HOSTS` boundary. Runtime probes are available
at `GET /health/live` and `GET /health/ready`.

The digest-pinned Dockerfile builds a `linux/amd64` production image and runs as
a non-root user. Edo deployment is owned by `private-mcp-gateway-ops`; dormant
services publish no host port and receive no production credential.

Provider credentials may be supplied as an exact file path using `<NAME>_FILE`
(for example, `REDDIT_CLIENT_SECRET_FILE=/run/secrets/REDDIT_CLIENT_SECRET`). Direct and
file inputs are mutually exclusive, and empty credential files fail closed.

Local container smoke:

```bash
docker buildx build --platform linux/amd64 --load -t reddit-mcp:local .
docker run --rm --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m \\
  -e MCP_ALLOWED_HOSTS=localhost,127.0.0.1 \\
  -p 127.0.0.1:3000:3000 reddit-mcp:local
```
