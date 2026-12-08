import test from "node:test";
import assert from "node:assert/strict";
import { BridgeError, createBridgeClient } from "../src/index.ts";

const token = "t".repeat(32);
test("uses bounded pagination and authenticates only against loopback", async () => {
  const client = createBridgeClient({ token, fetch: async (url, opts) => {
    assert.equal(url, "http://127.0.0.1:18888/v1/tracks?offset=20&limit=20");
    assert.equal(new Headers(opts?.headers).get("Authorization"), `Bearer ${token}`);
    assert.equal(opts?.redirect, "error");
    return Response.json({ items: [], total: 0 });
  } });
  assert.deepEqual(await client.listTracks({ offset: 20, limit: 20 }), { items: [], total: 0 });
  assert.throws(() => client.listTracks({ limit: 500 }));
  assert.throws(() => createBridgeClient({ token, baseUrl: "https://example.com" }));
});
test("reports a typed conflict but never reflects response strings", async () => {
  const client = createBridgeClient({ token, fetch: async () =>
    Response.json({ error: { code: "conflict", message: token } }, { status: 409 }) });
  await assert.rejects(client.commitMetadata("a".repeat(32)), (error: unknown) =>
    error instanceof BridgeError && error.status === 409 && error.code === "conflict" && !error.message.includes(token));
});
test("rolls back without a request body and validates the response", async () => {
  const client = createBridgeClient({ token, fetch: async (_url, opts) => {
    assert.equal(opts?.method, "POST");
    assert.equal(opts?.body, undefined);
    return Response.json({ transactionId: "not-an-id" });
  } });
  await assert.rejects(client.rollback("b".repeat(32)), { code: "invalid_response" });
});
