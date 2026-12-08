import type { SendScrobble } from "../application/queue.ts";
import type { Scrobble } from "../domain/playback.ts";

const endpoint = "https://ws.audioscrobbler.com/2.0/";
const authorizationPage = "https://www.last.fm/api/auth/";
const deadlineMs = 12_000;

type Parameters = Readonly<Record<string, string>>;
type RequestResult =
  | { kind: "response"; body: unknown; status: number; retryAfterMs?: number }
  | { kind: "configuration" | "uncertain" };

export interface LastFmSession {
  readonly name: string;
  readonly key: string;
}

export type LastFmSigner = (signatureInput: string) => string | Promise<string>;
type LastFmRequest = (url: string, init: RequestInit) => Promise<Response>;

export function signatureInput(parameters: Parameters): string {
  return Object.keys(parameters).filter((key) => key !== "format" && key !== "callback" && key !== "api_sig").sort()
    .map((key) => key + parameters[key]).join("");
}

/** Keep the shared secret in native secure storage or on a trusted signing backend. */
export function createLastFmSigner(
  getSharedSecret: () => string | Promise<string>,
  md5Utf8: (input: string) => string | Promise<string>,
): LastFmSigner {
  return async (input) => {
    const secret = await getSharedSecret();
    if (!secret) throw new Error("Last.fm signer unavailable");
    return md5Utf8(input + secret);
  };
}

const formEncode = (fields: Parameters) =>
  Object.entries(fields).map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(value)).join("&");

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function errorCode(value: unknown): number | undefined {
  const code = object(value)?.error;
  return typeof code === "number" && Number.isInteger(code) ? code : undefined;
}

function readRetryAfter(value: string | null): number | undefined {
  if (value === null) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function scrobbleFields(scrobble: Scrobble): Parameters {
  const { track } = scrobble;
  return {
    artist: track.artist, track: track.title, timestamp: String(Math.floor(scrobble.startedAtMs / 1000)),
    duration: String(Math.floor(track.durationMs / 1000)),
    ...(track.album && { album: track.album }),
    ...(track.albumArtist && { albumArtist: track.albumArtist }),
    ...(track.trackNumber && { trackNumber: String(track.trackNumber) }),
    ...(track.mbid && { mbid: track.mbid }),
  };
}

export function createLastFmApi({
  apiKey, sign, fetcher = fetch,
}: {
  readonly apiKey: string;
  readonly sign: LastFmSigner;
  readonly fetcher?: LastFmRequest;
}) {
  async function request(method: string, payload: Parameters, signal?: AbortSignal): Promise<RequestResult> {
    let signature: string;
    const parameters: Parameters = { method, api_key: apiKey, ...payload };
    try {
      if (!apiKey.trim()) return { kind: "configuration" };
      signature = await sign(signatureInput(parameters));
      if (!/^[0-9a-f]{32}$/i.test(signature)) return { kind: "configuration" };
    } catch {
      return { kind: "configuration" };
    }
    if (signal?.aborted) return { kind: "uncertain" };
    const abort = new AbortController();
    const onAbort = () => abort.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(onAbort, deadlineMs);
    try {
      const encoded = formEncode({ ...parameters, api_sig: signature, format: "json" });
      const isAuthentication = method.startsWith("auth.");
      const response = await fetcher(isAuthentication ? endpoint + "?" + encoded : endpoint, {
        method: isAuthentication ? "GET" : "POST",
        ...(isAuthentication ? {} : { body: encoded, headers: { "Content-Type": "application/x-www-form-urlencoded" } }),
        signal: abort.signal,
        redirect: "error",
      });
      const retryAfterMs = readRetryAfter(response.headers.get("Retry-After"));
      const body: unknown = await response.json().catch(() => null);
      return { kind: "response", body, status: response.status, ...(retryAfterMs !== undefined && { retryAfterMs }) };
    } catch {
      return { kind: "uncertain" };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  async function startAuthorization(signal?: AbortSignal) {
    const result = await request("auth.getToken", {}, signal);
    if (result.kind !== "response") return { kind: result.kind } as const;
    const token = object(result.body)?.token;
    if (result.status < 200 || result.status >= 300 || typeof token !== "string" || !token || token.length > 256) {
      return { kind: "rejected", code: errorCode(result.body) } as const;
    }
    return {
      kind: "authorization-required", token, url: authorizationPage + "?" + formEncode({ api_key: apiKey, token }),
    } as const;
  }

  async function finishAuthorization(token: string, signal?: AbortSignal) {
    if (!token.trim() || token.length > 256) return { kind: "rejected", code: undefined } as const;
    const result = await request("auth.getSession", { token }, signal);
    if (result.kind !== "response") return { kind: result.kind } as const;
    const session = object(object(result.body)?.session);
    if (result.status < 200 || result.status >= 300 || typeof session?.name !== "string" ||
        typeof session.key !== "string" || !session.name || !session.key) {
      const code = errorCode(result.body);
      return code === 14 ? { kind: "authorization-required" } as const : { kind: "rejected", code } as const;
    }
    return { kind: "connected", session: { name: session.name, key: session.key } } as const;
  }

  function sendScrobble(getSession: (scope: string) => Promise<LastFmSession | null>): SendScrobble {
    return async (scope, scrobble, signal) => {
      let session: LastFmSession | null;
      try { session = await getSession(scope); } catch { return { kind: "blocked", reason: "session" }; }
      if (!session?.key) return { kind: "blocked", reason: "session" };
      if (signal.aborted) return { kind: "retry" }; // A request could not have started.
      const result = await request("track.scrobble", { ...scrobbleFields(scrobble), sk: session.key }, signal);
      if (result.kind === "configuration") return { kind: "blocked", reason: "configuration" };
      if (result.kind !== "response") return { kind: "uncertain" };
      const code = errorCode(result.body);
      if (code === 11 || code === 16 || code === 29 || result.status === 429) {
        return { kind: "retry", retryAfterMs: result.retryAfterMs };
      }
      if (code === 4 || code === 9) return { kind: "blocked", reason: "session" };
      if (code === 2 || code === 3 || code === 5 || code === 10 || code === 13 || code === 26) {
        return { kind: "blocked", reason: "configuration" };
      }
      if (code === 6 || code === 7) return { kind: "ignored", code };
      if (result.status < 200 || result.status >= 300 || code !== undefined) return { kind: "uncertain" };

      const scrobbles = object(object(result.body)?.scrobbles);
      const item = Array.isArray(scrobbles?.scrobble) ? scrobbles.scrobble[0] : scrobbles?.scrobble;
      const information = object(object(item)?.ignoredMessage);
      const value = information?.code;
      const reason = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
      if (!Number.isSafeInteger(reason) || reason < 0) return { kind: "uncertain" };
      if (reason === 5) return { kind: "retry", retryAfterMs: 6 * 60 * 60_000 };
      return reason === 0 ? { kind: "accepted" } : { kind: "ignored", code: reason };
    };
  }

  return { startAuthorization, finishAuthorization, sendScrobble };
}
