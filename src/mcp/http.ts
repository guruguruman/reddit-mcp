#!/usr/bin/env bun
import type { Server } from "node:http";
import type { Request, Response } from "express";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "./server.js";

const SERVICE_NAME = "reddit-mcp";

type HttpEnvironment = Record<string, string | undefined>;

export function createHttpApp(environment: HttpEnvironment = Bun.env) {
  const host = environment.HOST ?? "127.0.0.1";
  const allowedHosts = parseAllowedHosts(environment.MCP_ALLOWED_HOSTS);
  if ((host === "0.0.0.0" || host === "::") && allowedHosts.length === 0) {
    throw new Error("MCP_ALLOWED_HOSTS is required when binding outside loopback.");
  }
  const app = createMcpExpressApp({ host, allowedHosts: allowedHosts.length ? allowedHosts : undefined });

  app.get("/health/live", (_req: Request, res: Response) => {
    res.json({ status: "ok", service: SERVICE_NAME });
  });

  app.get("/health/ready", (_req: Request, res: Response) => {
    res.json({ status: "ok", service: SERVICE_NAME, transport: "streamable-http" });
  });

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
      void transport.close();
      void server.close();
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

  return app;
}

export function startHttpServer(environment: HttpEnvironment = Bun.env): Server {
  const host = environment.HOST ?? "127.0.0.1";
  const port = parsePort(environment.PORT);
  const server = createHttpApp(environment).listen(port, host, () => {
    console.error(`${SERVICE_NAME} MCP HTTP server listening on http://${host}:${port}/mcp`);
  });
  server.on("error", (error) => {
    console.error("Failed to start MCP HTTP server:", error);
    process.exitCode = 1;
  });
  const shutdown = () => server.close();
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  return server;
}

function parseAllowedHosts(value: string | undefined): string[] {
  return [...new Set((value ?? "").split(",").map((item) => item.trim()).filter(Boolean))];
}

function parsePort(value: string | undefined): number {
  const port = Number(value ?? 3000);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  return port;
}

if (import.meta.main) {
  startHttpServer();
}
