import { z } from "zod/v4";

export const LimitSchema = z.coerce.number().int().min(1).max(50).default(10);

const CursorStringSchema = z.string().trim().min(1);
const SubredditSchema = z
  .string()
  .trim()
  .regex(/^(all|popular|[A-Za-z0-9_]{2,21})$/u, "subreddit must be all, popular, or a subreddit name.")
  .transform((value) => value.replace(/^r\//iu, ""));
const TimeRangeSchema = z.enum(["hour", "day", "week", "month", "year", "all"]).default("week");

export const SearchSortSchema = z.enum(["relevance", "hot", "top", "new", "comments"]).default("relevance");
export const ListKindSchema = z.enum(["hot", "new", "top", "rising", "controversial"]).default("hot");

export const SearchInputSchema = z.object({
  query: z.string().trim().min(1).describe("Reddit search query."),
  subreddit: SubredditSchema.optional().describe("Optional subreddit to restrict search to, without r/."),
  sort: SearchSortSchema.describe("Reddit search sort."),
  timeRange: TimeRangeSchema.describe("Reddit search time range for top/comments-style sorts."),
  cursor: CursorStringSchema.optional().describe("Reddit fullname cursor from a prior response."),
  limit: LimitSchema.describe("Maximum number of results to return."),
  includeOver18: z.coerce.boolean().default(false).describe("Whether to include over-18 results when Reddit allows it."),
});

export const ListInputSchema = z.object({
  kind: ListKindSchema.describe("Which Reddit listing to retrieve."),
  subreddit: SubredditSchema.default("popular").describe("Subreddit listing to retrieve, without r/. Defaults to popular."),
  cursor: CursorStringSchema.optional().describe("Reddit fullname cursor from a prior response."),
  limit: LimitSchema.describe("Maximum number of results to return."),
  timeRange: TimeRangeSchema.describe("Time range for top and controversial listings."),
});

export const GetInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .describe("Reddit fullname such as t3_x, t1_x, bare post id, or a reddit.com comments URL."),
});

export const HealthInputSchema = z.object({});
export const ConfigInputSchema = z.object({});

export const SourceItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string().url().optional(),
  text: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const RateLimitSchema = z.object({
  remaining: z.number().optional(),
  used: z.number().optional(),
  resetSeconds: z.number().optional(),
});

export const HealthResultSchema = z.object({
  ok: z.boolean(),
  source: z.string(),
  configured: z.boolean(),
  apiBaseUrl: z.string().optional(),
  tokenUrl: z.string().optional(),
  hasApiKey: z.boolean(),
  hasAccessToken: z.boolean(),
  hasClientCredentials: z.boolean(),
  hasCustomUserAgent: z.boolean(),
  authMode: z.string().optional(),
  sampleSubreddit: z.string().optional(),
  rateLimit: RateLimitSchema.optional(),
  checkedAt: z.string(),
  note: z.string().optional(),
});

export const ConfigResultSchema = z.object({
  ok: z.boolean(),
  source: z.string(),
  configured: z.boolean(),
  apiBaseUrl: z.string().optional(),
  tokenUrl: z.string().optional(),
  hasApiKey: z.boolean(),
  hasAccessToken: z.boolean(),
  hasClientCredentials: z.boolean(),
  hasCustomUserAgent: z.boolean(),
  authMode: z.string().optional(),
  requestTimeoutMs: z.number().int().positive(),
  checkedAt: z.string(),
  note: z.string().optional(),
});

export const SearchResultSchema = z.object({
  source: z.string(),
  query: z.string(),
  subreddit: z.string().optional(),
  items: z.array(SourceItemSchema),
  nextCursor: z.string().optional(),
  rateLimit: RateLimitSchema.optional(),
  fetchedAt: z.string(),
  note: z.string().optional(),
});

export const ListResultSchema = z.object({
  source: z.string(),
  sourceKind: ListKindSchema,
  subreddit: z.string(),
  items: z.array(SourceItemSchema),
  nextCursor: z.string().optional(),
  rateLimit: RateLimitSchema.optional(),
  warnings: z.array(z.string()).optional(),
  fetchedAt: z.string(),
  note: z.string().optional(),
});

export const GetResultSchema = z.object({
  source: z.string(),
  item: SourceItemSchema.nullable(),
  rateLimit: RateLimitSchema.optional(),
  fetchedAt: z.string(),
  note: z.string().optional(),
});

const RedditThingDataSchema = z.record(z.string(), z.unknown());

export const RedditThingSchema = z
  .object({
    kind: z.string().optional(),
    data: RedditThingDataSchema,
  })
  .passthrough();

export const RedditListingResponseSchema = z
  .object({
    kind: z.string().optional(),
    data: z
      .object({
        after: z.string().nullable().optional(),
        before: z.string().nullable().optional(),
        children: z.array(RedditThingSchema).default([]),
      })
      .passthrough(),
  })
  .passthrough();

export const RedditInfoResponseSchema = RedditListingResponseSchema;

export const RedditTokenResponseSchema = z
  .object({
    access_token: z.string(),
    token_type: z.string().optional(),
    expires_in: z.number().int().positive().optional(),
    scope: z.string().optional(),
  })
  .passthrough();

export type SearchInput = z.infer<typeof SearchInputSchema>;
export type ListInput = z.infer<typeof ListInputSchema>;
export type GetInput = z.infer<typeof GetInputSchema>;
export type SourceItem = z.infer<typeof SourceItemSchema>;
export type HealthResult = z.infer<typeof HealthResultSchema>;
export type ConfigResult = z.infer<typeof ConfigResultSchema>;
export type SearchResult = z.infer<typeof SearchResultSchema>;
export type ListResult = z.infer<typeof ListResultSchema>;
export type GetResult = z.infer<typeof GetResultSchema>;
export type RateLimit = z.infer<typeof RateLimitSchema>;
export type RedditThing = z.infer<typeof RedditThingSchema>;
