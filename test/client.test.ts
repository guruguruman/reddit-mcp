import { afterEach, describe, expect, test } from "bun:test";
import { RedditClient } from "../src/client.js";
import { createServer } from "../src/mcp/server.js";
import { ListInputSchema } from "../src/schemas.js";

const originalFetch = globalThis.fetch;
const userAgent = "node:reddit-mcp-test:0.1.0 (by /u/tester)";

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("RedditClient", () => {
  test("reports local config without calling the upstream source", () => {
    const client = new RedditClient({ requestTimeoutMs: 1234 });
    expect(client.configStatus()).toMatchObject({
      ok: true,
      source: "reddit",
      configured: false,
      hasApiKey: false,
      hasCustomUserAgent: false,
      requestTimeoutMs: 1234,
    });
  });

  test("health skips upstream when OAuth material or user-agent is missing", async () => {
    let calls = 0;
    mockFetch(() => {
      calls += 1;
      return jsonResponse({});
    });

    const client = new RedditClient({ accessToken: "token" });
    const health = await client.health();

    expect(calls).toBe(0);
    expect(health).toMatchObject({
      ok: true,
      configured: false,
      hasAccessToken: true,
      hasCustomUserAgent: false,
    });
  });

  test("uses a provided access token for health", async () => {
    const requests: RequestRecord[] = [];
    mockFetch(async (url, init) => {
      requests.push(await recordRequest(url, init));
      return jsonResponse(
        {
          kind: "t5",
          data: { display_name_prefixed: "r/redditdev" },
        },
        rateHeaders(),
      );
    });

    const client = new RedditClient({ accessToken: "access-token", userAgent });
    const health = await client.health();

    expect(requests[0]).toMatchObject({
      path: "/r/redditdev/about",
      authorization: "Bearer access-token",
      rawJson: "1",
      userAgent,
    });
    expect(health).toMatchObject({
      ok: true,
      configured: true,
      sampleSubreddit: "r/redditdev",
      rateLimit: { remaining: 99, used: 1, resetSeconds: 60 },
    });
  });

  test("exchanges client credentials for an app-only OAuth token and searches a subreddit", async () => {
    const requests: RequestRecord[] = [];
    mockFetch(async (url, init) => {
      const request = await recordRequest(url, init);
      requests.push(request);
      if (request.path === "/api/v1/access_token") {
        expect(request.authorization).toStartWith("Basic ");
        expect(request.body).toBe("grant_type=client_credentials");
        return jsonResponse({ access_token: "oauth-token", token_type: "bearer", expires_in: 3600, scope: "*" });
      }
      return jsonResponse(
        listingEnvelope({
          after: "t3_next",
          children: [
            postThing({
              name: "t3_abc",
              id: "abc",
              title: "Agent tools on Reddit",
              subreddit: "LocalLLaMA",
              permalink: "/r/LocalLLaMA/comments/abc/agent_tools/",
            }),
          ],
        }),
      );
    });

    const client = new RedditClient({ clientId: "client", clientSecret: "secret", userAgent });
    const result = await client.search({
      query: "agent tools",
      subreddit: "LocalLLaMA",
      sort: "relevance",
      timeRange: "week",
      cursor: undefined,
      limit: 1,
      includeOver18: false,
    });

    expect(requests.map((request) => request.path)).toEqual(["/api/v1/access_token", "/r/LocalLLaMA/search"]);
    expect(requests[1]).toMatchObject({
      authorization: "Bearer oauth-token",
      q: "agent tools",
      restrictSr: "1",
      limit: "1",
    });
    expect(result).toMatchObject({
      source: "reddit",
      query: "agent tools",
      subreddit: "LocalLLaMA",
      nextCursor: "t3_next",
      items: [{ id: "t3_abc", title: "Agent tools on Reddit" }],
    });
  });

  test("lists subreddit posts and preserves listing cursors", async () => {
    const requests: RequestRecord[] = [];
    mockFetch(async (url, init) => {
      requests.push(await recordRequest(url, init));
      return jsonResponse(
        listingEnvelope({
          after: "t3_next",
          children: [postThing({ name: "t3_top", id: "top", title: "Top post" })],
        }),
      );
    });

    const client = new RedditClient({ accessToken: "token", userAgent });
    const result = await client.list({
      kind: "top",
      subreddit: "MachineLearning",
      limit: 1,
      cursor: "t3_prev",
      timeRange: "day",
    });

    expect(requests[0]).toMatchObject({
      path: "/r/MachineLearning/top",
      after: "t3_prev",
      t: "day",
      limit: "1",
    });
    expect(result).toMatchObject({
      sourceKind: "top",
      subreddit: "MachineLearning",
      nextCursor: "t3_next",
      items: [{ id: "t3_top", title: "Top post" }],
    });
  });

  test("gets a post by comments URL through api/info", async () => {
    const requests: RequestRecord[] = [];
    mockFetch(async (url, init) => {
      requests.push(await recordRequest(url, init));
      return jsonResponse(listingEnvelope({ children: [postThing({ name: "t3_abc", id: "abc", title: "From URL" })] }));
    });

    const client = new RedditClient({ accessToken: "token", userAgent });
    const result = await client.get({ id: "https://www.reddit.com/r/redditdev/comments/abc/from_url/" });

    expect(requests[0]).toMatchObject({
      path: "/api/info",
      id: "t3_abc",
    });
    expect(result).toMatchObject({
      source: "reddit",
      item: { id: "t3_abc", title: "From URL" },
    });
  });

  test("rejects unsupported URLs before calling upstream", async () => {
    let calls = 0;
    mockFetch(() => {
      calls += 1;
      return jsonResponse({});
    });

    const client = new RedditClient({ accessToken: "token", userAgent });
    await expect(client.get({ id: "https://example.com/item" })).rejects.toThrow("Unsupported Reddit URL");
    expect(calls).toBe(0);
  });

  test("requires a unique user-agent before upstream calls", async () => {
    const client = new RedditClient({ accessToken: "token" });
    await expect(client.list({ kind: "hot", subreddit: "popular", limit: 1, timeRange: "week" })).rejects.toThrow(
      "REDDIT_USER_AGENT must be unique",
    );
  });

  test("validates list inputs", () => {
    expect(() => ListInputSchema.parse({ kind: "hot", subreddit: "not-a-subreddit!", limit: 1 })).toThrow(
      "subreddit must be",
    );
  });

  test("creates an MCP server", () => {
    expect(createServer()).toBeDefined();
  });

  test("CLI rejects stray positional args", async () => {
    const proc = Bun.spawn(["bun", "run", "src/cli.ts", "search", "agent"], {
      cwd: import.meta.dir.replace(/\/test$/u, ""),
      stdout: "pipe",
      stderr: "pipe",
      env: { ...Bun.env, REDDIT_ACCESS_TOKEN: "", REDDIT_CLIENT_ID: "", REDDIT_CLIENT_SECRET: "" },
    });

    const [exitCode, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain("Unexpected positional argument: agent");
  });
});

interface RequestRecord {
  path: string;
  authorization: string | null;
  userAgent: string | null;
  body: string | undefined;
  q: string | null;
  id: string | null;
  sort: string | null;
  t: string | null;
  after: string | null;
  limit: string | null;
  restrictSr: string | null;
  rawJson: string | null;
}

function mockFetch(handler: (url: string | URL | Request, init?: RequestInit) => Response | Promise<Response>): void {
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(input, init))) as typeof fetch;
}

async function recordRequest(url: string | URL | Request, init?: RequestInit): Promise<RequestRecord> {
  const parsed = new URL(String(url));
  return {
    path: parsed.pathname,
    authorization: headerValue(init?.headers, "authorization"),
    userAgent: headerValue(init?.headers, "user-agent"),
    body: init?.body ? String(init.body) : undefined,
    q: parsed.searchParams.get("q"),
    id: parsed.searchParams.get("id"),
    sort: parsed.searchParams.get("sort"),
    t: parsed.searchParams.get("t"),
    after: parsed.searchParams.get("after"),
    limit: parsed.searchParams.get("limit"),
    restrictSr: parsed.searchParams.get("restrict_sr"),
    rawJson: parsed.searchParams.get("raw_json"),
  };
}

function headerValue(headers: RequestInit["headers"] | undefined, name: string): string | null {
  return new Headers(headers).get(name);
}

function jsonResponse(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", ...headers },
  });
}

function rateHeaders(): Record<string, string> {
  return {
    "x-ratelimit-remaining": "99",
    "x-ratelimit-used": "1",
    "x-ratelimit-reset": "60",
  };
}

function listingEnvelope(overrides: { children?: Array<Record<string, unknown>>; after?: string | null } = {}) {
  return {
    kind: "Listing",
    data: {
      after: overrides.after ?? null,
      before: null,
      children: overrides.children ?? [],
    },
  };
}

function postThing(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: "t3",
    data: {
      name: "t3_abc",
      id: "abc",
      title: "Post title",
      selftext: "Post body",
      subreddit: "redditdev",
      subreddit_name_prefixed: "r/redditdev",
      author: "alice",
      score: 42,
      upvote_ratio: 0.95,
      num_comments: 7,
      created_utc: 1760000000,
      permalink: "/r/redditdev/comments/abc/post_title/",
      url: "https://www.reddit.com/r/redditdev/comments/abc/post_title/",
      over_18: false,
      spoiler: false,
      locked: false,
      stickied: false,
      is_video: false,
      ...overrides,
    },
  };
}
