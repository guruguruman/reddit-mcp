import { afterEach, describe, expect, test } from "bun:test";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createHttpApp } from "../src/mcp/http.js";

let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

async function listen(environment: Record<string, string | undefined> = {}) {
  const app = createHttpApp({ HOST: "127.0.0.1", ...environment });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server?.once("listening", resolve);
    server?.once("error", reject);
  });
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

describe("HTTP runtime contract", () => {
  test("reports local liveness and readiness without an upstream call", async () => {
    const baseUrl = await listen();
    const live = await fetch(`${baseUrl}/health/live`);
    const ready = await fetch(`${baseUrl}/health/ready`);

    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({ status: "ok", service: "reddit-mcp" });
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({
      status: "ok",
      service: "reddit-mcp",
      transport: "streamable-http",
    });
  });

  test("keeps unsupported MCP methods closed", async () => {
    const baseUrl = await listen();
    const response = await fetch(`${baseUrl}/mcp`);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });

  test("requires an explicit host allowlist outside loopback", () => {
    expect(() => createHttpApp({ HOST: "0.0.0.0" })).toThrow("MCP_ALLOWED_HOSTS is required");
  });

  test("rejects a host outside the configured container boundary", async () => {
    const baseUrl = await listen({ MCP_ALLOWED_HOSTS: "owner" });
    const response = await fetch(`${baseUrl}/health/live`, { headers: { Host: "sibling" } });
    expect(response.status).toBe(403);
  });
});
