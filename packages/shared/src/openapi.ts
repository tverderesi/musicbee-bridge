import * as z from "zod";
import * as contract from "./index.ts";

function jsonSchema(value: z.ZodType, input = false) {
  return Object.fromEntries(Object.entries(z.toJSONSchema(value, { io: input ? "input" : "output" }))
    .filter(([key]) => key !== "$schema"));
}
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: unknown) => ({ "application/json": { schema } });
const errorResponse = (description: string) => ({ description, content: json(ref("Error")) });
const pathId = (name: string, schema: z.ZodType) => ({
  in: "path", name, required: true, schema: jsonSchema(schema),
});
const trackPage = [
  { in: "query", name: "offset", schema: { ...jsonSchema(contract.trackPageSchema.shape.offset.unwrap()), default: 0 } },
  { in: "query", name: "limit", schema: { ...jsonSchema(contract.trackPageSchema.shape.limit.unwrap()), default: 50 } },
];

function operation(
  operationId: string, description: string, response: string, options: {
    parameters?: object[]; request?: string; writeFlow?: boolean;
  } = {},
) {
  const { parameters, request, writeFlow } = options;
  return {
    operationId, description,
    ...(parameters && { parameters }),
    ...(request && { requestBody: { required: true, content: json(ref(request)) } }),
    responses: {
      "200": { description: "Success", content: json(ref(response)) },
      "400": errorResponse("Invalid request."),
      "401": errorResponse("A valid bearer token is required."),
      "404": errorResponse("The resource was not found or has expired."),
      ...(writeFlow && {
        "403": errorResponse("Writes are disabled."),
        "409": errorResponse("The expected state no longer matches or the change could not safely be applied."),
        "429": errorResponse("The preview limit was reached."),
      }),
      "503": errorResponse("MusicBee is unavailable or a pending transaction needs recovery."),
      default: errorResponse("Bridge error."),
    },
  };
}

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "MusicBee Bridge", version: "0.1.0",
    description: "A local, authenticated API for the MusicBee plugin. IDs are opaque, not filesystem paths.",
  },
  servers: [{ url: "http://127.0.0.1:18888" }],
  security: [{ localToken: [] }],
  paths: {
    "/v1/health": { get: operation("getHealth", "Inspect the protocol version and native write gate.", "Health") },
    "/v1/tracks": { get: operation("listTracks", "List a page of tracks and their metadata.", "Tracks", { parameters: trackPage }) },
    "/v1/genres": { get: operation("listGenres", "Read counts grouped by genre.", "Genres") },
    "/v1/playlists": { get: operation("listPlaylists", "List playlists in MusicBee.", "Playlists") },
    "/v1/playlists/{id}": { get: operation("getPlaylist", "Read a playlist and its ordered track IDs.", "Playlist", {
      parameters: [pathId("id", contract.trackIdSchema)],
    }) },
    "/v1/metadata/preview": { post: operation(
      "previewMetadata", "Preview a batch. An individual track and field may only occur once. Empty strings are valid.",
      "MetadataPreview", { request: "MetadataPreviewInput", writeFlow: true },
    ) },
    "/v1/metadata/commit": { post: operation(
      "commitMetadata", "Apply a user-approved, unexpired, single-use preview after comparing current values again. Do not retry blindly after a transport failure.",
      "Transaction", { request: "Commit", writeFlow: true },
    ) },
    "/v1/playlists/preview": { post: operation(
      "previewPlaylist", "Preview replacing the tracks of an existing editable playlist. The expected and replacement ordering matter.",
      "PlaylistPreview", { request: "PlaylistPreviewInput", writeFlow: true },
    ) },
    "/v1/playlists/commit": { post: operation(
      "commitPlaylist", "Apply a user-approved, unexpired, single-use playlist preview, only if the old sequence still matches.",
      "Transaction", { request: "Commit", writeFlow: true },
    ) },
    "/v1/transactions/{id}/rollback": { post: operation(
      "rollback", "With user approval, journal an inverse transaction only if the post-write values still match.",
      "Transaction", { parameters: [pathId("id", contract.transactionIdSchema)], writeFlow: true },
    ) },
  },
  components: {
    securitySchemes: { localToken: { type: "http", scheme: "bearer" } },
    schemas: {
      Health: jsonSchema(contract.healthSchema),
      Tracks: jsonSchema(contract.tracksSchema),
      Genres: jsonSchema(contract.genresSchema),
      Playlists: jsonSchema(contract.playlistsSchema),
      Playlist: jsonSchema(contract.playlistSchema),
      MetadataPreviewInput: jsonSchema(contract.metadataPreviewInputSchema, true),
      MetadataPreview: jsonSchema(contract.metadataPreviewSchema),
      PlaylistPreviewInput: jsonSchema(contract.playlistPreviewInputSchema, true),
      PlaylistPreview: jsonSchema(contract.playlistPreviewSchema),
      Commit: jsonSchema(contract.commitInputSchema, true),
      Transaction: jsonSchema(contract.transactionSchema),
      Error: jsonSchema(contract.httpErrorSchema),
    },
  },
};

export const openapiJson = () => JSON.stringify(openapi, null, 2) + "\n";
