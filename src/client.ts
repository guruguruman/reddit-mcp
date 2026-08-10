import { readCredential } from "./credentials.js";
import {
  RedditInfoResponseSchema,
  RedditListingResponseSchema,
  RedditTokenResponseSchema,
  type ConfigResult,
  type GetInput,
  type GetResult,
  type HealthResult,
  type ListInput,
  type ListResult,
  type RateLimit,
  type RedditThing,
  type SearchInput,
  type SearchResult,
  type SourceItem,
} from "./schemas.js";

const DEFAULT_API_BASE_URL = "https://oauth.reddit.com/";
const DEFAULT_TOKEN_URL = "https://www.reddit.com/api/v1/access_token";
const DEFAULT_USER_AGENT = "node:reddit-mcp:0.1.0 (by /u/unknown)";

export interface RedditClientConfig {
  apiBaseUrl?: string;
  tokenUrl?: string;
  accessToken?: string;
  clientId?: string;
  clientSecret?: string;
  userAgent?: string;
  requestTimeoutMs?: number;
}

interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
}

interface RequestJsonResult<T> {
  data: T;
  rateLimit?: RateLimit;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
  scope?: string;
}

export class RedditClient {
  readonly source = "reddit";
  private readonly config: Required<Pick<RedditClientConfig, "apiBaseUrl" | "tokenUrl" | "requestTimeoutMs" | "userAgent">> &
    Omit<RedditClientConfig, "apiBaseUrl" | "tokenUrl" | "requestTimeoutMs" | "userAgent">;
  private cachedToken?: CachedToken;

  constructor(config: RedditClientConfig = loadConfigFromEnv()) {
    this.config = {
      apiBaseUrl: config.apiBaseUrl ?? DEFAULT_API_BASE_URL,
      tokenUrl: config.tokenUrl ?? DEFAULT_TOKEN_URL,
      userAgent: config.userAgent ?? DEFAULT_USER_AGENT,
      requestTimeoutMs: config.requestTimeoutMs ?? 15_000,
      accessToken: config.accessToken,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    };
  }

  async health(): Promise<HealthResult> {
    const checkedAt = new Date().toISOString();
    if (!this.isConfigured()) {
      return {
        ok: true,
        source: this.source,
        configured: false,
        apiBaseUrl: this.config.apiBaseUrl,
        tokenUrl: this.config.tokenUrl,
        hasApiKey: this.hasAuthMaterial(),
        hasAccessToken: Boolean(this.config.accessToken),
        hasClientCredentials: this.hasClientCredentials(),
        hasCustomUserAgent: this.hasCustomUserAgent(),
        authMode: this.authMode(),
        checkedAt,
        note: "Set REDDIT_USER_AGENT plus either REDDIT_ACCESS_TOKEN or REDDIT_CLIENT_ID/REDDIT_CLIENT_SECRET.",
      };
    }

    const response = await this.requestJson<unknown>("/r/redditdev/about", {
      query: { raw_json: 1 },
    });
    const data = response.data as Record<string, unknown>;
    const subreddit = asRecord(data.data)?.display_name_prefixed;

    return {
      ok: true,
      source: this.source,
      configured: true,
      apiBaseUrl: this.config.apiBaseUrl,
      tokenUrl: this.config.tokenUrl,
      hasApiKey: this.hasAuthMaterial(),
      hasAccessToken: Boolean(this.config.accessToken),
      hasClientCredentials: this.hasClientCredentials(),
      hasCustomUserAgent: this.hasCustomUserAgent(),
      authMode: this.authMode(),
      sampleSubreddit: typeof subreddit === "string" ? subreddit : undefined,
      rateLimit: response.rateLimit,
      checkedAt,
    };
  }

  configStatus(): ConfigResult {
    const configured = this.isConfigured();
    return {
      ok: true,
      source: this.source,
      configured,
      apiBaseUrl: this.config.apiBaseUrl,
      tokenUrl: this.config.tokenUrl,
      hasApiKey: this.hasAuthMaterial(),
      hasAccessToken: Boolean(this.config.accessToken),
      hasClientCredentials: this.hasClientCredentials(),
      hasCustomUserAgent: this.hasCustomUserAgent(),
      authMode: this.authMode(),
      requestTimeoutMs: this.config.requestTimeoutMs,
      checkedAt: new Date().toISOString(),
      note: configured
        ? "Uses Reddit Data API via OAuth. HTML scraping is intentionally out of scope."
        : "Set REDDIT_USER_AGENT plus either REDDIT_ACCESS_TOKEN or REDDIT_CLIENT_ID/REDDIT_CLIENT_SECRET.",
    };
  }

  async search(input: SearchInput): Promise<SearchResult> {
    const path = input.subreddit ? `/r/${input.subreddit}/search` : "/search";
    const response = await this.requestJson<unknown>(path, {
      query: {
        q: input.query,
        sort: input.sort,
        t: input.timeRange,
        limit: input.limit,
        after: input.cursor,
        restrict_sr: input.subreddit ? 1 : undefined,
        include_over_18: input.includeOver18 ? 1 : undefined,
        raw_json: 1,
      },
    });
    const parsed = RedditListingResponseSchema.parse(response.data);

    return {
      source: this.source,
      query: input.query,
      subreddit: input.subreddit,
      items: parsed.data.children.map((thing) => normalizeThing(thing)).filter(isPresent),
      nextCursor: parsed.data.after ?? undefined,
      rateLimit: response.rateLimit,
      fetchedAt: new Date().toISOString(),
    };
  }

  async list(input: ListInput): Promise<ListResult> {
    const response = await this.requestJson<unknown>(`/r/${input.subreddit}/${input.kind}`, {
      query: {
        limit: input.limit,
        after: input.cursor,
        t: input.kind === "top" || input.kind === "controversial" ? input.timeRange : undefined,
        raw_json: 1,
      },
    });
    const parsed = RedditListingResponseSchema.parse(response.data);

    return {
      source: this.source,
      sourceKind: input.kind,
      subreddit: input.subreddit,
      items: parsed.data.children.map((thing) => normalizeThing(thing)).filter(isPresent),
      nextCursor: parsed.data.after ?? undefined,
      rateLimit: response.rateLimit,
      fetchedAt: new Date().toISOString(),
    };
  }

  async get(input: GetInput): Promise<GetResult> {
    const fullname = parseThingFullname(input.id);
    const response = await this.requestJson<unknown>("/api/info", {
      query: { id: fullname, raw_json: 1 },
    });
    const parsed = RedditInfoResponseSchema.parse(response.data);
    const thing = parsed.data.children[0];
    const item = thing ? (normalizeThing(thing, { textMode: "full" }) ?? null) : null;

    return {
      source: this.source,
      item,
      rateLimit: response.rateLimit,
      fetchedAt: new Date().toISOString(),
      note: item ? undefined : `No Reddit item found for ${fullname}.`,
    };
  }

  protected async requestJson<T>(path: string, options: RequestOptions = {}): Promise<RequestJsonResult<T>> {
    const bearer = await this.getBearerToken();
    const url = new URL(path, this.config.apiBaseUrl);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const response = await fetch(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${bearer}`,
        "user-agent": this.config.userAgent,
      },
      signal: AbortSignal.timeout(this.config.requestTimeoutMs),
    });
    const rateLimit = rateLimitFromHeaders(response.headers);
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Reddit Data API ${response.status}: ${body.slice(0, 500)}`);
    }

    return { data: (await response.json()) as T, rateLimit };
  }

  private async getBearerToken(): Promise<string> {
    if (!this.hasCustomUserAgent()) {
      throw new Error("REDDIT_USER_AGENT must be unique and descriptive, e.g. node:reddit-mcp:0.1.0 (by /u/yourname).");
    }
    if (this.config.accessToken) return this.config.accessToken;
    if (!this.hasClientCredentials()) {
      throw new Error("Set REDDIT_ACCESS_TOKEN or REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET for Reddit OAuth.");
    }
    if (this.cachedToken && this.cachedToken.expiresAt > Date.now()) return this.cachedToken.accessToken;

    const form = new URLSearchParams({ grant_type: "client_credentials" });
    const response = await fetch(this.config.tokenUrl, {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Basic ${btoa(`${this.config.clientId}:${this.config.clientSecret}`)}`,
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": this.config.userAgent,
      },
      body: form,
      signal: AbortSignal.timeout(this.config.requestTimeoutMs),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Reddit OAuth ${response.status}: ${body.slice(0, 500)}`);
    }

    const parsed = RedditTokenResponseSchema.parse(await response.json());
    const expiresIn = parsed.expires_in ?? 3600;
    this.cachedToken = {
      accessToken: parsed.access_token,
      expiresAt: Date.now() + Math.max(1, expiresIn - 60) * 1000,
      scope: parsed.scope,
    };
    return this.cachedToken.accessToken;
  }

  private hasClientCredentials(): boolean {
    return Boolean(this.config.clientId && this.config.clientSecret);
  }

  private hasAuthMaterial(): boolean {
    return Boolean(this.config.accessToken || this.hasClientCredentials());
  }

  private hasCustomUserAgent(): boolean {
    return Boolean(this.config.userAgent && this.config.userAgent !== DEFAULT_USER_AGENT);
  }

  private isConfigured(): boolean {
    return this.hasCustomUserAgent() && this.hasAuthMaterial();
  }

  private authMode(): string | undefined {
    if (this.config.accessToken) return "access_token";
    if (this.hasClientCredentials()) return "client_credentials";
    return undefined;
  }
}

export function loadConfigFromEnv(): RedditClientConfig {
  return {
    apiBaseUrl: Bun.env.REDDIT_API_BASE_URL,
    tokenUrl: Bun.env.REDDIT_TOKEN_URL,
    accessToken: readCredential("REDDIT_ACCESS_TOKEN"),
    clientId: readCredential("REDDIT_CLIENT_ID"),
    clientSecret: readCredential("REDDIT_CLIENT_SECRET"),
    userAgent: readCredential("REDDIT_USER_AGENT"),
    requestTimeoutMs: parsePositiveInteger(Bun.env.REDDIT_REQUEST_TIMEOUT_MS, 15_000),
  };
}

function normalizeThing(thing: RedditThing, options: { textMode?: "full" | "snippet" } = {}): SourceItem | undefined {
  const data = thing.data;
  const kind = thing.kind ?? asString(data.name)?.split("_")[0];
  if (kind === "t1") return normalizeComment(data, options);
  if (kind === "t3" || asString(data.title)) return normalizePost(data, options);
  return undefined;
}

function normalizePost(data: Record<string, unknown>, options: { textMode?: "full" | "snippet" }): SourceItem | undefined {
  const name = asString(data.name);
  const id = name ?? (asString(data.id) ? `t3_${asString(data.id)}` : undefined);
  if (!id) return undefined;

  const title = asString(data.title) ?? id;
  const permalink = asString(data.permalink);
  const url = redditUrl(permalink) ?? validUrl(asString(data.url));
  const selfText = asString(data.selftext);

  return compactItem({
    id,
    title,
    url,
    text: options.textMode === "full" ? emptyToUndefined(selfText) : makeSnippet(selfText),
    metadata: compactRecord({
      kind: "post",
      rawId: asString(data.id),
      subreddit: asString(data.subreddit_name_prefixed) ?? prefixedSubreddit(asString(data.subreddit)),
      author: asString(data.author),
      score: asNumber(data.score),
      upvoteRatio: asNumber(data.upvote_ratio),
      numComments: asNumber(data.num_comments),
      createdUtc: asNumber(data.created_utc),
      domain: asString(data.domain),
      linkUrl: validUrl(asString(data.url_overridden_by_dest) ?? asString(data.url)),
      permalink: redditUrl(permalink),
      over18: asBoolean(data.over_18),
      spoiler: asBoolean(data.spoiler),
      locked: asBoolean(data.locked),
      stickied: asBoolean(data.stickied),
      isVideo: asBoolean(data.is_video),
      flair: asString(data.link_flair_text),
    }),
  });
}

function normalizeComment(data: Record<string, unknown>, options: { textMode?: "full" | "snippet" }): SourceItem | undefined {
  const name = asString(data.name);
  const id = name ?? (asString(data.id) ? `t1_${asString(data.id)}` : undefined);
  if (!id) return undefined;

  const body = asString(data.body);
  const permalink = asString(data.permalink);
  const subreddit = asString(data.subreddit_name_prefixed) ?? prefixedSubreddit(asString(data.subreddit));
  const author = asString(data.author) ?? "unknown";

  return compactItem({
    id,
    title: `Comment by u/${author}${subreddit ? ` in ${subreddit}` : ""}`,
    url: redditUrl(permalink),
    text: options.textMode === "full" ? emptyToUndefined(body) : makeSnippet(body),
    metadata: compactRecord({
      kind: "comment",
      rawId: asString(data.id),
      subreddit,
      author,
      score: asNumber(data.score),
      createdUtc: asNumber(data.created_utc),
      parentId: asString(data.parent_id),
      linkId: asString(data.link_id),
      permalink: redditUrl(permalink),
      controversiality: asNumber(data.controversiality),
    }),
  });
}

function parseThingFullname(input: string): string {
  const trimmed = input.trim();
  const fromUrl = parseRedditUrl(trimmed);
  if (fromUrl) return fromUrl;
  if (looksLikeUrl(trimmed)) throw new Error("Unsupported Reddit URL. Use a reddit.com comments URL or a t3_/t1_ fullname.");
  if (/^t[13]_[a-z0-9]+$/iu.test(trimmed)) return trimmed.toLowerCase();
  if (/^[a-z0-9]+$/iu.test(trimmed)) return `t3_${trimmed.toLowerCase()}`;
  throw new Error("Reddit id must be a t3_/t1_ fullname, bare post id, or reddit.com comments URL.");
}

function parseRedditUrl(input: string): string | undefined {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return undefined;
  }

  const host = url.hostname.replace(/^www\./u, "").replace(/^old\./u, "");
  if (host !== "reddit.com") return undefined;

  const parts = url.pathname.split("/").filter(Boolean);
  const commentsIndex = parts.findIndex((part) => part === "comments");
  if (commentsIndex < 0 || !parts[commentsIndex + 1]) return undefined;

  const postId = parts[commentsIndex + 1];
  const commentId = parts[commentsIndex + 3];
  return commentId ? `t1_${commentId.toLowerCase()}` : `t3_${postId.toLowerCase()}`;
}

function rateLimitFromHeaders(headers: Headers): RateLimit | undefined {
  const rateLimit = compactRecord({
    remaining: asNumber(headers.get("x-ratelimit-remaining")),
    used: asNumber(headers.get("x-ratelimit-used")),
    resetSeconds: asNumber(headers.get("x-ratelimit-reset")),
  }) as RateLimit;
  return Object.keys(rateLimit).length > 0 ? rateLimit : undefined;
}

function redditUrl(permalink: string | undefined): string | undefined {
  if (!permalink) return undefined;
  if (permalink.startsWith("http://") || permalink.startsWith("https://")) return validUrl(permalink);
  return validUrl(`https://www.reddit.com${permalink.startsWith("/") ? "" : "/"}${permalink}`);
}

function prefixedSubreddit(value: string | undefined): string | undefined {
  return value ? `r/${value}` : undefined;
}

function makeSnippet(value: string | undefined, maxLength = 900): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength).trim()} ...`;
}

function emptyToUndefined(value: string | undefined): string | undefined {
  return value?.trim() ? value : undefined;
}

function compactItem(item: SourceItem): SourceItem {
  const metadata = item.metadata ? compactRecord(item.metadata) : undefined;
  return Object.fromEntries(
    Object.entries({
      ...item,
      metadata: metadata && Object.keys(metadata).length > 0 ? metadata : undefined,
    }).filter(([, value]) => value !== undefined),
  ) as SourceItem;
}

function compactRecord(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined && value !== null && !isEmptyArray(value)),
  );
}

function isEmptyArray(value: unknown): boolean {
  return Array.isArray(value) && value.length === 0;
}

function validUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value).toString();
  } catch {
    return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function looksLikeUrl(input: string): boolean {
  try {
    new URL(input);
    return true;
  } catch {
    return false;
  }
}

function isPresent<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
