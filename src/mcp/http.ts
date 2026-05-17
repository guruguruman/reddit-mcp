#!/usr/bin/env bun
import type { Request, Response } from "express";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "./server.js";

const port = Number(Bun.env.PORT ?? 3000);
const app = createMcpExpressApp({ host: Bun.env.HOST ?? "127.0.0.1" });

app.post("/mcp", async (req: Request, res: Response) => {
  const server = createServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    transport.close();
    server.close();
  };
  res.on("close", cleanup);

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("Error handling MCP request:", error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    }
  } finally {
    cleanup();
  }
});

app.get("/mcp", (_req: Request, res: Response) => {
  res.status(405).set("Allow", "POST").send("Method Not Allowed");
});

app.delete("/mcp", (_req: Request, res: Response) => {
  res.status(405).set("Allow", "POST").send("Method Not Allowed");
});

app.listen(port, (error?: Error) => {
  if (error) {
    console.error("Failed to start MCP HTTP server:", error);
    process.exit(1);
  }
  console.error(`reddit-mcp MCP HTTP server listening on http://127.0.0.1:${port}/mcp`);
});
