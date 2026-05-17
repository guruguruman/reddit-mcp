import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v4";
import { configTool } from "../tools/config.js";
import { getTool } from "../tools/get.js";
import { healthTool } from "../tools/health.js";
import { listTool } from "../tools/list.js";
import { searchTool } from "../tools/search.js";
import {
  GetInputSchema,
  GetResultSchema,
  ConfigResultSchema,
  HealthResultSchema,
  ListInputSchema,
  ListResultSchema,
  SearchInputSchema,
  SearchResultSchema,
} from "../schemas.js";

export function createServer(): McpServer {
  const server = new McpServer(
    {
      name: "reddit-mcp",
      version: "0.1.0",
    },
    {
      instructions:
        "Use these tools for read-only access to the Reddit Data API over OAuth. REDDIT_USER_AGENT plus REDDIT_ACCESS_TOKEN or REDDIT_CLIENT_ID/REDDIT_CLIENT_SECRET are required for upstream calls. Do not use for writes, deleted-content retention, model training datasets, HTML scraping, or bulk collection.",
    },
  );

  server.registerTool(
    "config",
    {
      title: "Reddit Config",
      description: "Inspect local Reddit wrapper configuration without calling the upstream source.",
      inputSchema: {},
      outputSchema: ConfigResultSchema.shape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => toToolResult(ConfigResultSchema, await configTool({})),
  );

  server.registerTool(
    "health",
    {
      title: "Reddit Health",
      description: "Check whether the Reddit Data API is reachable when OAuth credentials are configured.",
      inputSchema: {},
      outputSchema: HealthResultSchema.shape,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => toToolResult(HealthResultSchema, await healthTool({})),
  );

  server.registerTool(
    "search",
    {
      title: "Search Reddit",
      description: "Search public Reddit posts through the OAuth Data API.",
      inputSchema: SearchInputSchema.shape,
      outputSchema: SearchResultSchema.shape,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (input: z.infer<typeof SearchInputSchema>) =>
      toToolResult(SearchResultSchema, await searchTool(input)),
  );

  server.registerTool(
    "list",
    {
      title: "List Reddit Posts",
      description: "List public subreddit posts using hot, new, top, rising, or controversial listings.",
      inputSchema: ListInputSchema.shape,
      outputSchema: ListResultSchema.shape,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (input: z.infer<typeof ListInputSchema>) =>
      toToolResult(ListResultSchema, await listTool(input)),
  );

  server.registerTool(
    "get",
    {
      title: "Get Reddit Item",
      description: "Fetch one public Reddit post or comment by fullname, bare post id, or comments URL.",
      inputSchema: GetInputSchema.shape,
      outputSchema: GetResultSchema.shape,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (input: z.infer<typeof GetInputSchema>) =>
      toToolResult(GetResultSchema, await getTool(input)),
  );

  return server;
}

interface OutputSchema {
  parse(output: unknown): Record<string, unknown>;
}

function toToolResult(schema: OutputSchema, output: unknown) {
  const parsed = schema.parse(output);
  return {
    content: [{ type: "text" as const, text: JSON.stringify(parsed, null, 2) }],
    structuredContent: parsed,
  };
}
