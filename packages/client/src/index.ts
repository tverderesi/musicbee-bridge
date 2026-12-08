import * as z from "zod";
import {
  commitInputSchema, genresSchema, healthSchema, httpErrorSchema, metadataPreviewInputSchema, metadataPreviewSchema,
  playlistPreviewInputSchema, playlistPreviewSchema, playlistSchema, playlistsSchema, trackIdSchema, trackPageSchema,
  tracksSchema, transactionIdSchema, transactionSchema,
  type MetadataPreviewInput, type PlaylistPreviewInput, type TrackPage,
} from "@musicbee-bridge/shared";

type BridgeOptions = { baseUrl?: string; token: string; fetch?: typeof fetch; timeoutMs?: number };
export class BridgeError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(`MusicBee Bridge request failed (${code})`);
    this.name = "BridgeError";
    this.status = status;
    this.code = code;
  }
}
function loopbackOrigin(value: string) {
  const url = new URL(value);
  if (url.hostname !== "127.0.0.1" || url.protocol !== "http:" ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Bridge URL must be a bare HTTP loopback origin.");
  }
  return url.origin;
}

export function createBridgeClient(options: BridgeOptions) {
  const base = loopbackOrigin(options.baseUrl ?? "http://127.0.0.1:18888");
  const token = options.token;
  if (!token || !/^[A-Za-z0-9_-]{32,200}$/.test(token)) throw new Error("A valid bridge token is required.");
  const request = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) throw new Error("Invalid bridge timeout.");

  async function call<Schema extends z.ZodType>(
    path: string, schema: Schema, body?: Record<string, unknown>, method = body === undefined ? "GET" : "POST",
  ): Promise<z.output<Schema>> {
    let response: Response;
    try {
      response = await request(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new BridgeError(0, "network_unavailable");
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new BridgeError(response.status, "invalid_response");
    }
    if (!response.ok) {
      const parsed = httpErrorSchema.safeParse(payload);
      throw new BridgeError(response.status, parsed.success ? parsed.data.error.code : "http_error");
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success) throw new BridgeError(response.status, "invalid_response");
    return parsed.data;
  }

  return {
    getHealth: () => call("/v1/health", healthSchema),
    listTracks(page: TrackPage = {}) {
      const { offset, limit } = trackPageSchema.parse(page);
      const query = new URLSearchParams();
      if (offset !== undefined) query.set("offset", String(offset));
      if (limit !== undefined) query.set("limit", String(limit));
      const suffix = query.toString();
      return call(`/v1/tracks${suffix ? `?${suffix}` : ""}`, tracksSchema);
    },
    listGenres: () => call("/v1/genres", genresSchema),
    listPlaylists: () => call("/v1/playlists", playlistsSchema),
    getPlaylist: (id: string) => call(`/v1/playlists/${trackIdSchema.parse(id)}`, playlistSchema),
    previewMetadata: (input: MetadataPreviewInput) =>
      call("/v1/metadata/preview", metadataPreviewSchema, metadataPreviewInputSchema.parse(input)),
    commitMetadata: (planId: string) =>
      call("/v1/metadata/commit", transactionSchema, commitInputSchema.parse({ planId })),
    previewPlaylist: (input: PlaylistPreviewInput) =>
      call("/v1/playlists/preview", playlistPreviewSchema, playlistPreviewInputSchema.parse(input)),
    commitPlaylist: (planId: string) =>
      call("/v1/playlists/commit", transactionSchema, commitInputSchema.parse({ planId })),
    rollback: (id: string) =>
      call(`/v1/transactions/${transactionIdSchema.parse(id)}/rollback`, transactionSchema, undefined, "POST"),
  };
}
export type BridgeClient = ReturnType<typeof createBridgeClient>;
