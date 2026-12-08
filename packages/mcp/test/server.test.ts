import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createBridgeClient } from "@musicbee-bridge/client";
import { createServer } from "../src/server.ts";

const trackId = "a".repeat(64);
const planId = "b".repeat(32);
const transactionId = "c".repeat(32);
const edits = [{ trackId, field: "genre", expected: "Rock", value: "Indie" }];

async function harness(t: TestContext, writes: boolean, approval?: boolean) {
  const calls: string[] = [];
  const bridge = createBridgeClient({ token: "t".repeat(32), fetch: async (input) => {
    const path = new URL(String(input)).pathname;
    calls.push(path);
    switch (path) {
      case "/v1/genres": return Response.json({ items: [{ name: "Rock", trackCount: 1 }] });
      case "/v1/metadata/preview": return Response.json({ planId, edits });
      case "/v1/metadata/commit": return Response.json({ transactionId });
      default: throw new Error("Unexpected bridge request");
    }
  } });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer(bridge, writes);
  const client = new Client({ name: "fixture", version: "0.1.0" }, {
    capabilities: approval === undefined ? {} : { elicitation: { form: {} } },
  });
  if (approval !== undefined) {
    client.setRequestHandler("elicitation/create", async (request) => {
      assert.equal(request.params.mode, "form");
      assert.match(request.params.message, /Rock.*Indie/);
      return { action: "accept", content: { approve: approval } };
    });
  }
  t.after(async () => { await client.close(); await server.close(); });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { calls, client };
}
test("default MCP exposes reads but no previews or commits", async (t) => {
  const { client } = await harness(t, false);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(),
    ["bridge_health", "get_playlist", "list_genres", "list_playlists", "list_tracks"]);
  const response = await client.callTool({ name: "list_genres", arguments: {} });
  assert.deepEqual(response.structuredContent, { items: [{ name: "Rock", trackCount: 1 }] });
});

test("a known preview needs actual interactive approval and can only commit once", async (t) => {
  const { client, calls } = await harness(t, true, true);
  assert.equal((await client.callTool({ name: "preview_metadata", arguments: { edits } })).isError, undefined);
  const commit = { name: "commit_preview", arguments: { planId } };
  assert.deepEqual((await client.callTool(commit)).structuredContent, { transactionId });
  assert.equal((await client.callTool(commit)).isError, true);
  assert.deepEqual(calls, ["/v1/metadata/preview", "/v1/metadata/commit"]);
});

for (const approval of [undefined, false] as const) {
  test(`no write if approval capability/consent is ${String(approval)}`, async (t) => {
    const { client, calls } = await harness(t, true, approval);
    await client.callTool({ name: "preview_metadata", arguments: { edits } });
    const result = await client.callTool({ name: "commit_preview", arguments: { planId } });
    assert.equal(result.isError, true);
    assert.deepEqual(calls, ["/v1/metadata/preview"]);
  });
}
