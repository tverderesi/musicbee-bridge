import { createHash } from "node:crypto";
import { equal, match, doesNotMatch } from "node:assert/strict";
import { test } from "node:test";
import { createLastFmApi, createLastFmSigner } from "../index.ts";
import { signatureInput } from "../infrastructure/lastfm-api.ts";

const start = 1_800_000_000_123;
const session = { name: "test-name", key: "stub-session" };
const scrobble = { playId: "local-only", track: { artist: "Björk", title: "Jóga", durationMs: 80_000 }, startedAtMs: start };
const storeSession = async () => session;
const sign = createLastFmSigner(() => "mock-app-secret", (input) => createHash("md5").update(input, "utf8").digest("hex"));

test("signing sorts parameter names and excludes presentation options", () => {
  equal(signatureInput({ "artist[2]": "Second", "artist[10]": "Tenth", format: "json", callback: "fn", api_sig: "ignored" }),
    "artist[10]Tenthartist[2]Second");
});

test("scrobble sends signed metadata only to the fixed HTTPS endpoint", async () => {
  let count = 0;
  const api = createLastFmApi({ apiKey: "stub-key", sign, async fetcher(url, init) {
    count++;
    equal(url, "https://ws.audioscrobbler.com/2.0/");
    equal(init.method, "POST");
    equal(init.redirect, "error");
    const body = String(init.body);
    doesNotMatch(body, /localhost|local-only|mock-app-secret/);
    const params = new URLSearchParams(body);
    equal(params.get("timestamp"), "1800000000");
    equal(params.get("artist"), "Björk");
    equal(params.get("track"), "Jóga");
    equal(params.get("sk"), session.key);
    match(params.get("api_sig") ?? "", /^[0-9a-f]{32}$/);
    return Response.json({ scrobbles: { scrobble: { ignoredMessage: { code: "0" } } } });
  } });
  equal((await api.sendScrobble(storeSession)("account", scrobble, new AbortController().signal)).kind, "accepted");
  equal(count, 1);
});

test("browser auth returns a Last.fm URL and accepts a later session without passwords", async () => {
  let requests = 0;
  const api = createLastFmApi({ apiKey: "stub-key", sign, async fetcher(url, init) {
    equal(init.method, "GET");
    equal(new URL(url).origin, "https://ws.audioscrobbler.com");
    const params = new URL(url).searchParams;
    doesNotMatch(url, /password|mock-app-secret/);
    if (++requests === 1) {
      equal(params.get("method"), "auth.getToken");
      return Response.json({ token: "stub-token" });
    }
    equal(params.get("method"), "auth.getSession");
    equal(params.get("token"), "stub-token");
    return requests === 2 ? Response.json({ error: 14 }, { status: 403 }) : Response.json({ session });
  } });
  const auth = await api.startAuthorization();
  equal(auth.kind, "authorization-required");
  if (auth.kind !== "authorization-required") throw new Error();
  equal(new URL(auth.url).origin, "https://www.last.fm");
  equal((await api.finishAuthorization(auth.token)).kind, "authorization-required");
  equal((await api.finishAuthorization(auth.token)).kind, "connected");
});

test("rate limit, re-auth, ignored metadata, and missing provider outcome are distinct", async () => {
  const possible = [
    { reply: Response.json({ error: 29 }, { status: 429, headers: { "Retry-After": "60" } }), kind: "retry" },
    { reply: Response.json({ error: 9 }, { status: 403 }), kind: "blocked" },
    { reply: Response.json({ scrobbles: { scrobble: [{ ignoredMessage: { code: "2" } }] } }), kind: "ignored" },
    { reply: Response.json({}), kind: "uncertain" },
  ];
  for (const { reply, kind } of possible) {
    const api = createLastFmApi({ apiKey: "stub-key", sign, fetcher: async () => reply });
    const outcome = await api.sendScrobble(storeSession)("account", scrobble, new AbortController().signal);
    equal(outcome.kind, kind);
    if (outcome.kind === "retry") equal(outcome.retryAfterMs, 60_000);
  }
});
