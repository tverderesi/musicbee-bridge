import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

test("spawns the actual MCP stdio entrypoint and reads a disposable REST service", { timeout: 10_000 }, async (t) => {
  const token = "k".repeat(32);
  const rest = createServer((req, res) => {
    if (req.method !== "GET" || req.url !== "/v1/health" || req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401).end();
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ apiVersion: 1, writeEnabled: true }));
  });
  await new Promise<void>((resolve, reject) => {
    rest.once("error", reject);
    rest.listen(0, "127.0.0.1", resolve);
  });
  const addr = rest.address();
  assert.ok(addr && typeof addr !== "string");
  const client = new Client({ name: "smoke", version: "0.1.0" });
  t.after(async () => { await client.close(); rest.close(); });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", fileURLToPath(new URL("../src/cli.ts", import.meta.url))],
    env: {
      MUSICBEE_BRIDGE_TOKEN: token,
      MUSICBEE_BRIDGE_URL: `http://127.0.0.1:${addr.port}`,
      MUSICBEE_MCP_WRITES: "0",
    },
    cwd: fileURLToPath(new URL("..", import.meta.url)),
  }));
  assert.equal((await client.listTools()).tools.some((tool) => tool.name === "commit_preview"), false);
  const answer = await client.callTool({ name: "bridge_health", arguments: {} });
  assert.deepEqual(answer.structuredContent, { apiVersion: 1, writeEnabled: true });
});
